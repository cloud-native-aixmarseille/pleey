import assert from "node:assert/strict";
import { availableParallelism, cpus, totalmem } from "node:os";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { scores } from "@pleey/backend-database/schema";
import {
  AuthoritativePartyFixture,
  GuestCleanupLoad,
  PartyLoadGenerator,
  waitForPartyState,
} from "@pleey/backend-realtime/testing";
import { ProcessingLoadFixture } from "@pleey/backend-worker/testing";
import { PARTY_PROTOCOL_VERSION, PartyCommandKind, PartyHostAction, PartyRuntimePhase } from "@pleey/domain/party";
import { count, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { describe, expect, it } from "vitest";

// Explicit opt-in: real TCP/SQL work is necessary for the synchronized 200-player gate.
describe.runIf(Boolean(process.env.PLEEY_TEST_DATABASE_URL) && process.env.PLEEY_RUN_LOAD_TESTS === "true")(
  "Single-worker capacity",
  () => {
    it("durably confirms simultaneous answers for 200 native clients within the approved latency bounds", async () => {
      // Arrange
      const fixture = new AuthoritativePartyFixture(null, false, {
        questionReadingTimeSeconds: 0,
        allowOptionChangeAfterVoting: false,
      });
      const lag = monitorEventLoopDelay({ resolution: 10 });
      const generator = new PartyLoadGenerator();
      const background = new GuestCleanupLoad();
      const processing = new ProcessingLoadFixture();
      // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
      try {
        await fixture.open(process.env.PLEEY_TEST_DATABASE_URL, 10);
        const cookies: string[] = [];
        // Bounded admission setup; answer submission below is a simultaneous burst.
        for (let index = 0; index < 200; index += 10) {
          cookies.push(
            ...(await Promise.all(
              Array.from({ length: 10 }, async () => {
                const cookie = (await fixture.database.user(true)).headers.get("cookie");
                assert(cookie);
                return cookie;
              }),
            )),
          );
        }
        await generator.request(
          {
            type: "connect",
            protocolVersion: PARTY_PROTOCOL_VERSION,
            address: fixture.address,
            partyId: fixture.party.party.id,
            cookies,
          },
          "connected",
        );
        await background.prepare(fixture.database.database);
        await processing.prepare(fixture.database.database);
        const durations: number[] = [];
        let persistenceDuration = 0;
        let persistedCommands = 0;
        const accept = fixture.dependencies.answers.acceptBatch.bind(fixture.dependencies.answers);
        fixture.dependencies.answers.acceptBatch = async (...input) => {
          const started = performance.now();
          // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
          try {
            return await accept(...input);
          } finally {
            persistenceDuration += performance.now() - started;
            persistedCommands += input[0].length;
          }
        };
        lag.enable();
        await background.start();
        await processing.start();
        const initial = await processing.completed();
        const initialRetirements = background.completed;
        for (let sample = 0; sample < 3; sample++) {
          // Keep the last round inside the workload. Fast games can otherwise
          // end before the first native image processor finishes starting.
          if (sample === 2) {
            await expect
              .poll(
                async () => {
                  const current = await processing.completed();
                  return {
                    imports: current.imports > initial.imports,
                    media: current.media > initial.media,
                    cleanup: background.completed > initialRetirements,
                  };
                },
                { timeout: 10_000 },
              )
              .toEqual({ imports: true, media: true, cleanup: true });
          }
          const previousRound = fixture.host.state.common.roundExecutionId;
          await fixture.host.request(PartyCommandKind.HOST, {
            commandId: uuidv7(),
            action: sample === 0 ? PartyHostAction.START : PartyHostAction.RESTART,
            roundExecutionId: previousRound || null,
          });
          const before = await processing.backlog();
          // Act
          const report = await generator.request<{ durations: number[]; roundExecutionId: string }>(
            {
              type: "burst",
              previousRound,
              selectedActionId: fixture.quiz.answers[0].id,
            },
            "burst-complete",
          );
          const after = await processing.backlog();
          for (const queue of [...before, ...after]) {
            expect(queue.queued).toBe(true);
            expect(queue.consumers).toBe(1);
          }
          durations.push(...report.durations);
          await waitForPartyState(fixture.host, (state) => state.common.phase === PartyRuntimePhase.RESULT);
          // Assert: every acknowledgement corresponds to a retained result for that round.
          const [retained] = await fixture.database.database
            .select({ value: count() })
            .from(scores)
            .where(eq(scores.roundExecutionId, report.roundExecutionId));
          expect(retained.value).toBe(200);
        }
        lag.disable();
        const completed = await processing.completed();
        const processed = {
          imports: completed.imports - initial.imports,
          media: completed.media - initial.media,
          failed: completed.failed,
        };
        expect(processed.failed).toBe(0);
        expect(processing.failures).toEqual([]);
        expect(background.failures).toEqual([]);
        durations.sort((left, right) => left - right);
        const percentile = (fraction: number) => durations[Math.ceil(durations.length * fraction) - 1];
        process.stdout.write(
          `${JSON.stringify({
            scenario: "200-player-single-worker-answer-bursts",
            samples: durations.length,
            environment: {
              node: process.version,
              cpu: cpus()[0]?.model,
              parallelism: availableParallelism(),
              memoryBytes: totalmem(),
              network: "loopback TCP; separate client-generator process; PostgreSQL in a local container",
              databasePool: 10,
              background: {
                kind: "guest retirement, durable imports and native image processing through pg-boss",
                processing: {
                  imports: { backlog: 20, itemsPerJob: 500, concurrency: 1 },
                  media: { backlog: 20, image: "3200x1800 PNG", concurrency: 1 },
                  completedDuringPlay: processed,
                },
                backlog: 400,
                concurrency: 2,
                completedDuringPlay: background.completed - initialRetirements,
              },
            },
            milliseconds: {
              p50: percentile(0.5),
              p95: percentile(0.95),
              p99: percentile(0.99),
              maximum: durations.at(-1),
              eventLoopP99: lag.percentile(99) / 1e6,
              averagePersistence: persistenceDuration / persistedCommands,
            },
          })}\n`,
        );
        expect(fixture.failures).toBe(0);
        expect(percentile(0.95)).toBeLessThanOrEqual(250);
        expect(percentile(0.99)).toBeLessThanOrEqual(500);
      } finally {
        lag.disable();
        try {
          await generator.close();
        } finally {
          try {
            await processing.close();
          } finally {
            try {
              await background.close();
            } finally {
              await fixture.close();
            }
          }
        }
      }
    }, 120_000);
  },
);
