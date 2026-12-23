import { Client, Room } from '@colyseus/sdk';
import { PARTY_PROTOCOL_VERSION, PartyConnectionIntent } from '@pleey/domain/party';
import { vi } from 'vitest';
import type { PreparedPartyConnection } from '../../domains/game/party/services/party-connection-policy';
import { ColyseusPartyClient } from '../../infrastructure/game/party/native/colyseus-party-client';
import type { GraphqlClient } from '../../infrastructure/graphql/client/graphql-client';
import type { NativeAuthenticationClient } from '../../infrastructure/identity/native-authentication-client';

/** Real SDK room signals, with only outbound matchmaking and identity state replaced. */
export class ColyseusPartyClientFixture {
  readonly previous = new Room('party');
  readonly successor = new Room('party');
  readonly attachment: PreparedPartyConnection = {
    identitySessionId: crypto.randomUUID(),
    request: {
      protocolVersion: PARTY_PROTOCOL_VERSION,
      partyId: crypto.randomUUID(),
      commandId: crypto.randomUUID(),
      intent: PartyConnectionIntent.REATTACH,
    },
  };
  readonly join = vi
    .spyOn(Client.prototype, 'joinOrCreate')
    .mockResolvedValueOnce(this.previous)
    .mockResolvedValue(this.successor);
  readonly reconnect = vi.spyOn(Client.prototype, 'reconnect').mockResolvedValue(this.successor);
  readonly client = new ColyseusPartyClient(
    { sessionKey: this.attachment.identitySessionId } as NativeAuthenticationClient,
    {} as GraphqlClient,
  );

  constructor() {
    this.previous.reconnectionToken = 'previous-room:synthetic-native-proof';
  }

  close() {
    this.join.mockRestore();
    this.reconnect.mockRestore();
    this.previous.removeAllListeners();
    this.successor.removeAllListeners();
  }
}
