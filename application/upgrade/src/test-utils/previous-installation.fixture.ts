import type { Database } from '@pleey/backend-database/runtime';
import { sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';

/** A supported prior release with authored content, permissions and both kinds of result owner. */
export class PreviousInstallationFixture {
  readonly userId = uuidv7();
  readonly organizationId = uuidv7();
  readonly projectId = uuidv7();
  readonly gameId = uuidv7();
  readonly quizId = uuidv7();
  readonly questionId = uuidv7();
  readonly answerId = uuidv7();
  readonly waitingPartyId = uuidv7();
  readonly endedPartyId = uuidv7();
  readonly guestId = uuidv7();
  readonly userScoreId = uuidv7();
  readonly guestScoreId = uuidv7();

  async seed(database: Database): Promise<void> {
    const statements = [
      sql`INSERT INTO users (id, username, updated_at) VALUES (${this.userId}, 'maintainer', '2026-01-02T03:04:05.123')`,
      sql`INSERT INTO user_authentications (user_id, email, password, updated_at) VALUES (${this.userId}, 'Maintainer@example.test', '$2b$legacy-disabled', now())`,
      sql`INSERT INTO user_sessions (id, user_id, refresh_token_hash, refresh_token_expires_at) VALUES (${uuidv7()}, ${this.userId}, 'old-session', now() + interval '1 day')`,
      sql`INSERT INTO organizations (id, name, updated_at) VALUES (${this.organizationId}, 'Community', now())`,
      sql`INSERT INTO organization_members (id, organization_id, user_id, role, updated_at) VALUES (${uuidv7()}, ${this.organizationId}, ${this.userId}, 'owner', now())`,
      sql`INSERT INTO projects (id, organization_id, name, updated_at) VALUES (${this.projectId}, ${this.organizationId}, 'Quiz night', now())`,
      sql`INSERT INTO games (id, project_id, type, title, updated_at) VALUES (${this.gameId}, ${this.projectId}, 'quiz', 'Retained game', now())`,
      sql`INSERT INTO quizzes (id, game_id, updated_at) VALUES (${this.quizId}, ${this.gameId}, now())`,
      sql`INSERT INTO questions (id, quiz_id, position, question_text, type, updated_at) VALUES (${this.questionId}, ${this.quizId}, 1, 'Retained question', 'single-choice', now())`,
      sql`INSERT INTO question_answers (id, question_id, position, answer_text, is_correct, updated_at) VALUES (${this.answerId}, ${this.questionId}, 1, 'Retained answer', true, now())`,
      sql`INSERT INTO parties (id, game_id, host_id, pin, status, password_hash, settings, theme_document, context, updated_at) VALUES
        (${this.waitingPartyId}, ${this.gameId}, ${this.userId}, '123456', 'waiting', '$2b$private-disabled', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, now()),
        (${this.endedPartyId}, ${this.gameId}, ${this.userId}, '654321', 'ended', NULL, '{}'::jsonb, '{}'::jsonb, '{"recorded":"history"}'::jsonb, now())`,
      sql`INSERT INTO guests (id, username, avatar_seed, updated_at) VALUES (${this.guestId}, 'Guest player', 'original-avatar', now())`,
      sql`INSERT INTO scores (id, party_id, user_id, guest_id, points, context, updated_at) VALUES
        (${this.userScoreId}, ${this.endedPartyId}, ${this.userId}, NULL, 1500, '{"oldAnswers":[1],"stageHistory":[{"earnedPoints":1000},{"earnedPoints":0},{"earnedPoints":500}]}'::jsonb, now()),
        (${this.guestScoreId}, ${this.endedPartyId}, NULL, ${this.guestId}, 800, '{"oldAnswers":[2]}'::jsonb, now())`,
    ];
    for (const statement of statements) await database.execute(statement);
  }
}
