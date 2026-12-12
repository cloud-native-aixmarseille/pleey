import { matchMaker, ServerError } from '@colyseus/core';
import { PartyTransferExecution } from '@pleey/backend-parties/application';
import type { PartyTransfer } from '@pleey/backend-parties/lifecycle';
import type { PartyRoom } from '../rooms/party-room.js';
import { DistributedRealtime } from './distributed-realtime.js';

export class NativePartyTransferExecution extends PartyTransferExecution {
  constructor(private readonly distributed: DistributedRealtime) {
    super();
  }
  async prepare(transfer: PartyTransfer) {
    const source = transfer.sourceWorkerInstanceId
      ? await this.distributed.workers.read(transfer.installationId, transfer.sourceWorkerInstanceId)
      : null;
    const [room] = source
      ? await matchMaker.query({ name: 'party', partyId: transfer.partyId, processId: source.processId })
      : [];
    await matchMaker.createRoom('party', {
      partyId: transfer.partyId,
      preparationOperationId: transfer.id,
      sourceRoomId: room?.roomId ?? null,
      reservedConnections: Math.max(
        room?.clients ?? 0,
        room?.metadata?.reservedConnections ?? transfer.controllers.length,
      ),
    });
  }
  async cutover(transfer: PartyTransfer) {
    await this.call(transfer.sourceRoomId, 'cutoverParty', transfer.id);
  }
  async activate(transfer: PartyTransfer) {
    await this.call(transfer.destinationRoomId, 'activateParty', transfer.id);
  }
  async disconnectSource(transfer: PartyTransfer) {
    if (!transfer.sourceRoomId) throw new ServerError(503, 'PARTY_COMMAND_NOT_AVAILABLE');
    await matchMaker.remoteRoomCall<PartyRoom>(
      transfer.sourceRoomId,
      'disposeTransferredParty',
      [transfer.id, transfer.sourceGeneration],
      500,
    );
  }
  async resume(transfer: PartyTransfer) {
    await this.call(transfer.destinationRoomId, 'resumeTransferredParty', transfer.id);
  }
  async discardPreparation(transfer: PartyTransfer) {
    if (transfer.destinationRoomId && (await matchMaker.getRoomById(transfer.destinationRoomId)))
      await this.call(transfer.destinationRoomId, 'discardPreparation', transfer.id);
  }
  private async call(roomId: string | null, method: keyof PartyRoom, operationId: string) {
    if (!roomId) throw new ServerError(503, 'PARTY_COMMAND_NOT_AVAILABLE');
    await matchMaker.remoteRoomCall<PartyRoom>(roomId, method, [operationId], 5000);
  }
}
