import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readInstallationEpoch } from "@pleey/backend-database/runtime";
import {
  DatabasePartyStatus,
  parties,
  partyCommandReceipts,
  partyOwnership,
  partyTransfers,
  roundExecutions,
  workerDrains,
  workerInstances,
} from "@pleey/backend-database/schema";
import {
  PartyTransferKind,
  PartyTransferState,
  WorkerAdmissionState,
  WorkerDrainState,
} from "@pleey/backend-parties/lifecycle";
import { waitForPartyState } from "@pleey/backend-realtime/testing";
import { PartyCommandKind, PartyConnectionIntent, PartyRoundState, PartyStatus } from "@pleey/domain/party";
import { and, eq } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import { DeployedCoordinationFixture } from "./fixtures/deployed-coordination.fixture.js";
import { DeployedPartyFixture } from "./fixtures/deployed-party.fixture.js";
import { KubernetesDistributedFixture } from "./fixtures/kubernetes-distributed.fixture.js";

describe.runIf(process.env.PLEEY_TEST_KUBERNETES_DISTRIBUTED === "true")("Deployed Kubernetes handover", () => {
  it("retains pinned coordination versions across controller promotion and rollback, then retires the drained version", async () => {
    // Arrange: a real fleet-controller outage holds the production reconciliation workflow open.
    const cluster = new KubernetesDistributedFixture();
    onTestFinished(() => cluster.close());
    const native = new DeployedCoordinationFixture();
    onTestFinished(() => native.close());
    const original = await cluster.coordinationDeployment();
    onTestFinished(() => cluster.fleetReplicas(1));
    onTestFinished(() => cluster.coordinationTemplate(original.spec.deployment.template, original.spec.sunset));
    const address = process.env.PLEEY_TEST_TEMPORAL_ADDRESS;
    const namespace = process.env.PLEEY_TEST_TEMPORAL_NAMESPACE;
    assert(address && namespace && original.status?.currentVersion);
    const previousBuild = original.status.currentVersion.buildID;
    const installationId = await readInstallationEpoch(cluster.database);
    const deploymentName = `${cluster.namespace}/pleey-coordination`;
    await native.open(address, namespace);
    await cluster.fleetReplicas(0);
    await expect.poll(async () => (await cluster.fleetControllers()).length, { timeout: 60000 }).toBe(0);
    const previous = await native.reconcile(installationId, deploymentName);
    await expect
      .poll(
        async () =>
          (await native.describe(previous)).raw.workflowExecutionInfo?.versioningInfo?.deploymentVersion?.buildId,
        { timeout: 20000 },
      )
      .toBe(previousBuild);

    // Act: change the native pod-template identity, preserving the same qualified workflow/activity contract.
    const nextTemplate = structuredClone(original.spec.deployment.template);
    nextTemplate.metadata ??= {};
    nextTemplate.metadata.annotations = {
      ...nextTemplate.metadata.annotations,
      "pleey.io/qualification-rollout": randomUUID(),
    };
    // Shorten only the optional post-drain wait. Native Temporal drainage remains authoritative.
    const sunset = { ...original.spec.sunset, scaledownDelay: "0s" };
    await cluster.coordinationTemplate(nextTemplate, sunset);
    await expect
      .poll(
        async () => {
          const current = await cluster.coordinationDeployment();
          return (
            Boolean(current.status?.currentVersion?.buildID) &&
            current.status?.observedGeneration === current.metadata.generation &&
            current.status?.currentVersion?.buildID !== previousBuild &&
            current.status?.currentVersion?.buildID === current.status?.targetVersion?.buildID
          );
        },
        { timeout: 90000 },
      )
      .toBe(true);
    const nextBuild = (await cluster.coordinationDeployment()).status?.currentVersion?.buildID;
    assert(nextBuild && nextBuild !== previousBuild);
    expect(
      (await cluster.coordinators()).some(
        (pod) => pod.metadata?.labels?.["temporal.io/build-id"] === previousBuild && cluster.isReady(pod),
      ),
    ).toBe(true);
    expect((await native.describe(previous)).status.name).toBe("RUNNING");
    const next = await native.reconcile(installationId, deploymentName);
    await expect
      .poll(
        async () => (await native.describe(next)).raw.workflowExecutionInfo?.versioningInfo?.deploymentVersion?.buildId,
        { timeout: 20000 },
      )
      .toBe(nextBuild);
    await cluster.coordinationTemplate(original.spec.deployment.template, sunset);
    await expect
      .poll(async () => (await cluster.coordinationDeployment()).status?.currentVersion?.buildID, { timeout: 90000 })
      .toBe(previousBuild);
    expect(
      (await cluster.coordinators()).some(
        (pod) => pod.metadata?.labels?.["temporal.io/build-id"] === nextBuild && cluster.isReady(pod),
      ),
    ).toBe(true);

    // Assert: restoring the actual fleet process completes both pinned versions before native retirement.
    await cluster.fleetReplicas(1);
    for (const [operation, buildId] of [
      [previous, previousBuild],
      [next, nextBuild],
    ] as const) {
      await expect
        .poll(async () => (await native.describe(operation)).status.name, { timeout: 60000 })
        .toBe("COMPLETED");
      expect(
        (await native.describe(operation)).raw.workflowExecutionInfo?.versioningInfo?.deploymentVersion?.buildId,
      ).toBe(buildId);
    }
    await expect
      .poll(
        async () => {
          const state = await cluster.coordinationDeployment();
          const drained =
            state.status?.deprecatedVersions?.find((version) => version.buildID === nextBuild)?.status === "Drained";
          const remaining = (await cluster.coordinators()).some(
            (pod) => pod.metadata?.labels?.["temporal.io/build-id"] === nextBuild,
          );
          return drained && !remaining;
        },
        { timeout: 300000, interval: 1000 },
      )
      .toBe(true);
  }, 600000);

  it("cancels accepted removal when desired capacity returns before cutover, despite queued workflow starts", async () => {
    // Arrange: stopping the native coordination consumers holds real accepted work before cutover.
    const cluster = new KubernetesDistributedFixture();
    onTestFinished(() => cluster.close());
    const journey = new DeployedPartyFixture("https://pleey.test");
    onTestFinished(() => journey.close());
    await expect
      .poll(async () => (await cluster.workers()).filter((pod) => cluster.isReady(pod)).length, { timeout: 60000 })
      .toBe(2);
    await journey.open();
    const [original] = await cluster.database
      .select()
      .from(partyOwnership)
      .where(eq(partyOwnership.partyId, journey.partyId));
    const workerId = original.workerInstanceId;
    assert(workerId);
    const source = (await cluster.workers()).find(
      (pod) => pod.metadata?.labels?.["pleey.io/worker-instance"] === original.workerInstanceId,
    );
    assert(source);
    await cluster.coordinationReplicas(0);
    await expect.poll(async () => (await cluster.coordinators()).length, { timeout: 45000 }).toBe(0);

    // Act: native before-deletion gate admits a durable drain, then renewed demand cancels removal.
    await cluster.scale(1, source);
    await expect
      .poll(
        async () =>
          (await cluster.database.select().from(workerDrains).where(eq(workerDrains.workerInstanceId, workerId)))[0]
            ?.state,
        { timeout: 15000 },
      )
      .toBe(WorkerDrainState.DRAINING);
    await cluster.scale(2);

    // Assert: the exact source remains serving under a new worker generation; old queued work cannot move its party.
    await expect
      .poll(
        async () =>
          (await cluster.database.select().from(workerDrains).where(eq(workerDrains.workerInstanceId, workerId)))[0]
            ?.state,
        { timeout: 15000 },
      )
      .toBe(WorkerDrainState.CANCELED);
    const [worker] = await cluster.database.select().from(workerInstances).where(eq(workerInstances.id, workerId));
    expect(worker.admission).toBe(WorkerAdmissionState.SERVING);
    expect(worker.generation).toBeGreaterThan(1);
    expect(
      (await cluster.workers()).some((pod) => pod.metadata?.uid === source.metadata?.uid && cluster.isReady(pod)),
    ).toBe(true);
    await cluster.coordinationReplicas(1);
    await expect
      .poll(async () => (await cluster.coordinators()).some((pod) => cluster.isReady(pod)), { timeout: 45000 })
      .toBe(true);
    const player = journey.players[0].room;
    expect(player.connection.isOpen).toBe(true);
    expect(player.state.common.roundState).toBe(PartyRoundState.OPEN);
    const selectedActionId = player.state.common.options[0]?.id;
    assert(selectedActionId);
    await player.request(PartyCommandKind.ANSWER, {
      commandId: randomUUID(),
      roundExecutionId: player.state.common.roundExecutionId,
      selectedActionId,
    });
    expect(
      (await cluster.database.select().from(partyOwnership).where(eq(partyOwnership.partyId, journey.partyId)))[0]
        .generation,
    ).toBe(original.generation);
  }, 150000);

  it("retains traffic and the deletion gate during inventory loss, then hands over and recovers a crash without a browser", async () => {
    // Arrange: native platform/engine/proxy paths are required to prove the before-deletion gate.
    const cluster = new KubernetesDistributedFixture();
    onTestFinished(() => cluster.close());
    const journey = new DeployedPartyFixture("https://pleey.test");
    onTestFinished(() => journey.close());
    await expect
      .poll(async () => (await cluster.workers()).filter((pod) => cluster.isReady(pod)).length, { timeout: 60000 })
      .toBe(2);
    await journey.open();
    const first = journey.players[0];
    const roundExecutionId = first.room.state.common.roundExecutionId;
    const answer = {
      commandId: randomUUID(),
      roundExecutionId,
      selectedActionId: first.room.state.common.options.find((option) => option.text === "Correct")?.id,
    };
    assert(answer.selectedActionId);
    const receipt = await first.room.request(PartyCommandKind.ANSWER, answer);
    const owner = async () =>
      (await cluster.database.select().from(partyOwnership).where(eq(partyOwnership.partyId, journey.partyId)))[0];
    const original = await owner();
    assert(original.workerInstanceId);
    const [worker] = await cluster.database
      .select()
      .from(workerInstances)
      .where(eq(workerInstances.id, original.workerInstanceId));
    const source = (await cluster.workers()).find((pod) => pod.metadata?.uid === worker.platformReference);
    assert(source);
    const connections = journey.players.map((player) => ({
      ...player,
      proof: player.room.reconnectionToken,
      commandId: randomUUID(),
    }));
    const receiptBefore = await cluster.database
      .select()
      .from(partyCommandReceipts)
      .where(eq(partyCommandReceipts.commandId, answer.commandId));

    // Act: lose native inventory/watch permissions and restart fleet control. Missing
    // observations must never become evidence that a serving worker disappeared.
    const permissions = (await cluster.fleetPermissions()).rules;
    assert(permissions);
    const native = new DeployedCoordinationFixture();
    onTestFinished(() => native.close());
    const address = process.env.PLEEY_TEST_TEMPORAL_ADDRESS;
    const namespace = process.env.PLEEY_TEST_TEMPORAL_NAMESPACE;
    assert(address && namespace);
    await native.open(address, namespace);
    try {
      // A complete Pod list with one unreachable runtime is partial evidence,
      // not proof that its execution disappeared. Exercise the real RBAC boundary.
      const reachable = (await cluster.workers())
        .filter((pod) => pod.metadata?.uid !== source.metadata?.uid)
        .map((pod) => pod.metadata?.name);
      assert(reachable.length > 0 && reachable.every((name): name is string => Boolean(name)));
      await cluster.setFleetPermissions(
        permissions.map((rule) =>
          rule.resources?.includes("pods/exec") ? { ...rule, resourceNames: reachable } : rule,
        ),
      );
      const observation = await native.reconcile(
        await readInstallationEpoch(cluster.database),
        `${cluster.namespace}/pleey-coordination`,
      );
      await expect
        .poll(async () => (await native.describe(observation)).status.name, { timeout: 30000 })
        .toBe("COMPLETED");
      expect(await first.room.request(PartyCommandKind.ANSWER, answer)).toEqual(receipt);
      expect((await owner()).generation).toBe(original.generation);
      await cluster.fleetReplicas(0);
      await expect.poll(async () => (await cluster.fleetControllers()).length, { timeout: 45000 }).toBe(0);
      await cluster.setFleetPermissions(
        permissions.map((rule) =>
          rule.resources?.includes("pods")
            ? { ...rule, verbs: rule.verbs.filter((verb) => verb !== "list" && verb !== "watch") }
            : rule,
        ),
      );
      await cluster.fleetReplicas(1);
      await expect
        .poll(
          async () =>
            (await cluster.fleetControllers()).some((pod) =>
              pod.status?.containerStatuses?.some((container) => container.restartCount > 0),
            ),
          { timeout: 60000 },
        )
        .toBe(true);
      await cluster.scale(1, source);
      await expect
        .poll(
          async () =>
            (await cluster.workers()).find((pod) => pod.metadata?.uid === source.metadata?.uid)?.metadata?.labels?.[
              "lifecycle.apps.kruise.io/state"
            ],
          { timeout: 15000 },
        )
        .toBe("PreparingDelete");
      expect(first.room.connection.isOpen).toBe(true);
      expect(await first.room.request(PartyCommandKind.ANSWER, answer)).toEqual(receipt);
      expect((await owner()).generation).toBe(original.generation);
      expect(
        (await cluster.database.select().from(workerInstances).where(eq(workerInstances.id, worker.id)))[0].admission,
      ).toBe(WorkerAdmissionState.SERVING);
    } finally {
      await cluster.setFleetPermissions(permissions);
    }
    // Native reconciliation resumes after access returns; no test invokes transfer activities.
    const reattached = await Promise.all(
      connections.map(async (connection) => {
        await expect.poll(() => connection.room.connection.isOpen, { timeout: 60000 }).toBe(false);
        let replacement: Awaited<ReturnType<DeployedPartyFixture["join"]>> | undefined;
        await expect
          .poll(
            async () => {
              try {
                replacement = await journey.join(
                  connection.cookie,
                  PartyConnectionIntent.REATTACH,
                  connection.proof,
                  connection.commandId,
                );
                await journey.ready(replacement);
                return true;
              } catch {
                return false;
              }
            },
            { timeout: 15000, interval: 100 },
          )
          .toBe(true);
        assert(replacement);
        return replacement;
      }),
    );

    // Assert: public continuity and SQL evidence agree before Kubernetes removes the original process.
    await waitForPartyState(reattached[0], (state) => state.common.status === PartyStatus.ACTIVE);
    expect(await reattached[0].request(PartyCommandKind.ANSWER, answer)).toEqual(receipt);
    expect(reattached[0].state.common.roundExecutionId).toBe(roundExecutionId);
    expect(reattached[0].state.common.scoringExcluded).toBe(false);
    await expect.poll(async () => (await cluster.workers()).length, { timeout: 60000 }).toBe(1);
    expect((await cluster.workers()).some((pod) => pod.metadata?.uid === source.metadata?.uid)).toBe(false);
    const [drain] = await cluster.database
      .select()
      .from(workerDrains)
      .where(eq(workerDrains.workerInstanceId, worker.id));
    expect(drain.state).toBe(WorkerDrainState.COMPLETED);
    const [transfer] = await cluster.database.select().from(partyTransfers).where(eq(partyTransfers.drainId, drain.id));
    await expect
      .poll(
        async () =>
          (await cluster.database.select().from(partyTransfers).where(eq(partyTransfers.id, transfer.id)))[0].state,
        { timeout: 10000 },
      )
      .toBe(PartyTransferState.COMPLETED);
    expect((await owner()).generation).toBeGreaterThan(original.generation);

    await cluster.scale(2);
    await expect
      .poll(async () => (await cluster.workers()).filter((pod) => cluster.isReady(pod)).length, { timeout: 60000 })
      .toBe(2);
    const successor = (await cluster.workers()).find(
      (pod) => pod.metadata?.labels?.["pleey.io/worker-instance"] === transfer.destinationWorkerInstanceId,
    );
    assert(successor);
    await journey.disconnect();
    const crashedAt = performance.now();
    await cluster.crash(successor);
    await expect
      .poll(
        async () => {
          const [state] = await cluster.database
            .select({
              status: parties.status,
              generation: partyOwnership.generation,
              workerInstanceId: partyOwnership.workerInstanceId,
              roundState: roundExecutions.state,
              scoringExcluded: roundExecutions.scoringExcluded,
              recoveryState: partyTransfers.state,
            })
            .from(parties)
            .innerJoin(partyOwnership, eq(partyOwnership.partyId, parties.id))
            .innerJoin(roundExecutions, eq(roundExecutions.id, roundExecutionId))
            .innerJoin(
              partyTransfers,
              and(
                eq(partyTransfers.partyId, parties.id),
                eq(partyTransfers.destinationGeneration, partyOwnership.generation),
                eq(partyTransfers.kind, PartyTransferKind.RECOVERY),
              ),
            )
            .where(eq(parties.id, journey.partyId));
          return (
            state && {
              ...state,
              activated:
                state.recoveryState === PartyTransferState.ACTIVE ||
                state.recoveryState === PartyTransferState.COMPLETED,
              ownershipChanged:
                state.workerInstanceId !== transfer.destinationWorkerInstanceId &&
                state.generation > (transfer.destinationGeneration ?? 0),
            }
          );
        },
        { timeout: 15000 },
      )
      .toMatchObject({
        status: DatabasePartyStatus.PAUSED,
        roundState: PartyRoundState.INTERRUPTED,
        scoringExcluded: true,
        activated: true,
        ownershipChanged: true,
      });
    // Recovery must activate without a browser. Public host access then proves
    // the approved paused-playable milestone, independently of source cleanup.
    const pausedAt = performance.now();
    const recoveredHost = await journey.reattachHost();
    expect(recoveredHost.state.common.status).toBe(PartyStatus.PAUSED);
    expect(recoveredHost.state.common.roundState).toBe(PartyRoundState.INTERRUPTED);
    const playableAt = performance.now();
    expect(playableAt - crashedAt).toBeLessThanOrEqual(15000);
    await expect
      .poll(
        async () =>
          (
            await cluster.database
              .select({ state: partyTransfers.state })
              .from(partyTransfers)
              .innerJoin(partyOwnership, eq(partyOwnership.partyId, partyTransfers.partyId))
              .where(
                and(
                  eq(partyTransfers.partyId, journey.partyId),
                  eq(partyTransfers.destinationGeneration, partyOwnership.generation),
                  eq(partyTransfers.kind, PartyTransferKind.RECOVERY),
                ),
              )
          )[0]?.state,
        { timeout: 60000 },
      )
      .toBe(PartyTransferState.COMPLETED);
    process.stdout.write(
      `${JSON.stringify({ scenario: "kubernetes-process-crash", milliseconds: { paused: pausedAt - crashedAt, hostPlayable: playableAt - crashedAt, cleanupCompleted: performance.now() - crashedAt } })}\n`,
    );
    expect(
      await cluster.database
        .select()
        .from(partyCommandReceipts)
        .where(eq(partyCommandReceipts.commandId, answer.commandId)),
    ).toEqual(receiptBefore);
  }, 180000);
});
