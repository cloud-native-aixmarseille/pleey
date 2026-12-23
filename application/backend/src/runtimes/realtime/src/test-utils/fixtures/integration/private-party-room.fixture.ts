import assert from 'node:assert/strict';
import { Room, Server, ServerError } from '@colyseus/core';
import { schema, t } from '@colyseus/schema';
import { Client as BrowserClient, type Room as BrowserRoom } from '@colyseus/sdk';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import type { PartyCommandActor, PartyOwnershipHandle } from '@pleey/backend-parties/application';
import { PartyCommandPolicy } from '@pleey/backend-parties/domain';
import { DrizzlePartyLockStore, DrizzlePartyPublication } from '@pleey/backend-parties/infrastructure';
import { NativePartyFixture } from '@pleey/backend-parties/testing';
import { PartyRole } from '@pleey/domain/party';
import { v7 as uuidv7 } from 'uuid';
import { RealtimeSessionAuthentication } from '../../../authentication/realtime-session-authentication.js';
import { SessionWebSocketTransport } from '../../../authentication/session-web-socket-transport.js';
import {
  NativePartyPublication,
  type PartyRoomClient,
  resetPartyView,
} from '../../../publication/native-party-publication.js';

const SharedState = schema({ revision: t.number().default(0), question: t.string() }, 'QualificationShared');
const PlayerState = schema({ selection: t.string() }, 'QualificationPlayer');
const HostState = schema({ secret: t.string() }, 'QualificationHost');
const PrivateState = schema(
  {
    common: t.ref(SharedState).view(),
    players: t.map(PlayerState).view(),
    host: t.ref(HostState).view(),
  },
  'QualificationParty',
);
export type PrivateRoomState = InstanceType<typeof PrivateState>;

export class PrivatePartyRoomFixture {
  readonly database = new NativePartyFixture();
  private server?: Server;
  private readonly browsers: BrowserRoom[] = [];
  private readonly actors = new Map<string, PartyCommandActor>();
  room!: Room<{ state: PrivateRoomState; client: PartyRoomClient }>;
  transport!: SessionWebSocketTransport;
  ownership!: PartyOwnershipHandle;
  publisher!: NativePartyPublication;
  partyId!: string;
  address!: string;
  readonly dropped = new Map<string, PromiseWithResolvers<void>>();

