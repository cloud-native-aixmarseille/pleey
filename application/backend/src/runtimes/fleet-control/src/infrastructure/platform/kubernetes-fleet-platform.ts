import { Writable } from 'node:stream';
import { isDeepStrictEqual } from 'node:util';
import {
  ApiException,
  CoreV1Api,
  CustomObjectsApi,
  createConfiguration,
  Exec,
  type Informer,
  KubeConfig,
  makeInformer,
  PatchStrategy,
  setHeaderOptions,
  type V1Pod,
  type V1Service,
} from '@kubernetes/client-node';
import { type WorkerDrain, type WorkerInstance, WorkerRemovalIntent } from '@pleey/backend-parties/lifecycle';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { v7 as uuidv7 } from 'uuid';
import type { FleetRuntimeConfiguration, KubernetesFleetConfiguration } from '../../configuration/index.js';
import { NativeFleetPlatform, type NativeWorkerTarget } from './native-fleet-platform.js';

const LIFECYCLE = 'lifecycle.apps.kruise.io/state';
const GATE = 'pleey.io/drain-required';
const OPERATION = 'pleey.io/drain-operation';
const GENERATION = 'pleey.io/drain-generation';
const WORKER = 'pleey.io/worker-instance';
const INSTALLATION = 'pleey.io/installation';
const INSTANCE = 'app.kubernetes.io/instance';
const COMPONENT = 'app.kubernetes.io/name';
const CONTAINER = 'backend-realtime';

interface OwnedRoute {
  metadata?: { uid?: string; resourceVersion?: string; labels?: Record<string, string> };
  spec?: unknown;
}

