import { Client, type Room, ServerError } from '@colyseus/sdk';
import {
  PARTY_PROTOCOL_VERSION,
  PartyConnectionIntent,
  type PartyRealtimeCommand,
  type PartyRealtimeState,
} from '@pleey/domain/party';
import { inject, injectable } from 'inversify';
import type {
  PartyEntryIntent,
  PreparedPartyConnection,
} from '../../../../domains/game/party/services/party-connection-policy';
import { AuthError } from '../../../../domains/identity/errors/auth-error';
import { AuthErrorCode } from '../../../../domains/identity/errors/auth-error-code';
import { ClientUpdateRequiredError } from '../../../../domains/shared/errors/client-update-required-error';
import { GraphqlClient } from '../../../graphql/client/graphql-client';
import { PartyEntryDocument } from '../../../graphql/generated/graphql';
import { NativeAuthenticationClient } from '../../../identity/native-authentication-client';

export type NativePartyRoom = Room<unknown, PartyRealtimeState>;

@injectable()
export class ColyseusPartyClient {
  private readonly client = new Client(new URL('/realtime', window.location.origin).href);
  constructor(
    @inject(NativeAuthenticationClient) private readonly authentication: NativeAuthenticationClient,
    @inject(GraphqlClient) private readonly graphql: GraphqlClient,
  ) {}

  async prepare(intent: PartyEntryIntent, signal: AbortSignal): Promise<PreparedPartyConnection> {
    const identity =
      intent.kind === PartyConnectionIntent.JOIN
        ? await this.authentication.ensureGuest(signal)
        : await this.authentication.check();
    signal.throwIfAborted();
    if (!identity) throw new AuthError(AuthErrorCode.UNAUTHORIZED, { operation: 'reattachParty' });
    const partyId =
      intent.kind === PartyConnectionIntent.REATTACH
        ? intent.partyId
        : (await this.graphql.request(PartyEntryDocument, { input: { pin: intent.pin } })).partyEntry.partyId;
    signal.throwIfAborted();
    if (identity.session.id !== this.authentication.sessionKey)
      throw new AuthError(AuthErrorCode.SESSION_CHANGED, { operation: 'prepareParty' });
    return {
      identitySessionId: identity.session.id,
      request: {
        protocolVersion: PARTY_PROTOCOL_VERSION,
        partyId,
        intent:
          intent.kind === PartyConnectionIntent.JOIN ? PartyConnectionIntent.JOIN : PartyConnectionIntent.REATTACH,
        commandId: crypto.randomUUID(),
        ...(intent.kind === PartyConnectionIntent.JOIN
          ? { displayName: intent.displayName, avatarSeed: intent.avatarSeed, password: intent.password }
          : {}),
      },
    };
  }

  async connect(attachment: PreparedPartyConnection): Promise<NativePartyRoom> {
    if (attachment.identitySessionId !== this.authentication.sessionKey)
      return Promise.reject(new AuthError(AuthErrorCode.SESSION_CHANGED, { operation: 'connectParty' }));
    let room: NativePartyRoom;
    try {
      room = await this.client.joinOrCreate<PartyRealtimeState>('party', attachment.request);
    } catch (error) {
      if (error instanceof ServerError && error.code === 426 && error.message === 'CLIENT_UPDATE_REQUIRED')
        throw new ClientUpdateRequiredError({ operation: 'attachParty' });
      throw error;
    }
    // Early mobile drops use the SDK's retry policy too, without waiting for five seconds of uptime.
    room.reconnection.minUptime = 0;
    room.reconnection.maxEnqueuedMessages = 0;
    if (attachment.identitySessionId !== this.authentication.sessionKey) {
      await room.leave();
      throw new AuthError(AuthErrorCode.SESSION_CHANGED, { operation: 'connectParty' });
    }
    return room;
  }

  execute(room: NativePartyRoom, command: PartyRealtimeCommand): Promise<unknown> {
    const { kind, ...payload } = command;
    return room.request(kind, payload);
  }
}
