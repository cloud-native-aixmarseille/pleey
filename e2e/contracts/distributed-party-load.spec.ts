import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { availableParallelism, cpus, totalmem } from "node:os";
import { join } from "node:path";
import { scores } from "@pleey/backend-database/schema";
import { count, inArray } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  DistributedPartyLoadFixture,
  type PartyBurstReport,
  type PartyRecoveryReport,
} from "./fixtures/distributed-party-load.fixture.js";

const databaseUrl = process.env.PLEEY_TEST_DATABASE_URL;
const valkeyUrl = process.env.PLEEY_TEST_VALKEY_URL;
const temporalAddress = process.env.PLEEY_TEST_TEMPORAL_ADDRESS;
const publicOrigin = process.env.PLEEY_TEST_PROXY_ORIGIN;
const routesDirectory = process.env.PLEEY_TEST_ROUTES_DIRECTORY;

describe.runIf(
  process.env.PLEEY_RUN_LOAD_TESTS === "true" &&
    Boolean(databaseUrl && valkeyUrl && temporalAddress && publicOrigin && routesDirectory),
)("Distributed capacity", () => {
  it.each([50, 200])(
    "durably confirms 50 concurrent parties, with %i players in the largest party, during background processing",
    async (largestParty) => {
      // Real process/proxy/SQL/queue boundaries expose shared contention and native placement at the release targets.
      assert(databaseUrl && valkeyUrl && temporalAddress && publicOrigin && routesDirectory);
      const fixture = new DistributedPartyLoadFixture(publicOrigin);
      onTestFinished(() => fixture.close());
      await fixture.open(databaseUrl, { valkeyUrl, temporalAddress, routesDirectory }, largestParty);
      const placements = await Promise.all(fixture.orchestration.processes.map((process) => process.inspect()));
      expect(placements.filter((worker) => worker.statistics.parties > 0).length).toBeGreaterThan(1);
      expect(placements.reduce((sum, worker) => sum + worker.statistics.connections, 0)).toBe(
        49 * 50 + largestParty + 100,
      );
      const reports: PartyBurstReport[] = [];
      const profiles = process.env.PLEEY_LOAD_PROFILE_DIRECTORY;
      const traceQueries = process.env.PLEEY_LOAD_TRACE_QUERIES === "true";
      if (profiles) await mkdir(profiles, { recursive: true });
      await Promise.all(
        fixture.orchestration.processes.map((worker, index) =>
          worker.startMeasurement(
            profiles ? join(profiles, `${largestParty}-${index}.cpuprofile`) : undefined,
            traceQueries,
          ),
        ),
      );
      await Promise.all(
        fixture.generators.map((generator) => generator.request({ type: "start-measurement" }, "measurement-started")),
      );
      const started = performance.now();
      const scaleProcessing = process.env.PLEEY_TEST_PROCESSING_SCALE === "true";
      await fixture.startBackground(scaleProcessing ? 150 : 0);
      const pressure = [];
      for (let sample = 0; sample < 3; sample++) {
        const measure = async () => {
          const before = await fixture.processing.backlog();
          const burst = await fixture.burst(sample);
          const after = await fixture.processing.backlog();
          return { before, burst, after, capacity: await fixture.processing.capacity() };
        };
        const { result, ...timing } = scaleProcessing
          ? await fixture.processing.withProcessingPressure(measure)
          : { result: await measure(), readDelayMs: 0, delayedReads: 0, pressureMs: 0 };
        const { before, after, capacity, burst } = result;
        const settled = await fixture.processing.backlog();
        pressure.push({ before, after, capacity, settled, ...timing });
        if (scaleProcessing) expect(timing.delayedReads).toBeGreaterThan(0);
        for (const queue of [...before, ...after]) {
          expect(queue.queued).toBe(true);
          expect(queue.consumers).toBe(scaleProcessing ? 2 : 1);
        }
        for (const queue of settled) expect(queue.consumers).toBe(1);
        reports.push(...burst);
        const submissions = burst.flatMap((party) => party.outcomes.map((outcome) => outcome.submittedAt));
        expect(Math.max(...submissions) - Math.min(...submissions)).toBeLessThanOrEqual(1000);
        const retained = await fixture.orchestration.database.database
          .select({ roundId: scores.roundExecutionId, value: count() })
          .from(scores)
          .where(
            inArray(
              scores.roundExecutionId,
              burst.map((party) => party.roundExecutionId),
            ),
          )
          .groupBy(scores.roundExecutionId);
        for (const report of burst)
          expect(retained.find((round) => round.roundId === report.roundExecutionId)?.value).toBe(
            fixture.parties.find((party) => party.id === report.partyId)?.playerCount,
          );
      }
      const servers = await Promise.all(fixture.orchestration.processes.map((worker) => worker.stopMeasurement()));
      const clients = await Promise.all(
        fixture.generators.map((generator) => generator.request({ type: "stop-measurement" }, "measurement-complete")),
      );
      const processing = { ...(await fixture.processing.completed()), elapsedMs: performance.now() - started };
      const summarize = (selected: readonly PartyBurstReport[]) => {
        const outcomes = selected.flatMap((party) => party.outcomes);
        const durations = outcomes.map((outcome) => outcome.duration).sort((a, b) => a - b);
        const percentile = (fraction: number) => durations[Math.ceil(durations.length * fraction) - 1];
        return {
          attempts: outcomes.length,
          failures: outcomes.filter((outcome) => !outcome.confirmed).length,
          p50: percentile(0.5),
          p95: percentile(0.95),
          p99: percentile(0.99),
          maximum: durations.at(-1),
        };
      };
      const all = summarize(reports);
      const largestReports = reports.filter((report) => report.partyId === fixture.parties[0].id);
      const largest = summarize(largestReports);
      const largestPartyBursts = largestReports.map((report) => ({
        roundExecutionId: report.roundExecutionId,
        firstSubmittedAt: Math.min(...report.outcomes.map((outcome) => outcome.submittedAt)),
        lastSubmittedAt: Math.max(...report.outcomes.map((outcome) => outcome.submittedAt)),
        milliseconds: summarize([report]),
      }));
      process.stdout.write(
        `${JSON.stringify({ scenario: "50-party-distributed-answer-bursts", players: 49 * 50 + largestParty, hostAndObserverConnections: 100, bursts: 3, environment: { node: process.version, cpu: cpus()[0]?.model, parallelism: availableParallelism(), memoryBytes: totalmem(), network: "local TCP/TLS through native Traefik", temporalDatabase: process.env.PLEEY_TEST_DEDICATED_TEMPORAL_DB === "true" ? "dedicated" : "shared", realtimeProcesses: fixture.orchestration.processes.length, clientProcesses: fixture.generators.length, leaseMs: fixture.leaseDurationMs, placement: placements.map((worker) => ({ parties: worker.statistics.parties, connections: worker.statistics.connections })), background: { pressure, processing, guestCleanup: fixture.background.completed } }, milliseconds: { all, largest }, largestPartyBursts, servers, clients })}\n`,
      );
      expect(processing.imports).toBeGreaterThan(0);
      expect(processing.media).toBeGreaterThan(0);
      expect(processing.failed).toBe(0);
      expect(fixture.processing.failures).toEqual([]);
      expect(fixture.background.completed).toBeGreaterThan(0);
      expect(fixture.background.failures).toEqual([]);
      for (const result of [all, largest]) {
        expect(result.failures).toBe(0);
        expect.soft(result.p95).toBeLessThanOrEqual(250);
        expect.soft(result.p99).toBeLessThanOrEqual(500);
      }
      // Reuse the populated native fleet for distinct transport/ownership timing gates.
      await fixture.openRounds(3);
      const network = await fixture.networkRecovery();
      const planned = await fixture.handover(profiles);
      const crash = await fixture.crashRecovery(traceQueries);
      const remainingPressure = await fixture.processing.backlog();
      const finalProcessing = await fixture.processing.completed();
      const capacity = await fixture.processing.capacity();
      const recoverySummary = (outcomes: readonly Pick<PartyRecoveryReport, "duration" | "failure">[]) => {
        const durations = outcomes.map((outcome) => outcome.duration).sort((a, b) => a - b);
        return {
          attempts: outcomes.length,
          failures: outcomes.filter((outcome) => outcome.failure).length,
          p95: durations[Math.ceil(durations.length * 0.95) - 1],
          p99: durations[Math.ceil(durations.length * 0.99) - 1],
          maximum: durations.at(-1),
        };
      };
      const recovery = {
        network: recoverySummary(network),
        plannedControllers: recoverySummary(planned.controllers),
        plannedLargest: recoverySummary(planned.controllers.filter((row) => row.partyId === fixture.parties[0].id)),
        plannedPause: recoverySummary(planned.movement.map((row) => ({ duration: row.pauseMs, failure: null }))),
        crashControllers: recoverySummary(crash.controllers),
        crashLargest: recoverySummary(crash.controllers.filter((row) => row.partyId === fixture.parties[0].id)),
        crashHosts: recoverySummary(crash.hosts.map((row) => ({ ...row, failure: null }))),
      };
      process.stdout.write(
        `${JSON.stringify({
          scenario: "50-party-distributed-recovery",
          players: 49 * 50 + largestParty,
          milliseconds: recovery,
          plannedServers: planned.measured,
          plannedClients: planned.clients,
          movement: planned.movement,
          coordination: { planned: planned.coordination, crash: crash.coordination },
          ...(traceQueries ? { crashServers: crash.measurements, crashHosts: crash.hosts } : {}),
          largestControllers: planned.controllers.filter((row) => row.partyId === fixture.parties[0].id),
          remainingPressure,
          capacity,
          processing: { ...finalProcessing, elapsedMs: performance.now() - started },
          failures: [...network, ...planned.controllers, ...crash.controllers].filter((row) => row.failure),
        })}\n`,
      );
      expect.soft(finalProcessing.failed).toBe(0);
      expect.soft(fixture.processing.failures).toEqual([]);
      expect.soft(fixture.background.failures).toEqual([]);
      for (const queue of remainingPressure) expect.soft(queue.queued).toBe(true);
      for (const snapshot of capacity.snapshots) expect.soft(snapshot.observed).toBe(true);
      for (const result of [
        recovery.network,
        recovery.plannedControllers,
        recovery.plannedLargest,
        recovery.plannedPause,
      ]) {
        expect.soft(result.failures).toBe(0);
        expect.soft(result.p95).toBeLessThanOrEqual(3000);
      }
      for (const result of [recovery.crashControllers, recovery.crashLargest, recovery.crashHosts]) {
        expect.soft(result.failures).toBe(0);
        expect.soft(result.p95).toBeLessThanOrEqual(15000);
      }
    },
    600000,
  );
});
