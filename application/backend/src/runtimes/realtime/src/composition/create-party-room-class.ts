import { type AuthContext, ServerError } from '@colyseus/core';
import { GameErrorCode } from '@pleey/domain/errors';
import { z } from 'zod';
import type { RealtimeIdentity } from '../authentication/realtime-session-authentication.js';
import { PartyRoom } from '../rooms/party-room.js';
import type { PartyRoomDependencies } from '../rooms/party-room-dependencies.js';
import { PartyMediaProjection } from '../state/party-media-projection.js';

/** Native room construction and the shared activation adapter stay at composition. */
export function createPartyRoomClass(dependencies: PartyRoomDependencies): new () => PartyRoom {
  return class extends PartyRoom {
    constructor() {
      super(dependencies, new PartyMediaProjection(dependencies.media, dependencies.reportMediaUnavailable));
    }
    static async onAuth(_token: string, options: unknown, context: AuthContext) {
      if (!dependencies.origins.includes(context.headers.get('origin') ?? ''))
        throw new ServerError(403, 'PARTY_ACCESS_DENIED');
      const input = z.object({ partyId: z.uuid() }).safeParse(options);
      if (!input.success) throw new ServerError(400, GameErrorCode.VALIDATION_FAILED);
      if (
        typeof options === 'object' &&
        options !== null &&
        (Object.hasOwn(options, 'preparationOperationId') ||
          Object.hasOwn(options, 'sourceRoomId') ||
          Object.hasOwn(options, 'reservedConnections'))
      )
        throw new ServerError(400, GameErrorCode.VALIDATION_FAILED);
      let identity: RealtimeIdentity | null;
      try {
        identity = await dependencies.sessions.authenticate(context.headers);
        if (!identity) throw new Error('SESSION_REQUIRED');
      } catch (error) {
        if (error instanceof ServerError) throw error;
        throw new ServerError(401, 'AUTHENTICATION_REQUIRED');
      }
      await dependencies.activation.activate(input.data.partyId);
      // Colyseus reserves top-level sessionId for its own connection identity.
      // Each socket is authenticated again by SessionWebSocketTransport.
      return { userId: identity.userId };
    }
  };
}
