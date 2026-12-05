import { randomInt } from 'node:crypto';
import { Server } from '@colyseus/core';
import { type Room as BrowserRoom, Client } from '@colyseus/sdk';
import { Locks, LocksEvents, LocksStorage } from '@nestjs/locks';
import { parties } from '@pleey/backend-database/schema';
import { QuizPlayableContentPolicy } from '@pleey/backend-games/domain';
import { lockGameForAuthoring } from '@pleey/backend-games/infrastructure';
import { DrizzlePlayableContentReader } from '@pleey/backend-games/persistence';
import { IdentityParticipationPolicy, IdentityTransferPolicy } from '@pleey/backend-identity/domain';
import { NativePasswordService } from '@pleey/backend-identity/infrastructure';
import { DrizzleSessionAccess, IdentityParticipationTransaction } from '@pleey/backend-identity/persistence';
import type { MediaAccessIssuer } from '@pleey/backend-media/contracts';
import {
  AttachPartyConnectionUseCase,
  PartyAnswerBatch,
  RefreshPartyProjectionUseCase,
  ReplacePartyPasswordUseCase,
} from '@pleey/backend-parties/application';
import {
  HostPartyCommandPolicy,
  HostPartyLifecyclePolicy,
  PartyAdmissionPolicy,
  PartyAnswerPolicy,
  PartyCommandPolicy,
  PartyIdentityMutationPolicy,
  PartyParticipationPolicy,
  PartyProjectionPolicy,
  PartyRecoveryPolicy,
  PartyTimerPolicy,
  PartyVisibilityPolicy,
  PlayedContentPolicy,
} from '@pleey/backend-parties/domain';
import {
  DrizzlePartyAdmission,
  DrizzlePartyAnswerPersistence,
  DrizzlePartyCommandBoundary,
  DrizzlePartyHostPersistence,
  DrizzlePartyIdentityMutations,
  DrizzlePartyLockStore,
  DrizzlePartyParticipationPersistence,
  DrizzlePartyPasswordPersistence,
  DrizzlePartyProjectionReader,
  DrizzlePartyPublication,
  DrizzlePartyTimerPersistence,
  DrizzlePlayedContent,
  DrizzleRecoverParty,
  NestPartyOwnership,
  QueuedPartyCommandLaneFactory,
} from '@pleey/backend-parties/infrastructure';
import { NativePartyFixture } from '@pleey/backend-parties/testing';
import {
  DEFAULT_PARTY_SETTINGS,
  PARTY_PROTOCOL_VERSION,
  PartyConnectionIntent,
  type PartySettings,
  PartySettingsPolicy,
} from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { RealtimeSessionAuthentication } from '../../../authentication/realtime-session-authentication.js';
import { SessionWebSocketTransport } from '../../../authentication/session-web-socket-transport.js';
import { createPartyRoomClass } from '../../../composition/create-party-room-class.js';
import { NativePartyActivation } from '../../../infrastructure/native-party-activation.js';
import { NativePartyPublication } from '../../../publication/native-party-publication.js';
import type { PartyRoomDependencies } from '../../../rooms/party-room-dependencies.js';
import type { PartyRoomState } from '../../../state/party-room-state.js';
import { PartyStateProjector } from '../../../state/party-state-projector.js';

export class AuthoritativePartyFixture {
  readonly database = new NativePartyFixture();
  private readonly events = new LocksEvents();
  private readonly storage = new LocksStorage();
  private readonly locks = new Locks(this.storage, this.events, { ttl: 10_000 });
  private readonly browsers: BrowserRoom[] = [];
  private server?: Server;
  dependencies!: PartyRoomDependencies;
  party!: Awaited<ReturnType<NativePartyFixture['party']>>;
  quiz!: Awaited<ReturnType<NativePartyFixture['quiz']>>;
  host!: BrowserRoom<unknown, PartyRoomState>;
  address!: string;
  failures = 0;
  unavailableMedia = 0;

  constructor(
    private readonly media: MediaAccessIssuer | null = null,
    private readonly passwordResetRequired = false,
    private readonly partySettings: Partial<PartySettings> = {},
  ) {}

