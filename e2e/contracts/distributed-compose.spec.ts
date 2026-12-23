import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { readInstallationEpoch } from "@pleey/backend-database/runtime";
import { partyCommandReceipts, partyOwnership, roundExecutions, workerDrains } from "@pleey/backend-database/schema";
import { WorkerDrainState } from "@pleey/backend-parties/lifecycle";
import { waitForPartyState } from "@pleey/backend-realtime/testing";
import { PartyCommandKind, PartyConnectionIntent, PartyRoundState, PartyStatus } from "@pleey/domain/party";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import { PlayerTraffic, recordAnswerFeedback } from "../tests/helpers/player-network.js";
import { ComposeDistributedFixture } from "./fixtures/compose-distributed.fixture.js";
import { DeployedBrowserFixture } from "./fixtures/deployed-browser.fixture.js";
import { DeployedCoordinationFixture } from "./fixtures/deployed-coordination.fixture.js";
import { DeployedPartyFixture } from "./fixtures/deployed-party.fixture.js";

describe.runIf(Boolean(process.env.PLEEY_TEST_COMPOSE_DISTRIBUTED))("Deployed Compose lifecycle", () => {
  it("redirects HTTP links to the public HTTPS port with the path and query intact", async () => {
    // The existing fixture publishes HTTPS on a different port from Traefik's internal listener.
    const directory = process.env.PLEEY_TEST_COMPOSE_DISTRIBUTED;
    assert(directory);
    const installation = new ComposeDistributedFixture(directory);
    onTestFinished(() => installation.close());
    await installation.open();
    const path = "/install?lang=fr&from=party%2Fjoin";

    const response = await fetch(new URL(path, await installation.httpOrigin()), {
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel();

    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(`${installation.origin}${path}`);
  });

  it("retains required versions after interrupted promotion, rolls back and retires only native-drained workers", async () => {
    // Arrange: the actual fleet process is unavailable while production workflows run on both versions.
    const directory = process.env.PLEEY_TEST_COMPOSE_DISTRIBUTED;
    assert(directory);
    const installation = new ComposeDistributedFixture(directory);
    onTestFinished(() => installation.close());
    await installation.open();
    const native = new DeployedCoordinationFixture();
    onTestFinished(() => native.close());
    await native.open(installation.temporal.address, installation.temporal.namespace);
    const { deploymentName, buildId } = installation.temporal;
    const installationId = await readInstallationEpoch(installation.database);
    await installation.fleetPaused(true);
    const previous = await native.reconcile(installationId, deploymentName);
    await expect
      .poll(
        async () =>
          (await native.describe(previous)).raw.workflowExecutionInfo?.versioningInfo?.deploymentVersion?.buildId,
        { timeout: 20000 },
      )
      .toBe(buildId);
    const nextBuild = `qualification-${randomUUID()}`;
    const promotion = new AbortController();
    const rollback = new AbortController();

    // Act + Assert: interrupt the serialized command after promotion, while the old workflow still needs its image.
    const pendingPromotion = installation.coordinationVersion(nextBuild, promotion.signal);
    const interruptedPromotion = expect(pendingPromotion).rejects.toThrow();
    let pendingRollback: Promise<void> | undefined;
    try {
      await expect.poll(() => native.currentBuild(deploymentName), { timeout: 60000 }).toBe(nextBuild);
      expect((await native.describe(previous)).status.name).toBe("RUNNING");
      expect(
        (await installation.workers("backend-coordination"))
          .map((worker) => worker.Config.Labels["io.pleey.coordination.build-id"])
          .sort(),
      ).toEqual([buildId, nextBuild].sort());
      const next = await native.reconcile(installationId, deploymentName);
      await expect
        .poll(
          async () =>
            (await native.describe(next)).raw.workflowExecutionInfo?.versioningInfo?.deploymentVersion?.buildId,
          { timeout: 20000 },
        )
        .toBe(nextBuild);
      promotion.abort();
      await interruptedPromotion;
      pendingRollback = installation.coordinationVersion(buildId, rollback.signal);
      await expect.poll(() => native.currentBuild(deploymentName), { timeout: 60000 }).toBe(buildId);
      expect(await installation.workers("backend-coordination")).toHaveLength(2);
      await installation.fleetPaused(false);
      for (const operation of [previous, next])
        await expect
          .poll(async () => (await native.describe(operation)).status.name, { timeout: 60000 })
          .toBe("COMPLETED");
      await pendingRollback;
      expect(
        (await installation.workers("backend-coordination")).map(
          (worker) => worker.Config.Labels["io.pleey.coordination.build-id"],
        ),
      ).toEqual([buildId]);
    } finally {
      promotion.abort();
      rollback.abort();
      await Promise.allSettled([interruptedPromotion, pendingRollback]);
    }
  }, 420000);

  it("retains workers after a refused hook, cancels safely, then hands parties over during reduction and replacement", async () => {
    // Arrange: both workers own an active party, so native container selection cannot pick an idle shortcut.
    const directory = process.env.PLEEY_TEST_COMPOSE_DISTRIBUTED;
    assert(directory);
    const installation = new ComposeDistributedFixture(directory);
    onTestFinished(() => installation.close());
    await installation.open();
    const journeys = [new DeployedPartyFixture(installation.origin), new DeployedPartyFixture(installation.origin)];
    for (const journey of journeys) {
      onTestFinished(() => journey.close());
      await journey.open();
    }
    const originalWorkers = (await installation.workers()).map((worker) => worker.Id).sort();
    expect(originalWorkers).toHaveLength(2);
    const owners = await Promise.all(
      journeys.map(
        async (journey) =>
          (
            await installation.database.select().from(partyOwnership).where(eq(partyOwnership.partyId, journey.partyId))
          )[0],
      ),
    );
    expect(new Set(owners.map((owner) => owner.workerInstanceId)).size).toBe(2);

    // Act: an unavailable engine consumer makes the actual Compose hook refuse process termination.
    await installation.coordinationPaused(true);
    await expect(installation.rejectedReduction()).rejects.toThrow();
    expect((await installation.workers()).map((worker) => worker.Id).sort()).toEqual(originalWorkers);
    await installation.scale(2);
    expect(
      (await installation.database.select().from(workerDrains)).every(
        (drain) => drain.state === WorkerDrainState.CANCELED,
      ),
    ).toBe(true);

    // Interrupt the actual serialized release command after durable intent exists.
    // The engine is still paused, so termination must leave both healthy processes available.
    const interrupted = new AbortController();
    const reduction = installation.scale(1, interrupted.signal);
    const rejected = expect(reduction).rejects.toThrow();
    try {
      await expect
        .poll(
          async () =>
            (await installation.database.select().from(workerDrains)).some((drain) => drain.terminalAt === null),
          { timeout: 20000 },
        )
        .toBe(true);
    } finally {
      interrupted.abort();
      await rejected;
    }
    expect((await installation.workers()).map((worker) => worker.Id).sort()).toEqual(originalWorkers);
    // Retry must reacquire the OS lock, reconcile native identities and cancel retained intent.
    await installation.scale(2);
    expect((await installation.database.select().from(workerDrains)).every((drain) => drain.terminalAt !== null)).toBe(
      true,
    );
    await installation.coordinationPaused(false);

    // Assert public continuity through the configured count change and a real Compose replacement.
    const connections = await Promise.all(
      journeys.map(async (journey) => {
        const room = journey.players[0].room;
        await journey.ready(room);
        await waitForPartyState(room, (state) => state.common.status === PartyStatus.ACTIVE);
        const answer = {
          commandId: randomUUID(),
          roundExecutionId: room.state.common.roundExecutionId,
          selectedActionId: room.state.common.options[0]?.id,
        };
        const receipt = await room.request(PartyCommandKind.ANSWER, answer);
        return { journey, room, answer, receipt, proof: room.reconnectionToken, commandId: randomUUID() };
      }),
    );
    for (const operation of [() => installation.scale(1), () => installation.replace()]) {
      await operation();
      for (const connection of connections) {
        const replacement = connection.room.connection.isOpen
          ? connection.room
          : await connection.journey.join(
              connection.journey.players[0].cookie,
              PartyConnectionIntent.REATTACH,
              connection.proof,
              connection.commandId,
            );
        await connection.journey.ready(replacement);
        await waitForPartyState(replacement, (state) => state.common.status === PartyStatus.ACTIVE);
        expect(await replacement.request(PartyCommandKind.ANSWER, connection.answer)).toEqual(connection.receipt);
        expect(replacement.state.common.roundExecutionId).toBe(connection.answer.roundExecutionId);
        expect(replacement.state.common.scoringExcluded).toBe(false);
        connection.room = replacement;
        connection.proof = replacement.reconnectionToken;
        connection.commandId = randomUUID();
      }
    }
    const replacements = await installation.workers();
    expect(replacements).toHaveLength(2);
    expect(
      replacements.every((worker) => !originalWorkers.includes(worker.Id) && worker.State.Health?.Status === "healthy"),
    ).toBe(true);
  }, 240000);

  it("recovers a mobile browser's uncertain answer when worker replacement loses the final handover notification", async () => {
    // Arrange: real mobile UI, constrained bandwidth and a committed reply hidden from its browser.
    const directory = process.env.PLEEY_TEST_COMPOSE_DISTRIBUTED;
    assert(directory);
    const installation = new ComposeDistributedFixture(directory);
    onTestFinished(() => installation.close());
    await installation.open();
    const journey = new DeployedPartyFixture(installation.origin);
    onTestFinished(() => journey.close());
    await journey.open({ start: false });
    const browserFixture = new DeployedBrowserFixture();
    onTestFinished(() => browserFixture.close());
    const browser = await browserFixture.open();
    const host = await browser.newPage({ ignoreHTTPSErrors: true, locale: "en-US" });
    await host.context().addCookies(
      journey.host.cookie.split(";").map((cookie) => {
        const separator = cookie.indexOf("=");
        return {
          name: cookie.slice(0, separator).trim(),
          value: cookie.slice(separator + 1),
          url: installation.origin,
        };
      }),
    );
    await host.goto(`${installation.origin}/party/${journey.partyId}/lobby`);
    const start = host.getByRole("button", { name: "Start party", exact: true });
    const takeControl = host.getByRole("button", { name: "Control from this device", exact: true });
    await expect
      .poll(async () => (await start.isEnabled()) || (await takeControl.isVisible()), { timeout: 15000 })
      .toBe(true);
    if (await takeControl.isVisible()) await takeControl.click();

    const guest = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      ignoreHTTPSErrors: true,
      locale: "en-US",
    });
    let connections = 0;
    let blockedConnection = 0;
    const traffic = new PlayerTraffic();
    await guest.routeWebSocket(/\/realtime\//, (route) => {
      const connection = ++connections;
      traffic.observe(route, () => connection === blockedConnection);
    });
    const conditions = { urlPattern: "", latency: 200, downloadThroughput: 200_000, uploadThroughput: 32_000 };
    const network = await guest.context().newCDPSession(guest);
    await network.send("Network.enable");
    await network.send("Network.emulateNetworkConditionsByRule", { matchedNetworkConditions: [conditions] });
    await guest.goto(`${installation.origin}/join/${journey.host.room.state.common.pin}`);
    await guest.getByLabel("Guest nickname").fill("Mobile handover guest");
    await guest.getByRole("button", { name: "Join as guest", exact: true }).click();
    await expect.poll(() => guest.url(), { timeout: 15000 }).toContain(`/party/${journey.partyId}`);
    await journey.disconnect();
    await start.click();
    const answer = guest.getByRole("button", { name: "Correct", exact: true });
    await expect.poll(() => answer.isEnabled(), { timeout: 15000 }).toBe(true);
    await recordAnswerFeedback(answer);
    blockedConnection = connections;
    await answer.click();
    await expect.poll(() => answer.getAttribute("aria-busy"), { timeout: 5000 }).toBe("true");
    await guest.waitForFunction(() => performance.getEntriesByName("answer-feedback").length === 1);
    const feedbackMs = await guest.evaluate(() => performance.getEntriesByName("answer-feedback")[0].duration);
    expect(feedbackMs).toBeLessThanOrEqual(100);
    const receipt = async () =>
      installation.database
        .select()
        .from(partyCommandReceipts)
        .where(
          and(
            eq(partyCommandReceipts.partyId, journey.partyId),
            sql`${partyCommandReceipts.outcome}->>'kind' = ${PartyCommandKind.ANSWER}`,
          ),
        );
    await expect.poll(async () => (await receipt()).length, { timeout: 10000 }).toBe(1);
    const committed = await receipt();

    // Act: suppress the old socket's reply and final notice while the real release command moves the party.
    await installation.replace();

    // Assert: the frontend discovers the new owner and reconciles the original receipt without another identity.
    await expect.poll(() => connections, { timeout: 15000 }).toBeGreaterThan(blockedConnection);
    await expect.poll(() => answer.getAttribute("aria-busy"), { timeout: 15000 }).toBeNull();
    expect(await answer.getAttribute("aria-pressed")).toBe("true");
    expect(await receipt()).toEqual(committed);
    const artifacts = resolve("test-results/distributed-browser");
    await mkdir(artifacts, { recursive: true });
    await writeFile(
      resolve(artifacts, "network.json"),
      JSON.stringify({ conditions, feedbackMs, connections, realtime: traffic.report() }, null, 2),
    );
  }, 180000);

  it("restores application and engine stores with a new authority epoch and rejects old sessions and workflow effects", async () => {
    // Arrange: retain a committed answer and an unfinished native workflow across loss of every serving process.
    const directory = process.env.PLEEY_TEST_COMPOSE_DISTRIBUTED;
    assert(directory);
    const installation = new ComposeDistributedFixture(directory);
    onTestFinished(() => installation.close());
    await installation.open();
    const journey = new DeployedPartyFixture(installation.origin);
    let hostRestored = false;
    onTestFinished(() => (hostRestored ? journey.close() : journey.disconnect()));
    await journey.open();
    const native = new DeployedCoordinationFixture();
    onTestFinished(() => native.close());
    await native.open(installation.temporal.address, installation.temporal.namespace);
    const epoch = await readInstallationEpoch(installation.database);
    const player = journey.players[0];
    const command = {
      commandId: randomUUID(),
      roundExecutionId: player.room.state.common.roundExecutionId,
      selectedActionId: player.room.state.common.options[0]?.id,
    };
    const answer = await player.room.request(PartyCommandKind.ANSWER, command);
    const [originalOwner] = await installation.database
      .select()
      .from(partyOwnership)
      .where(eq(partyOwnership.partyId, journey.partyId));
    await journey.disconnect();
    await installation.coordinationPaused(true);
    const pending = await native.reconcile(epoch, installation.temporal.deploymentName);
    const queued = await native.describe(pending);
    expect(queued.status.name).toBe("RUNNING");
    expect(queued.raw.pendingActivities).toHaveLength(0);

    // Act: native dumps are restored into three empty databases before the release restore command and startup.
    await native.disconnect();
    await installation.restore();
    await native.open(installation.temporal.address, installation.temporal.namespace);

    // Assert: recovery uses a new owner/epoch, preserves the receipt and applies interruption exactly once.
    expect(await readInstallationEpoch(installation.database)).not.toBe(epoch);
    const [receipt] = await installation.database
      .select()
      .from(partyCommandReceipts)
      .where(eq(partyCommandReceipts.commandId, command.commandId));
    expect(receipt.outcome).toEqual(answer);
    await expect
      .poll(
        async () =>
          (
            await installation.database
              .select()
              .from(roundExecutions)
              .where(eq(roundExecutions.id, command.roundExecutionId))
          )[0]?.state,
        { timeout: 60000 },
      )
      .toBe(PartyRoundState.INTERRUPTED);
    expect(
      (
        await installation.database
          .select()
          .from(roundExecutions)
          .where(eq(roundExecutions.id, command.roundExecutionId))
      )[0]?.scoringExcluded,
    ).toBe(true);
    await expect(
      journey.join(player.cookie, PartyConnectionIntent.REATTACH, player.room.reconnectionToken),
    ).rejects.toThrow();
    const host = await journey.signInHost();
    hostRestored = true;
    await waitForPartyState(host, (state) => state.common.status === PartyStatus.PAUSED);
    const [newOwner] = await installation.database
      .select()
      .from(partyOwnership)
      .where(eq(partyOwnership.partyId, journey.partyId));
    expect(newOwner.workerInstanceId).not.toBe(originalOwner.workerInstanceId);
    expect(newOwner.generation).toBeGreaterThan(originalOwner.generation);
    await expect
      .poll(async () => (await native.describe(pending)).status.name, { timeout: 30000, interval: 500 })
      .toBe("FAILED");
    expect(await native.failure(pending)).toMatchObject({
      cause: {
        message: "FLEET_CONTROL_REQUEST_REJECTED",
        applicationFailureInfo: { nonRetryable: true },
      },
    });
    expect(
      (await installation.database.select().from(partyOwnership).where(eq(partyOwnership.partyId, journey.partyId)))[0]
        ?.generation,
    ).toBe(newOwner.generation);
  }, 360000);
});
