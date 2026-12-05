import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Client } from '@colyseus/sdk';

const rooms = [];
function waitForOpen(room, previousRound) {
  const ready = () => room.state?.common?.roundState === 'OPEN' && room.state.common.roundExecutionId !== previousRound;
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

process.on('message', async (message) => {
  try {
    if (message.type === 'connect') {
      for (let index = 0; index < message.cookies.length; index += 10) {
        rooms.push(
          ...(await Promise.all(
            message.cookies.slice(index, index + 10).map(async (cookie) => {
              const room = await new Client(message.address, {
                headers: { cookie, origin: 'http://localhost:3000' },
              }).joinOrCreate('party', {
                protocolVersion: message.protocolVersion,
                partyId: message.partyId,
                intent: 'join',
                commandId: randomUUID(),
                displayName: 'Player',
              });
              room.reconnection.enabled = false;
              room.reconnection.maxEnqueuedMessages = 0;
              return room;
            }),
          )),
        );
      }
      process.send({ type: 'connected' });
    } else if (message.type === 'burst') {
      await Promise.all(rooms.map((room) => waitForOpen(room, message.previousRound)));
      const roundExecutionId = rooms[0].state.common.roundExecutionId;
      const durations = await Promise.all(
        rooms.map(async (room) => {
          const commandId = randomUUID();
          const started = performance.now();
          const receipt = await room.request('answer', {
            commandId,
            roundExecutionId,
            selectedActionId: message.selectedActionId,
          });
          const elapsed = performance.now() - started;
          if (
            receipt.commandId !== commandId ||
            receipt.kind !== 'answer' ||
            receipt.roundExecutionId !== roundExecutionId
          )
            throw new Error('Invalid durable receipt');
          return elapsed;
        }),
      );
      process.send({ type: 'burst-complete', durations, roundExecutionId });
    } else if (message.type === 'close') {
      await Promise.all(rooms.map((room) => (room.connection.isOpen ? room.leave() : undefined)));
      process.send({ type: 'closed' });
      process.disconnect();
    }
  } catch (error) {
    process.send({ type: 'failed', message: error instanceof Error ? error.message : 'Load client failed' });
  }
});
