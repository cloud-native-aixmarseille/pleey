import assert from 'node:assert/strict';
import type { Database } from '@pleey/backend-database/runtime';
import {
  authSessions,
  games,
  organizations,
  parties,
  partyParticipants,
  projects,
  questionAnswers,
  questions,
  quizzes,
  users,
} from '@pleey/backend-database/schema';
import { NativeAuthenticationFixture } from '@pleey/backend-identity/testing';
import { DEFAULT_PARTY_SETTINGS, PartyRole } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type { PartyPasswordCommand } from '../../../application/host/ports/party-password-persistence.js';
import { DrizzlePartyLockStore } from '../../../infrastructure/ownership/drizzle-party-lock-store.js';

export class NativePartyFixture {
  readonly fixture = new NativeAuthenticationFixture();
  authentication!: Awaited<ReturnType<NativeAuthenticationFixture['open']>>;
  database!: Database;
  async open(url?: string, maxConnections = 2) {
    this.authentication = await this.fixture.open(url, maxConnections);
    this.database = this.fixture.database;
    return this;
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
