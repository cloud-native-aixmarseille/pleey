import { randomUUID } from 'node:crypto';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { PartyCommandKind, PartyConnectionIntent, PartyRoundState } from '@pleey/domain/party';
import { PartyLoadParticipant } from './party-load-participant.mjs';

const rooms = [];
const parties = new Map();
let measurement;
function waitForOpen(room, previousRound) {
  const ready = () =>
    room.state?.common?.roundState === PartyRoundState.OPEN && room.state.common.roundExecutionId !== previousRound;
  if (ready()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      room.onStateChange.remove(changed);
      reject(new Error('Expected open round'));
    }, 10_000);
    const changed = () => {
      if (ready()) {
        clearTimeout(timer);
        room.onStateChange.remove(changed);
        resolve();
      }
    };
    room.onStateChange(changed);
  });
}

async function burst(participants, input, sendAt) {
  if (!participants?.length) throw new Error('Missing load participants');
  await Promise.all(participants.map((participant) => waitForOpen(participant.room, input.previousRound)));
  const roundExecutionId = participants[0].room.state.common.roundExecutionId;
  if (sendAt) await delay(Math.max(0, sendAt - Date.now()));
  const outcomes = await Promise.all(
    participants.map(async ({ room }) => {
      const commandId = randomUUID();
      const submittedAt = Date.now();
      const started = performance.now();
      let confirmed = false;
      try {
        const receipt = await room.request(PartyCommandKind.ANSWER, {
          commandId,
          roundExecutionId,
          selectedActionId: input.selectedActionId,
        });
        confirmed =
          receipt.commandId === commandId &&
          receipt.kind === PartyCommandKind.ANSWER &&
          receipt.roundExecutionId === roundExecutionId;
      } catch {
        // Keep unsuccessful attempts in the report, including their elapsed time.
      }
      return { duration: performance.now() - started, submittedAt, confirmed };
    }),
  );
  return { partyId: input.partyId, roundExecutionId, outcomes };
}

process.on('message', async (message) => {
  try {
    if (message.type === 'start-measurement') {
      if (measurement) throw new Error('Client measurement is already running');
      const lag = monitorEventLoopDelay({ resolution: 10 });
      lag.enable();
      measurement = {
        lag,
        started: performance.now(),
        cpu: process.cpuUsage(),
        loop: performance.eventLoopUtilization(),
      };
      process.send({ type: 'measurement-started' });
    } else if (message.type === 'stop-measurement') {
      if (!measurement) throw new Error('Client measurement is not running');
      const cpu = process.cpuUsage(measurement.cpu);
      measurement.lag.disable();
      process.send({
        type: 'measurement-complete',
        elapsedMs: performance.now() - measurement.started,
        cpuMs: (cpu.user + cpu.system) / 1000,
        eventLoop: {
          ...performance.eventLoopUtilization(measurement.loop),
          p99DelayMs: measurement.lag.percentile(99) / 1e6,
        },
      });
      measurement = undefined;
    } else if (message.type === 'connect') {
      const participants = [];
      parties.set(message.partyId, participants);
      for (let index = 0; index < message.cookies.length; index += 10) {
        await Promise.all(
          message.cookies.slice(index, index + 10).map(async (cookie) => {
            const participant = new PartyLoadParticipant(
              message.address,
              { cookie, origin: message.origin ?? 'http://localhost:3000' },
              {
                protocolVersion: message.protocolVersion,
                partyId: message.partyId,
                intent: PartyConnectionIntent.JOIN,
                commandId: randomUUID(),
                displayName: 'Player',
              },
            );
            await participant.join();
            participants.push(participant);
            rooms.push(participant);
          }),
        );
      }
      process.send({ type: 'connected' });
    } else if (message.type === 'burst') {
      const report = await burst(rooms, message);
      if (report.outcomes.some((outcome) => !outcome.confirmed)) throw new Error('Missing durable receipt');
      process.send({
        type: 'burst-complete',
        durations: report.outcomes.map((outcome) => outcome.duration),
        roundExecutionId: report.roundExecutionId,
      });
    } else if (message.type === 'burst-parties') {
      const reports = await Promise.all(
        message.parties.map((input) => burst(parties.get(input.partyId), input, message.sendAt)),
      );
      process.send({ type: 'parties-complete', reports });
    } else if (message.type === 'arm-recovery') {
      for (const id of message.partyIds) for (const participant of parties.get(id)) participant.arm(message.kind);
      process.send({ type: 'recovery-armed' });
    } else if (message.type === 'network-interruption') {
      for (const id of message.partyIds) for (const participant of parties.get(id)) participant.interrupt();
      process.send({ type: 'network-interrupted' });
    } else if (message.type === 'collect-recovery') {
      const outcomes = await Promise.all(
        message.partyIds.flatMap((id) => parties.get(id).map((participant) => participant.result())),
      );
      process.send({ type: 'recovery-complete', outcomes });
    } else if (message.type === 'close') {
      await Promise.all(rooms.map((participant) => participant.close()));
      process.send({ type: 'closed' });
      process.disconnect();
    }
  } catch (error) {
    process.send({ type: 'failed', message: error instanceof Error ? error.message : 'Load client failed' });
  }
});
