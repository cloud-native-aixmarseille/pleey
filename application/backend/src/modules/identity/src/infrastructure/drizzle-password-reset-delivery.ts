import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { authVerifications, mailDeliveries, users } from '@pleey/backend-database/schema';
import { jobTransaction, PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type {
  PasswordResetDelivery,
  PasswordResetDeliveryJob,
  PasswordResetMessage,
} from '../application/recovery/ports/password-reset-delivery.js';
import { PASSWORD_RESET_DELIVERY_QUEUE } from './identity-job-queues.js';

@Injectable()
export class DrizzlePasswordResetDelivery implements PasswordResetDelivery {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly jobs: PgBoss,
  ) {}

  /** Called only with the token issued by Better Auth's native reset callback. */
  async accept(userId: string, token: string, locale: string): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const [user] = await transaction
        .select()
        .from(users)
        .where(and(eq(users.id, userId), eq(users.isAnonymous, false), isNull(users.deletedAt)))
        .for('update');
      if (!user) return;
      const [verification] = await transaction
        .select()
        .from(authVerifications)
        .where(
          and(
            eq(authVerifications.identifier, `reset-password:${token}`),
            eq(authVerifications.value, userId),
            gt(authVerifications.expiresAt, sql`clock_timestamp()`),
          ),
        );
      if (!verification) return;
      const deliveryId = uuidv7();
      const [accepted] = await transaction
        .insert(mailDeliveries)
        .values({
          id: deliveryId,
          verificationId: verification.id,
          userId,
          recipient: user.email,
          locale: locale === 'fr' ? 'fr' : 'en',
        })
        .onConflictDoNothing({ target: mailDeliveries.verificationId })
        .returning({ id: mailDeliveries.id });
      if (!accepted) return;
      const payload: PasswordResetDeliveryJob = { version: 1, deliveryId };
      const jobId = await this.jobs.send(PASSWORD_RESET_DELIVERY_QUEUE, payload, {
        id: deliveryId,
        db: jobTransaction(transaction),
      });
      if (!jobId) throw new OperationalError('PASSWORD_RESET_DELIVERY_NOT_ACCEPTED');
    });
  }

  async pending(deliveryId: string): Promise<PasswordResetMessage | null> {
    const [record] = await this.database
      .select({
        email: mailDeliveries.recipient,
        locale: mailDeliveries.locale,
        identifier: authVerifications.identifier,
        expiresAt: authVerifications.expiresAt,
      })
      .from(mailDeliveries)
      .innerJoin(users, and(eq(users.id, mailDeliveries.userId), eq(users.email, mailDeliveries.recipient)))
      .innerJoin(
        authVerifications,
        and(
          eq(authVerifications.id, mailDeliveries.verificationId),
          sql`${authVerifications.value} = ${users.id}::text`,
        ),
      )
      .where(
        and(
          eq(mailDeliveries.id, deliveryId),
          isNull(mailDeliveries.deliveredAt),
          eq(users.isAnonymous, false),
          isNull(users.deletedAt),
          gt(authVerifications.expiresAt, sql`clock_timestamp()`),
        ),
      );
    if (!record?.identifier.startsWith('reset-password:')) return null;
    return {
      deliveryId,
      email: record.email,
      locale: record.locale,
      token: record.identifier.slice('reset-password:'.length),
      expiresAt: record.expiresAt,
    };
  }

  async delivered(deliveryId: string): Promise<void> {
    await this.database
      .update(mailDeliveries)
      .set({ deliveredAt: new Date() })
      .where(and(eq(mailDeliveries.id, deliveryId), isNull(mailDeliveries.deliveredAt)));
  }

  async removeExpired(): Promise<void> {
    await this.database.delete(mailDeliveries).where(sql`${mailDeliveries.id} IN (
      SELECT id FROM ${mailDeliveries} WHERE NOT EXISTS (
        SELECT 1 FROM ${authVerifications} WHERE ${authVerifications.id} = ${mailDeliveries.verificationId}
        AND ${authVerifications.expiresAt} > clock_timestamp()
      ) ORDER BY ${mailDeliveries.createdAt}, id LIMIT 1000
    )`);
  }
}