  async open() {
    await this.database.open();
    const { party } = await this.database.party();
    this.partyId = party.id;
    const workerInstanceId = uuidv7();
    const leaseToken = uuidv7();
    const locks = new DrizzlePartyLockStore(this.database.database, workerInstanceId);
    const lock = await locks.acquire(party.id, leaseToken, 60_000);
    if (!lock.acquired) throw new Error('Expected room ownership');
    this.ownership = {
      authority: { partyId: party.id, workerInstanceId, leaseToken, generation: lock.fencingToken },
      signal: new AbortController().signal,
      held: true,
      release: async () => {
        await locks.release(party.id, leaseToken);
      },
    };
    this.publisher = new NativePartyPublication(
      new DrizzlePartyPublication(this.database.database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
    );
    this.transport = new SessionWebSocketTransport(
      new RealtimeSessionAuthentication(
        this.database.authentication.api,
        this.database.database,
        'test-fingerprint-secret-at-least-32-bytes',
      ),
      ['http://localhost:3000'],
    );
    const fixture = this;
    class QualificationRoom extends Room<{ state: PrivateRoomState; client: PartyRoomClient }> {
      onCreate() {
        this.patchRate = null;
        this.autoDispose = false;
        this.state = new PrivateState();
        this.state.common.question = 'Visible after authorization';
        this.state.host.secret = 'Host-only result';
        fixture.room = this;
      }
      onAuth(client: PartyRoomClient) {
        const identity = fixture.transport.identityFor(client);
        const actor = identity && fixture.actors.get(identity.userId);
        if (!actor) throw new ServerError(403, 'PARTY_ACCESS_DENIED');
        return { ...actor, sessionId: identity.sessionId };
      }
      onJoin(client: PartyRoomClient) {
        resetPartyView(client);
      }
      onReconnect(client: PartyRoomClient) {
        resetPartyView(client);
        const identity = fixture.transport.identityFor(client);
        if (!identity || identity.userId !== client.auth?.userId) throw new ServerError(403, 'PARTY_ACCESS_DENIED');
        client.auth = { ...client.auth, sessionId: identity.sessionId };
      }
      async onDrop(client: PartyRoomClient) {
        const reconnecting = this.allowReconnection(client, 2);
        assert(client.auth);
        fixture.dropped.get(client.auth.userId)?.resolve();
        try {
          await reconnecting;
        } catch {
          /* Dropped sockets do not execute Leave. */
        }
      }
      onLeave(client: PartyRoomClient) {
        client.view?.dispose();
      }
    }
    this.server = new Server({ transport: this.transport, gracefullyShutdown: false, greet: false, auth: false });
    this.server.define('private-qualification', QualificationRoom);
    await this.server.listen(0, '127.0.0.1');
    const address = this.transport.server?.address();
    if (!address || typeof address === 'string') throw new Error('Expected isolated TCP address');
    this.address = `http://127.0.0.1:${address.port}`;
    return this;
  }

  async player() {
    const identity = await this.database.participant(this.partyId);
    this.actors.set(identity.user.id, {
      role: PartyRole.PLAYER,
      userId: identity.user.id,
      sessionId: identity.session.id,
      participantId: identity.participant.id,
      controllerId: identity.participant.controllerId,
      controllerGeneration: identity.participant.controllerGeneration,
    });
    this.dropped.set(identity.user.id, Promise.withResolvers<void>());
    return identity;
  }

  client(headers: Headers, origin = 'http://localhost:3000') {
    return new BrowserClient(this.address, { headers: { cookie: headers.get('cookie') ?? '', origin } });
  }

  async join(headers: Headers) {
    const browser = await this.client(headers).joinOrCreate<PrivateRoomState>('private-qualification');
    browser.reconnection.enabled = false;
    this.browsers.push(browser);
    await waitForState(browser, () => true);
    return browser;
  }

  track(browser: BrowserRoom) {
    browser.reconnection.enabled = false;
    this.browsers.push(browser);
  }

  async publish() {
    await this.publisher.publish(this.room, this.ownership, (client) => {
      assert(client.view && client.auth);
      client.view.add(this.room.state.common);
      if (client.auth.role === PartyRole.HOST) client.view.add(this.room.state.host);
      else {
        const state = this.room.state.players.get(client.auth.participantId);
        if (state) client.view.add(state);
      }
    });
  }

  setSelection(participantId: string, value: string) {
    const player = this.room.state.players.get(participantId) ?? new PlayerState();
    player.selection = value;
    this.room.state.players.set(participantId, player);
  }

  async close() {
    for (const browser of this.browsers) {
      browser.reconnection.enabled = false;
      if (browser.connection?.isOpen) await browser.leave();
    }
    try {
      await this.server?.gracefullyShutdown(false);
    } finally {
      await this.database.close();
    }
  }
}

export function waitForState(
  room: BrowserRoom<unknown, PrivateRoomState>,
  predicate: (state: PrivateRoomState) => boolean,
): Promise<PrivateRoomState> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      room.onStateChange.remove(onState);
      reject(new Error('Expected native state patch'));
    }, 3000);
    function onState(state: PrivateRoomState) {
      if (!predicate(state)) return;
      clearTimeout(timeout);
      room.onStateChange.remove(onState);
      resolve(state);
    }
    room.onStateChange(onState);
  });
}

export function waitForLeave(room: BrowserRoom): Promise<number> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      room.onLeave.remove(onLeave);
      reject(new Error('Expected native room closure'));
    }, 3000);
    function onLeave(code: number) {
      clearTimeout(timeout);
      room.onLeave.remove(onLeave);
      resolve(code);
    }
    room.onLeave(onLeave);
  });
}
