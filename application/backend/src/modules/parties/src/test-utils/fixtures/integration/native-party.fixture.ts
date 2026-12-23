import assert from 'node:assert/strict';
import type { Database } from '@pleey/backend-database/runtime';
import {
  authSessions,
  games,
  organizations,
  parties,
  partyOwnership,
  partyParticipants,
  projects,
  questionAnswers,
  questions,
  quizzes,
  users,
} from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { NativeAuthenticationFixture } from '@pleey/backend-identity/testing';
import { DEFAULT_PARTY_SETTINGS, PartyRole, PartySettingsPolicy } from '@pleey/domain/party';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type { PartyPasswordCommand } from '../../../application/host/ports/party-password-persistence.js';
import { PartyAdmissionBatch } from '../../../application/player/services/party-admission-batch.js';
import { HostPartyCommandPolicy } from '../../../domain/host/services/host-party-command-policy.js';
import { HostPartyLifecyclePolicy } from '../../../domain/host/services/host-party-lifecycle-policy.js';
import { PartyTransferPolicy } from '../../../domain/lifecycle/services/party-transfer-policy.js';
import { PartyAdmissionPolicy } from '../../../domain/player/services/party-admission-policy.js';
import { DrizzlePartyAdmission } from '../../../infrastructure/commands/drizzle-party-admission.js';
import { LifecycleRecordMapper } from '../../../infrastructure/lifecycle/lifecycle-record.mapper.js';
import { DrizzlePartyLockStore } from '../../../infrastructure/ownership/drizzle-party-lock-store.js';

export class NativePartyFixture {
  readonly fixture: NativeAuthenticationFixture;
  authentication!: Awaited<ReturnType<NativeAuthenticationFixture['open']>>;
  database!: Database;
  constructor(publicOrigin = 'http://localhost:3000') {
    this.fixture = new NativeAuthenticationFixture(publicOrigin);
  }
  async open(url?: string, maxConnections = 2) {
    this.authentication = await this.fixture.open(url, maxConnections);
    this.database = this.fixture.database;
    return this;
  }
  async hasConnectionBlockedBy(connectionPid: number): Promise<boolean> {
    const {
      rows: [observed],
    } = await this.database.execute<{ waiting: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
        AND ${connectionPid} = ANY(pg_blocking_pids(pid))) AS waiting`);
    return observed.waiting;
  }
  async hasExpiredPartyLease(partyId: string): Promise<boolean> {
    const {
      rows: [observed],
    } = await this.database.execute<{ expired: boolean }>(sql`
      SELECT expires_at <= clock_timestamp() AS expired FROM ${partyOwnership} WHERE party_id = ${partyId}`);
    return observed.expired;
  }
  admission() {
    const policy = new PartyAdmissionPolicy();
    return new DrizzlePartyAdmission(
      this.database,
      policy,
      new PartyAdmissionBatch(
        policy,
        new PartySettingsPolicy(),
        new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy())),
      ),
      new DrizzleSessionAccess(),
      new LifecycleRecordMapper(),
    );
  }
  async user(anonymous: boolean | 'registered' = false) {
    if (anonymous) {
      const response =
        anonymous === 'registered'
          ? await this.authentication.api.signUpEmail({
              body: {
                name: `Host ${uuidv7()}`,
                email: `${uuidv7()}@example.test`,
                password: 'synthetic-host-password',
              },
              asResponse: true,
            })
          : await this.authentication.api.signInAnonymous({ asResponse: true });
      const headers = this.fixture.headers(response);
      const current = await this.authentication.api.getSession({ headers });
      if (!current) throw new Error('Expected native guest session');
      const [user] = await this.database.select().from(users).where(eq(users.id, current.user.id));
      const [session] = await this.database.select().from(authSessions).where(eq(authSessions.id, current.session.id));
      return { user, session, headers };
    }
    const id = uuidv7();
    const [user] = await this.database
      .insert(users)
      .values({ id, username: id, email: `${id}@example.test`, isAnonymous: anonymous })
      .returning();
    const [session] = await this.database
      .insert(authSessions)
      .values({ userId: id, token: uuidv7(), expiresAt: new Date(Date.now() + 3600_000) })
      .returning();
    return { user, session, headers: new Headers() };
  }
  async game(identity?: Awaited<ReturnType<NativePartyFixture['user']>>) {
    const host = identity ?? (await this.user());
    const [organization] = await this.database
      .insert(organizations)
      .values({ name: 'Command qualification' })
      .returning();
    const [project] = await this.database
      .insert(projects)
      .values({ organizationId: organization.id, name: 'Command qualification' })
      .returning();
    const [game] = await this.database
      .insert(games)
      .values({ projectId: project.id, type: 'quiz', title: 'Command qualification' })
      .returning();
    return { game, project, organization, host };
  }
  async party(identity?: Awaited<ReturnType<NativePartyFixture['user']>>, controlled = true) {
    const { game, host } = await this.game(identity);
    const [party] = await this.database
      .insert(parties)
      .values({
        gameId: game.id,
        hostId: host.user.id,
        pin: uuidv7(),
        settings: DEFAULT_PARTY_SETTINGS,
        themeDocument: {},
        hostControllerId: controlled ? uuidv7() : null,
        hostControllerGeneration: controlled ? 1 : 0,
      })
      .returning();
    return { party, host };
  }
  async participant(partyId: string, anonymous = true) {
    const identity = await this.user(anonymous);
    const [participant] = await this.database
      .insert(partyParticipants)
      .values({
        partyId,
        userId: identity.user.id,
        displayName: identity.user.username,
        controllerId: uuidv7(),
        controllerGeneration: 1,
      })
      .returning();
    assert(participant.controllerId);
    return { ...identity, participant: { ...participant, controllerId: participant.controllerId } };
  }
  async passwordCommand(): Promise<PartyPasswordCommand> {
    const { party, host } = await this.party();
    assert(party.hostControllerId);
    await this.database.update(parties).set({ isPrivate: true }).where(eq(parties.id, party.id));
    const workerInstanceId = uuidv7();
    const leaseToken = uuidv7();
    const acquired = await new DrizzlePartyLockStore(this.database, workerInstanceId).acquire(
      party.id,
      leaseToken,
      60_000,
    );
    assert(acquired.acquired);
    return {
      authority: { partyId: party.id, workerInstanceId, leaseToken, generation: acquired.fencingToken },
      actor: {
        role: PartyRole.HOST,
        userId: host.user.id,
        sessionId: host.session.id,
        controllerId: party.hostControllerId,
        controllerGeneration: party.hostControllerGeneration,
      },
      commandId: uuidv7(),
    };
  }
  async quiz(gameId: string, partyId?: string) {
    const [quiz] = await this.database.insert(quizzes).values({ gameId }).returning();
    const [question] = await this.database
      .insert(questions)
      .values({
        quizId: quiz.id,
        questionText: 'Played question',
        type: 'multiple',
        position: 0,
        timeLimit: 30,
        points: 1000,
      })
      .returning();
    const answers = await this.database
      .insert(questionAnswers)
      .values([
        { questionId: question.id, position: 0, text: 'Correct option', isCorrect: true },
        { questionId: question.id, position: 1, text: 'Incorrect option', isCorrect: false },
      ])
      .returning();
    if (partyId)
      await this.database
        .update(parties)
        .set({ settings: { ...DEFAULT_PARTY_SETTINGS, questionReadingTimeSeconds: 1 } })
        .where(eq(parties.id, partyId));
    return { question, answers };
  }
  async close() {
    await this.fixture.close();
  }
}
