import { type Client, ClientState, type Room } from '@colyseus/core';
import { StateView } from '@colyseus/schema';
import type {
  PartyCommandActor,
  PartyOwnershipHandle,
  PartyPublication,
  PartyPublicationGrant,
} from '@pleey/backend-parties/application';

export type PartyRoomClient = Client<{ auth: PartyCommandActor }>;

/** Keeps the native full-state handshake empty until a current publication grant. */
export function resetPartyView(client: PartyRoomClient): void {
  client.view?.dispose();
  client.view = new StateView();
}

export class NativePartyPublication {
  constructor(private readonly publication: PartyPublication) {}

  async authorize(ownership: PartyOwnershipHandle, actor: PartyCommandActor): Promise<void> {
    if (!ownership.held) throw new Error('PARTY_AUTHORITY_LOST');
    let allowed = false;
    await this.publication.publish(ownership.authority, [actor], (authorized) => {
      allowed = authorized.has(actor);
    });
    if (!allowed || !ownership.held) throw new Error('PARTY_ACCESS_REVOKED');
  }

  async publish(
    room: Room<{ client: PartyRoomClient }>,
    ownership: PartyOwnershipHandle,
    grantView: (client: PartyRoomClient, grant: PartyPublicationGrant) => void,
  ): Promise<void> {
    const clients = room.clients.flatMap((client) =>
      client.state === ClientState.JOINED && client.auth ? [{ client, actor: client.auth }] : [],
    );
    if (clients.length === 0) return;
    if (!ownership.held) throw new Error('PARTY_AUTHORITY_LOST');
    await this.publication.publish(
      ownership.authority,
      clients.map(({ actor }) => actor),
      (authorized) => {
        if (!ownership.held) throw new Error('PARTY_AUTHORITY_LOST');
        for (const { client, actor } of clients) {
          if (client.state !== ClientState.JOINED || !room.clients.includes(client)) continue;
          const grant = client.auth === actor ? authorized.get(actor) : undefined;
          if (grant) grantView(client, grant);
          else {
            resetPartyView(client);
            void client.leave(4001, 'PARTY_ACCESS_REVOKED');
          }
        }
        // Colyseus encodes/enqueues synchronously; socket delivery is never awaited here.
        room.broadcastPatch();
      },
    );
  }
}
