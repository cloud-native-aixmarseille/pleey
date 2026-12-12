import assert from "node:assert/strict";
import { Writable } from "node:stream";
import {
  AppsV1Api,
  CoreV1Api,
  CustomObjectsApi,
  createConfiguration,
  Exec,
  KubeConfig,
  PatchStrategy,
  RbacAuthorizationV1Api,
  setHeaderOptions,
  type V1Pod,
  type V1PodTemplateSpec,
  type V1PolicyRule,
} from "@kubernetes/client-node";
import { AppEnvironment } from "@pleey/backend-configuration";
import { readDatabaseConfiguration } from "@pleey/backend-database/configuration";
import { createDatabase } from "@pleey/backend-database/runtime";

export interface CoordinationDeployment {
  readonly metadata: { readonly uid: string; readonly resourceVersion: string; readonly generation: number };
  readonly spec: {
    readonly deployment: { readonly template: V1PodTemplateSpec };
    readonly sunset: { readonly scaledownDelay: string; readonly deleteDelay: string };
  };
  readonly status?: {
    readonly observedGeneration: number;
    readonly currentVersion?: { readonly buildID: string };
    readonly targetVersion?: { readonly buildID: string };
    readonly deprecatedVersions?: readonly { readonly buildID: string; readonly status: string }[];
  };
}

/** Only used by the explicitly enabled qualification Job in the isolated test namespace. */
export class KubernetesDistributedFixture {
  readonly namespace = "pleey";
  readonly database = createDatabase(readDatabaseConfiguration(new AppEnvironment()));
  readonly core: CoreV1Api;
  private readonly objects: CustomObjectsApi;
  private readonly apps: AppsV1Api;
  private readonly rbac: RbacAuthorizationV1Api;
  private readonly exec: Exec;
  private readonly options = {
    middlewareMergeStrategy: "append" as const,
    middleware: createConfiguration({
      promiseMiddleware: [
        {
          pre: async (request) => {
            request.setSignal(AbortSignal.timeout(5000));
            return request;
          },
          post: async (response) => response,
        },
      ],
    }).middleware,
  };

  constructor() {
    assert.equal(process.env.PLEEY_TEST_KUBERNETES_DISTRIBUTED, "true");
    const credentials = new KubeConfig();
    credentials.loadFromCluster();
    this.core = credentials.makeApiClient(CoreV1Api);
    this.objects = credentials.makeApiClient(CustomObjectsApi);
    this.apps = credentials.makeApiClient(AppsV1Api);
    this.rbac = credentials.makeApiClient(RbacAuthorizationV1Api);
    this.exec = new Exec(credentials);
  }

  async workers() {
    return (
      await this.core.listNamespacedPod(
        {
          namespace: this.namespace,
          labelSelector: "app.kubernetes.io/instance=pleey,app.kubernetes.io/name=backend-realtime",
        },
        this.options,
      )
    ).items;
  }

  async scale(replicas: number, selected?: V1Pod) {
    const parameters = {
      group: "apps.kruise.io",
      version: "v1alpha1",
      namespace: this.namespace,
      plural: "clonesets",
      name: "pleey-backend-realtime",
    };
    const current = (await this.objects.getNamespacedCustomObject(parameters, this.options)) as {
      metadata: { uid: string; resourceVersion: string };
    };
    await this.objects.patchNamespacedCustomObject(
      {
        ...parameters,
        body: [
          { op: "test", path: "/metadata/uid", value: current.metadata.uid },
          { op: "test", path: "/metadata/resourceVersion", value: current.metadata.resourceVersion },
          { op: "replace", path: "/spec/replicas", value: replicas },
          {
            op: "add",
            path: "/spec/scaleStrategy",
            value: { podsToDelete: selected ? [selected.metadata?.name] : [] },
          },
        ],
      },
      setHeaderOptions("Content-Type", PatchStrategy.JsonPatch, this.options),
    );
  }

  async crash(worker: V1Pod) {
    const { name, uid, labels } = worker.metadata ?? {};
    assert(name && uid);
    const current = await this.core.readNamespacedPod({ namespace: this.namespace, name }, this.options);
    assert.equal(current.metadata?.uid, uid);
    const workerId = labels?.["pleey.io/worker-instance"];
    assert(workerId);
    // Pod deletion can run graceful shutdown. Kill the exact Node child instead,
    // after verifying its runtime incarnation inside the selected container.
    const command = [
      "node",
      "--input-type=module",
      "-e",
      `import assert from 'node:assert/strict';
       import { readFileSync } from 'node:fs';
       const response = await fetch('http://127.0.0.1:3002/inspect', { signal: AbortSignal.timeout(4000) });
       assert.equal((await response.json()).workerInstanceId, process.argv[1]);
       const children = readFileSync('/proc/1/task/1/children', 'utf8').trim().split(/\\s+/);
       const candidates = children.filter(pid =>
         readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\\0').includes('dist/main.js'));
       assert.equal(candidates.length, 1);
       process.stdout.write('fault-injected', () => process.kill(Number(candidates[0]), 'SIGKILL'));`,
      workerId,
    ];
    let output = "";
    const stdout = new Writable({
      write(chunk, _encoding, done) {
        output = (output + chunk.toString()).slice(-1024);
        done();
      },
    });
    let socket: Awaited<ReturnType<Exec["exec"]>> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let expired = false;
    try {
      await new Promise<void>((resolve, reject) => {
        const closed = () => (output === "fault-injected" ? resolve() : reject(new Error("CRASH_NOT_INJECTED")));
        timer = setTimeout(() => {
          expired = true;
          socket?.terminate();
          reject(new Error("CRASH_INJECTION_TIMEOUT"));
        }, 5000);
        void this.exec
          .exec(this.namespace, name, "backend-realtime", command, stdout, null, null, false, closed)
          .then((connection) => {
            socket = connection;
            if (expired) {
              socket.terminate();
              return;
            }
            socket.once("close", closed);
            socket.once("error", reject);
          }, reject);
      });
    } finally {
      clearTimeout(timer);
      socket?.close();
      stdout.destroy();
    }
  }

