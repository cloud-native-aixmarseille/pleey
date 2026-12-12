import { setTimeout as delay } from 'node:timers/promises';
import { AppEnvironment, FleetControlConfiguration } from '@pleey/backend-configuration';
import { WorkerDrainState } from '@pleey/backend-parties/lifecycle';
import { z } from 'zod';

const identity = z.object({
  id: z.uuid(),
  installationId: z.uuid(),
  platformReference: z.string().min(1),
  generation: z.number().int().positive(),
  drainId: z.uuid().nullable(),
});
const observation = z.object({ workerInstanceId: z.uuid(), installationId: z.uuid(), worker: identity.nullable() });
const receipt = z.object({
  id: z.uuid(),
  installationId: z.uuid(),
  workerInstanceId: z.uuid(),
  generation: z.number().int().positive(),
  state: z.enum(WorkerDrainState),
});

/** Native platform hook: await a core-owned receipt; never terminate or relocate a worker here. */
async function main() {
  const cancel = process.argv[2] === 'cancel';
  if (process.argv.slice(2).some((argument) => argument !== 'cancel')) throw new Error('INVALID_DRAIN_ACTION');
  const environment = new AppEnvironment();
  const fleet = new FleetControlConfiguration(environment).read();
  const port = environment.has('REALTIME_CONTROL_PORT') ? environment.getPort('REALTIME_CONTROL_PORT') : 3002;
  const budgetMs = environment.has('REALTIME_DRAIN_TIMEOUT_MS')
    ? environment.getBoundedInteger('REALTIME_DRAIN_TIMEOUT_MS', 1000, 120000)
    : 30000;
  const deadline = AbortSignal.timeout(budgetMs);
  const inspect = async () => {
    const response = await fetch(`http://127.0.0.1:${port}/inspect`, {
      signal: AbortSignal.any([deadline, AbortSignal.timeout(5000)]),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('DRAIN_INSPECTION_UNAVAILABLE');
    return observation.parse(await response.json());
  };
  const initial = await inspect();
  const worker = initial.worker;
  if (!worker || initial.workerInstanceId !== worker.id || initial.installationId !== worker.installationId)
    throw new Error('DRAIN_IDENTITY_UNAVAILABLE');
  if (cancel && !worker.drainId) return;
  const request = {
    installationId: worker.installationId,
    workerInstanceId: worker.id,
    platformReference: worker.platformReference,
    expectedGeneration: worker.generation,
    operationId: worker.drainId ?? crypto.randomUUID(),
  };
  let accepted = false;
  while (!deadline.aborted) {
    let response: Response;
    try {
      const path = cancel
        ? '/lifecycle/drains/cancel'
        : accepted
          ? '/lifecycle/workers/inspect'
          : '/lifecycle/drains/begin';
      response = await fetch(new URL(path, fleet.url), {
        method: 'POST',
        headers: { authorization: `Bearer ${fleet.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(
          accepted && !cancel ? { installationId: worker.installationId, workerInstanceId: worker.id } : request,
        ),
        signal: AbortSignal.any([deadline, AbortSignal.timeout(5000)]),
        redirect: 'error',
      });
    } catch {
      await delay(200, undefined, { signal: deadline });
      continue;
    }
    if ([400, 401, 403, 404].includes(response.status)) throw new Error('DRAIN_REQUEST_REJECTED');
    if (response.ok) {
      const body: unknown = await response.json();
      const current =
        accepted && !cancel ? z.object({ drain: receipt.nullable() }).parse(body).drain : receipt.parse(body);
      if (
        !current ||
        current.id !== request.operationId ||
        current.installationId !== worker.installationId ||
        current.workerInstanceId !== worker.id ||
        current.generation !== worker.generation
      )
        throw new Error('DRAIN_OPERATION_CHANGED');
      accepted = true;
      if (cancel) {
        if (current.state === WorkerDrainState.CANCELED) return;
        await delay(200, undefined, { signal: deadline });
        continue;
      }
      if (current.state === WorkerDrainState.CANCELED) throw new Error('DRAIN_OPERATION_CANCELED');
      if (current.state === WorkerDrainState.COMPLETED) {
        const final = await inspect();
        if (
          final.workerInstanceId !== worker.id ||
          final.worker?.generation !== worker.generation ||
          final.worker.drainId !== request.operationId
        )
          throw new Error('DRAIN_INCARNATION_CHANGED');
        process.stdout.write(`${JSON.stringify({ operationId: request.operationId, state: current.state })}\n`);
        return;
      }
    } else await response.body?.cancel();
    await delay(200, undefined, { signal: deadline });
  }
  throw new Error('DRAIN_TIMEOUT');
}
void main().catch(() => {
  process.stderr.write('WORKER_REMOVAL_DEFERRED: the worker has no current completed drain receipt.\n');
  process.exitCode = 1;
});