export class KubernetesFleetPlatform extends NativeFleetPlatform {
  private readonly core: CoreV1Api;
  private readonly objects: CustomObjectsApi;
  private readonly exec: Exec;
  private informer?: Informer<V1Pod>;
  private watchHealthy = false;
  private readonly stopping = new AbortController();
  private readonly selector: string;
  constructor(
    private readonly configuration: FleetRuntimeConfiguration & { platform: KubernetesFleetConfiguration },
    private readonly credentials: KubeConfig,
  ) {
    super();
    this.core = credentials.makeApiClient(CoreV1Api);
    this.objects = credentials.makeApiClient(CustomObjectsApi);
    this.exec = new Exec(credentials);
    this.selector = `${INSTANCE}=${configuration.platform.release},${COMPONENT}=backend-realtime`;
  }
  private options() {
    return {
      middlewareMergeStrategy: 'append' as const,
      middleware: createConfiguration({
        promiseMiddleware: [
          {
            pre: async (request) => {
              request.setSignal(AbortSignal.any([this.stopping.signal, AbortSignal.timeout(5000)]));
              return request;
            },
            post: async (response) => response,
          },
        ],
      }).middleware,
    };
  }
  private assertPod(pod: V1Pod, target?: NativeWorkerTarget): void {
    if (
      !pod.metadata?.uid ||
      !pod.metadata.name ||
      pod.metadata.namespace !== this.configuration.platform.namespace ||
      pod.metadata.labels?.[INSTANCE] !== this.configuration.platform.release ||
      pod.metadata.labels?.[COMPONENT] !== 'backend-realtime' ||
      (target && pod.metadata.uid !== target.reference)
    )
      throw new OperationalError('STALE_POD_TARGET');
  }
  private async pod(target: NativeWorkerTarget) {
    const pod = await this.core.readNamespacedPod(
      { namespace: this.configuration.platform.namespace, name: target.name },
      this.options(),
    );
    this.assertPod(pod, target);
    return pod;
  }
  async list(): Promise<readonly NativeWorkerTarget[]> {
    const result: NativeWorkerTarget[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.core.listNamespacedPod(
        {
          namespace: this.configuration.platform.namespace,
          labelSelector: this.selector,
          limit: 500,
          _continue: cursor,
        },
        this.options(),
      );
      for (const pod of page.items) {
        this.assertPod(pod);
        if (!pod.metadata?.name || !pod.metadata.uid) throw new OperationalError('INVALID_POD_INVENTORY');
        result.push({
          name: pod.metadata.name,
          reference: pod.metadata.uid,
          address: pod.status?.podIP ?? null,
          removal:
            pod.metadata.labels?.[LIFECYCLE] === 'PreparingDelete'
              ? WorkerRemovalIntent.REQUESTED
              : pod.metadata.labels?.[LIFECYCLE] === 'Normal'
                ? WorkerRemovalIntent.CANCELED
                : WorkerRemovalIntent.UNSPECIFIED,
        });
      }
      cursor = page.metadata?._continue;
    } while (cursor);
    return result;
  }
  async invoke(target: NativeWorkerTarget, command: readonly string[]): Promise<unknown> {
    await this.pod(target);
    const output: Buffer[] = [];
    let size = 0;
    const stdout = new Writable({
      write(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        if (size > 65536) return done(new OperationalError('WORKER_CONTROL_OUTPUT_TOO_LARGE'));
        output.push(Buffer.from(chunk));
        done();
      },
    });
    const stderr = new Writable({
      write(_chunk, _encoding, done) {
        done();
      },
    });
    let socket: Awaited<ReturnType<Exec['exec']>> | undefined;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const failed = () => {
          reject(new OperationalError('POD_EXEC_UNAVAILABLE'));
          socket?.terminate();
        };
        timer = setTimeout(() => {
          timedOut = true;
          failed();
        }, 20000);
        stdout.once('error', failed);
        void this.exec
          .exec(
            this.configuration.platform.namespace,
            target.name,
            CONTAINER,
            [...command],
            stdout,
            stderr,
            null,
            false,
            (status) => {
              if (status.status !== 'Success') {
                failed();
                return;
              }
              try {
                resolve(JSON.parse(Buffer.concat(output).toString('utf8')));
              } catch {
                failed();
              }
            },
          )
          .then((connected) => {
            socket = connected;
            if (timedOut || this.stopping.signal.aborted) {
              socket.terminate();
              failed();
              return;
            }
            socket.once('error', failed);
            socket.once('close', () => reject(new OperationalError('POD_EXEC_CLOSED')));
          }, failed);
      });
    } finally {
      clearTimeout(timer);
      socket?.close();
      stdout.destroy();
      stderr.destroy();
    }
  }
  private name(worker: WorkerInstance) {
    return `${this.configuration.platform.release.slice(0, 20)}-rt-${worker.id}`;
  }
  private labels(worker: WorkerInstance) {
    return {
      [INSTANCE]: this.configuration.platform.release,
      [INSTALLATION]: worker.installationId,
      [WORKER]: worker.id,
    };
  }
  private assertOwned(metadata: OwnedRoute['metadata'], worker: WorkerInstance) {
    if (
      metadata?.labels?.[INSTALLATION] !== worker.installationId ||
      metadata?.labels?.[WORKER] !== worker.id ||
      metadata?.labels?.[INSTANCE] !== this.configuration.platform.release
    )
      throw new OperationalError('ROUTE_OWNERSHIP_CONFLICT');
  }
  private routeParameters(name: string) {
    return {
      group: 'gateway.networking.k8s.io',
      version: 'v1',
      namespace: this.configuration.platform.namespace,
      plural: 'httproutes',
      name,
    };
  }
  async publishRoute(target: NativeWorkerTarget, worker: WorkerInstance): Promise<void> {
    let pod = await this.pod(target);
    if (pod.metadata?.labels?.[WORKER] !== worker.id) {
      pod = await this.patchPod(pod, [
        { op: 'add', path: '/metadata/labels/pleey.io~1worker-instance', value: worker.id },
      ]);
    }
    const name = this.name(worker);
    const metadata = {
      name,
      namespace: this.configuration.platform.namespace,
      labels: this.labels(worker),
      ownerReferences: [
        {
          apiVersion: 'v1',
          kind: 'Pod',
          name: target.name,
          uid: target.reference,
          controller: false,
          blockOwnerDeletion: false,
        },
      ],
    };
    const service: V1Service = {
      apiVersion: 'v1',
      kind: 'Service',
      metadata,
      spec: {
        selector: { [WORKER]: worker.id },
        publishNotReadyAddresses: true,
        ports: [
          {
            name: 'realtime',
            port: this.configuration.realtimePort,
            targetPort: this.configuration.realtimePort,
            protocol: 'TCP',
          },
        ],
      },
    };
    let existing: V1Service | null;
    try {
      existing = await this.core.readNamespacedService(
        { namespace: this.configuration.platform.namespace, name },
        this.options(),
      );
    } catch (error) {
      if (!(error instanceof ApiException) || error.code !== 404) throw error;
      existing = null;
    }
    if (existing) {
      this.assertOwned(existing.metadata, worker);
      if (
        !isDeepStrictEqual(existing.spec?.selector, service.spec?.selector) ||
        !isDeepStrictEqual(existing.spec?.ports, service.spec?.ports) ||
        existing.spec?.publishNotReadyAddresses !== true
      )
        await this.core.patchNamespacedService(
          {
            namespace: this.configuration.platform.namespace,
            name,
            body: {
              metadata: { ...metadata, resourceVersion: existing.metadata?.resourceVersion },
              spec: service.spec,
            },
          },
          setHeaderOptions('Content-Type', PatchStrategy.MergePatch, this.options()),
        );
    } else
      await this.core.createNamespacedService(
        { namespace: this.configuration.platform.namespace, body: service },
        this.options(),
      );
    const spec = {
      parentRefs: [
        {
          group: 'gateway.networking.k8s.io',
          kind: 'Gateway',
          name: this.configuration.platform.gatewayName,
          namespace: this.configuration.platform.gatewayNamespace,
          sectionName: this.configuration.platform.gatewaySection,
        },
      ],
      hostnames: [new URL(this.configuration.publicOrigin).hostname],
      rules: [
        {
          matches: [{ path: { type: 'PathPrefix', value: `/realtime/workers/${worker.id}` } }],
          filters: [
            { type: 'URLRewrite', urlRewrite: { path: { type: 'ReplacePrefixMatch', replacePrefixMatch: '/' } } },
          ],
          backendRefs: [{ group: '', kind: 'Service', name, port: this.configuration.realtimePort, weight: 1 }],
        },
      ],
    };
    let current: OwnedRoute | null;
    try {
      current = (await this.objects.getNamespacedCustomObject(
        this.routeParameters(name),
        this.options(),
      )) as OwnedRoute;
    } catch (error) {
      if (!(error instanceof ApiException) || error.code !== 404) throw error;
      current = null;
    }
    if (current) {
      this.assertOwned(current.metadata, worker);
      if (!isDeepStrictEqual(current.spec, spec))
        await this.objects.patchNamespacedCustomObject(
          {
            ...this.routeParameters(name),
            body: { metadata: { ...metadata, resourceVersion: current.metadata?.resourceVersion }, spec },
          },
          setHeaderOptions('Content-Type', PatchStrategy.MergePatch, this.options()),
        );
    } else
      await this.objects.createNamespacedCustomObject(
        {
          group: 'gateway.networking.k8s.io',
          version: 'v1',
          namespace: this.configuration.platform.namespace,
          plural: 'httproutes',
          body: { apiVersion: 'gateway.networking.k8s.io/v1', kind: 'HTTPRoute', metadata, spec },
        },
        this.options(),
      );
  }
  async removeRoute(worker: WorkerInstance): Promise<void> {
    const name = this.name(worker);
    try {
      const route = (await this.objects.getNamespacedCustomObject(
        this.routeParameters(name),
        this.options(),
      )) as OwnedRoute;
      this.assertOwned(route.metadata, worker);
      await this.objects.deleteNamespacedCustomObject(
        {
          ...this.routeParameters(name),
          body: { preconditions: { uid: route.metadata?.uid, resourceVersion: route.metadata?.resourceVersion } },
        },
        this.options(),
      );
    } catch (error) {
      if (!(error instanceof ApiException) || error.code !== 404) throw error;
    }
    try {
      const service = await this.core.readNamespacedService(
        { namespace: this.configuration.platform.namespace, name },
        this.options(),
      );
      this.assertOwned(service.metadata, worker);
      await this.core.deleteNamespacedService(
        {
          namespace: this.configuration.platform.namespace,
          name,
          body: { preconditions: { uid: service.metadata?.uid, resourceVersion: service.metadata?.resourceVersion } },
        },
        this.options(),
      );
    } catch (error) {
      if (!(error instanceof ApiException) || error.code !== 404) throw error;
    }
  }
  private async patchPod(pod: V1Pod, patch: readonly object[]) {
    if (!pod.metadata?.name || !pod.metadata.uid || !pod.metadata.resourceVersion)
      throw new OperationalError('INVALID_POD_TARGET');
    return this.core.patchNamespacedPod(
      {
        name: pod.metadata.name,
        namespace: this.configuration.platform.namespace,
        body: [
          { op: 'test', path: '/metadata/uid', value: pod.metadata.uid },
          { op: 'test', path: '/metadata/resourceVersion', value: pod.metadata.resourceVersion },
          ...patch,
        ],
      },
      setHeaderOptions('Content-Type', PatchStrategy.JsonPatch, this.options()),
    );
  }
  async prepareRemoval(target: NativeWorkerTarget, worker: WorkerInstance) {
    const pod = await this.pod(target);
    if (pod.metadata?.labels?.[LIFECYCLE] !== 'PreparingDelete' || pod.metadata.deletionTimestamp) return null;
    const operationId = worker.drainId ?? uuidv7();
    const annotations = pod.metadata.annotations ?? {};
    if (annotations[OPERATION] !== operationId || annotations[GENERATION] !== String(worker.generation))
      await this.patchPod(pod, [
        {
          op: 'add',
          path: '/metadata/annotations',
          value: { ...annotations, [OPERATION]: operationId, [GENERATION]: String(worker.generation) },
        },
      ]);
    return {
      installationId: worker.installationId,
      workerInstanceId: worker.id,
      platformReference: worker.platformReference,
      expectedGeneration: worker.generation,
      operationId,
    };
  }
  async rearmRemoval(target: NativeWorkerTarget): Promise<boolean> {
    const pod = await this.pod(target);
    if (pod.metadata?.labels?.[LIFECYCLE] !== 'Normal' || pod.metadata.deletionTimestamp) return false;
    const annotations = { ...pod.metadata.annotations };
    delete annotations[OPERATION];
    delete annotations[GENERATION];
    await this.patchPod(pod, [
      { op: 'add', path: '/metadata/labels/pleey.io~1drain-required', value: 'true' },
      { op: 'add', path: '/metadata/annotations', value: annotations },
    ]);
    return true;
  }
  async releaseRemoval(target: NativeWorkerTarget, worker: WorkerInstance, drain: WorkerDrain): Promise<void> {
    const pod = await this.pod(target);
    if (
      pod.metadata?.labels?.[LIFECYCLE] !== 'PreparingDelete' ||
      pod.metadata.annotations?.[OPERATION] !== drain.id ||
      pod.metadata.annotations?.[GENERATION] !== String(worker.generation) ||
      pod.metadata.labels?.[GATE] !== 'true'
    )
      return;
    await this.patchPod(pod, [{ op: 'remove', path: '/metadata/labels/pleey.io~1drain-required' }]);
  }
  async watch(changed: () => void): Promise<void> {
    if (this.watchHealthy || this.stopping.signal.aborted) return;
    await this.informer?.stop();
    this.informer = makeInformer<V1Pod>(
      this.credentials,
      `/api/v1/namespaces/${this.configuration.platform.namespace}/pods`,
      () =>
        this.core.listNamespacedPod(
          { namespace: this.configuration.platform.namespace, labelSelector: this.selector },
          this.options(),
        ),
      this.selector,
    );
    this.informer.on('add', changed);
    this.informer.on('update', changed);
    this.informer.on('delete', changed);
    this.informer.on('connect', () => {
      this.watchHealthy = true;
    });
    this.informer.on('error', () => {
      this.watchHealthy = false;
      changed();
    });
    await this.informer.start();
  }
  async stop(): Promise<void> {
    this.stopping.abort();
    await this.informer?.stop();
  }
}