  async coordinationReplicas(replicas: number | null) {
    const parameters = {
      group: "temporal.io",
      version: "v1alpha1",
      namespace: this.namespace,
      plural: "workerdeployments",
      name: "pleey-coordination",
    };
    const current = (await this.objects.getNamespacedCustomObject(parameters, this.options)) as {
      metadata: { uid: string; resourceVersion: string };
    };
    await this.objects.patchNamespacedCustomObject(
      {
        ...parameters,
        body: [
          { op: "test", path: "/metadata/uid", value: current.metadata.uid },
          { op: "test", path: "/metadata/resourceVersion", value: current.metadata.resourceVersion },
          replicas === null
            ? { op: "remove", path: "/spec/deployment/replicas" }
            : { op: "add", path: "/spec/deployment/replicas", value: replicas },
        ],
      },
      setHeaderOptions("Content-Type", PatchStrategy.JsonPatch, this.options),
    );
  }

  async coordinationDeployment(): Promise<CoordinationDeployment> {
    return (await this.objects.getNamespacedCustomObject(
      {
        group: "temporal.io",
        version: "v1alpha1",
        namespace: this.namespace,
        plural: "workerdeployments",
        name: "pleey-coordination",
      },
      this.options,
    )) as CoordinationDeployment;
  }

  async coordinationTemplate(template: V1PodTemplateSpec, sunset: CoordinationDeployment["spec"]["sunset"]) {
    const current = await this.coordinationDeployment();
    await this.objects.patchNamespacedCustomObject(
      {
        group: "temporal.io",
        version: "v1alpha1",
        namespace: this.namespace,
        plural: "workerdeployments",
        name: "pleey-coordination",
        body: [
          { op: "test", path: "/metadata/uid", value: current.metadata.uid },
          { op: "test", path: "/metadata/resourceVersion", value: current.metadata.resourceVersion },
          { op: "replace", path: "/spec/deployment/template", value: template },
          { op: "replace", path: "/spec/sunset", value: sunset },
        ],
      },
      setHeaderOptions("Content-Type", PatchStrategy.JsonPatch, this.options),
    );
  }

  async fleetReplicas(replicas: number) {
    const target = { namespace: this.namespace, name: "pleey-backend-fleet-control" };
    const current = await this.apps.readNamespacedDeployment(target, this.options);
    await this.apps.patchNamespacedDeployment(
      {
        ...target,
        body: [
          { op: "test", path: "/metadata/uid", value: current.metadata?.uid },
          { op: "test", path: "/metadata/resourceVersion", value: current.metadata?.resourceVersion },
          { op: "replace", path: "/spec/replicas", value: replicas },
        ],
      },
      setHeaderOptions("Content-Type", PatchStrategy.JsonPatch, this.options),
    );
  }

  async fleetControllers() {
    return (
      await this.core.listNamespacedPod(
        {
          namespace: this.namespace,
          labelSelector: "app.kubernetes.io/instance=pleey,app.kubernetes.io/name=backend-fleet-control",
        },
        this.options,
      )
    ).items;
  }

  async fleetPermissions() {
    return this.rbac.readNamespacedRole(
      { namespace: this.namespace, name: "pleey-backend-fleet-control" },
      this.options,
    );
  }

  async setFleetPermissions(rules: V1PolicyRule[]) {
    const current = await this.fleetPermissions();
    await this.rbac.patchNamespacedRole(
      {
        namespace: this.namespace,
        name: "pleey-backend-fleet-control",
        body: [
          { op: "test", path: "/metadata/uid", value: current.metadata?.uid },
          { op: "test", path: "/metadata/resourceVersion", value: current.metadata?.resourceVersion },
          { op: "replace", path: "/rules", value: rules },
        ],
      },
      setHeaderOptions("Content-Type", PatchStrategy.JsonPatch, this.options),
    );
  }

  async coordinators() {
    return (
      await this.core.listNamespacedPod(
        {
          namespace: this.namespace,
          labelSelector: "app.kubernetes.io/instance=pleey,app.kubernetes.io/name=backend-coordination",
        },
        this.options,
      )
    ).items;
  }

  isReady(worker: V1Pod) {
    return (
      !worker.metadata?.deletionTimestamp &&
      worker.status?.conditions?.some((condition) => condition.type === "Ready" && condition.status === "True")
    );
  }

  async close() {
    try {
      await this.coordinationReplicas(1);
      await this.scale(2);
      // Remove this test client's static override. The native controller defaults to one;
      // the next Helm configuration must be free to delegate counts to its per-version HPA.
      await this.coordinationReplicas(null);
    } finally {
      await this.database.$client.end();
    }
  }
}