  async open(url?: string, maxConnections = 4) {
    await this.database.open(url, maxConnections);
    this.party = await this.database.party(await this.database.user('registered'), false);
    this.quiz = await this.database.quiz(this.party.party.gameId, this.party.party.id);
    await this.database.database
      .update(parties)
      .set({ settings: { ...DEFAULT_PARTY_SETTINGS, questionReadingTimeSeconds: 1, ...this.partySettings } })
      .where(eq(parties.id, this.party.party.id));
    if (this.passwordResetRequired)
      await this.database.database
        .update(parties)
        .set({ isPrivate: true, passwordResetRequired: true, passwordHash: null })
        .where(eq(parties.id, this.party.party.id));
    const database = this.database.database;
    const workerId = uuidv7();
    this.storage.registerSource(new DrizzlePartyLockStore(database, workerId));
    const settings = new PartySettingsPolicy();
    const lifecycle = new HostPartyLifecyclePolicy();
    const reader = new DrizzlePartyProjectionReader(
      database,
      settings,
      new DrizzlePlayableContentReader(new QuizPlayableContentPolicy()),
    );
    const timerPolicy = new PartyTimerPolicy();
    const timers = new DrizzlePartyTimerPersistence(database, timerPolicy);
    const sessions = new RealtimeSessionAuthentication(
      this.database.authentication.api,
      database,
      'test-fingerprint-secret-at-least-32-bytes',
    );
    const transport = new SessionWebSocketTransport(sessions, ['http://localhost:3000']);
    this.dependencies = {
      activation: new NativePartyActivation(),
      media: this.media,
      sessions,
      transport,
      origins: ['http://localhost:3000'],
      patchIntervalMs: 50,
      reconnectionSeconds: 1,
      maxConnectionsPerParty: 512,
      maxMessagesPerSecond: 20,
      ownership: new NestPartyOwnership(this.locks, workerId, 10_000),
      lanes: new QueuedPartyCommandLaneFactory(1024),
      attachment: new AttachPartyConnectionUseCase(
        new DrizzlePartyAdmission(database, new PartyAdmissionPolicy(), settings, new DrizzleSessionAccess()),
        new NativePasswordService(),
      ),
      passwords: new ReplacePartyPasswordUseCase(
        new NativePasswordService(),
        new DrizzlePartyPasswordPersistence(
          new DrizzlePartyCommandBoundary(database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
          new PartyCommandPolicy(),
        ),
      ),
      answers: new DrizzlePartyAnswerPersistence(
        database,
        new PartyAnswerBatch(new PartyAnswerPolicy(), new PartyCommandPolicy()),
        new DrizzleSessionAccess(),
      ),
      host: new DrizzlePartyHostPersistence(
        new DrizzlePartyCommandBoundary(database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
        new HostPartyCommandPolicy(lifecycle),
        new DrizzlePlayedContent(
          lockGameForAuthoring,
          new PlayedContentPolicy(randomInt),
          new DrizzlePlayableContentReader(new QuizPlayableContentPolicy()),
        ),
        settings,
      ),
      participation: new DrizzlePartyParticipationPersistence(
        new DrizzlePartyCommandBoundary(database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
        new PartyParticipationPolicy(),
      ),
      timers,
      identities: new DrizzlePartyIdentityMutations(
        database,
        new PartyIdentityMutationPolicy(),
        new IdentityParticipationTransaction(new IdentityParticipationPolicy(new IdentityTransferPolicy())),
      ),
      recovery: new DrizzleRecoverParty(database, new PartyRecoveryPolicy()),
      reader,
      refresh: new RefreshPartyProjectionUseCase(reader, timers, timerPolicy),
      publication: new NativePartyPublication(
        new DrizzlePartyPublication(database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
      ),
      projector: new PartyStateProjector(new PartyProjectionPolicy(lifecycle, new PartyVisibilityPolicy())),
      reportFailure: () => {
        this.failures++;
      },
      reportMediaUnavailable: () => {
        this.unavailableMedia++;
      },
    };
    this.server = new Server({ transport, gracefullyShutdown: false, greet: false, auth: false });
    this.server.define('party', createPartyRoomClass(this.dependencies)).filterBy(['partyId']);
    await this.server.listen(0, '127.0.0.1');
    const address = transport.server?.address();
    if (!address || typeof address === 'string') throw new Error('Expected isolated TCP address');
    this.address = `http://127.0.0.1:${address.port}`;
    this.host = await this.client(this.party.host.headers).joinOrCreate<PartyRoomState>('party', {
      protocolVersion: PARTY_PROTOCOL_VERSION,
      partyId: this.party.party.id,
      intent: PartyConnectionIntent.REATTACH,
      commandId: uuidv7(),
    });
    this.track(this.host);
    await waitForPartyState(this.host, (state) => Boolean(state.common?.partyId));
    return this;
  }

  client(headers: Headers) {
    return new Client(this.address, {
      headers: { cookie: headers.get('cookie') ?? '', origin: 'http://localhost:3000' },
    });
  }

  async join(headers: Headers, intent: PartyConnectionIntent = PartyConnectionIntent.JOIN, password?: string) {
    const room = await this.client(headers).joinOrCreate<PartyRoomState>('party', {
      protocolVersion: PARTY_PROTOCOL_VERSION,
      partyId: this.party.party.id,
      intent,
      commandId: uuidv7(),
      displayName: 'Player',
      password,
    });
    this.track(room);
    await waitForPartyState(room, (state) => Boolean(state.common?.partyId));
    return room;
  }

  private track(room: BrowserRoom) {
    room.reconnection.enabled = false;
    room.reconnection.maxEnqueuedMessages = 0;
    this.browsers.push(room);
  }

  async close() {
    for (const browser of this.browsers) if (browser.connection?.isOpen) await browser.leave();
    try {
      await this.server?.gracefullyShutdown(false);
    } finally {
      await this.locks.beforeApplicationShutdown();
      this.events.onApplicationShutdown();
      await this.database.close();
    }
  }
}

export function waitForPartyState(
  room: BrowserRoom<unknown, PartyRoomState>,
  predicate: (state: PartyRoomState) => boolean,
): Promise<PartyRoomState> {
  if (room.state && predicate(room.state)) return Promise.resolve(room.state);
  const unavailable = new Error('Expected authoritative party state');
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      room.onStateChange.remove(onState);
      reject(unavailable);
    }, 4000);
    function onState(state: PartyRoomState) {
      if (!predicate(state)) return;
      clearTimeout(timeout);
      room.onStateChange.remove(onState);
      resolve(state);
    }
    room.onStateChange(onState);
  });
}
