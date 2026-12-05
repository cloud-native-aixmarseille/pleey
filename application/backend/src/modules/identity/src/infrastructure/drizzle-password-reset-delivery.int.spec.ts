import { authVerifications, mailDeliveries, users } from '@pleey/backend-database/schema';
import { JobClientMode } from '@pleey/backend-jobs/runtime';
import { createTestJobClient } from '@pleey/backend-jobs/testing';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { PasswordResetDeliveryJob } from '../application/recovery/ports/password-reset-delivery.js';
import type { RecoveryMail } from '../application/recovery/ports/recovery-mail.js';
import { SendPasswordResetUseCase } from '../application/recovery/use-cases/send-password-reset-use-case.js';
import { AccountRecoveryPolicy } from '../domain/services/account-recovery-policy.js';
import { NativeAuthenticationFixture } from '../test-utils/fixtures/integration/native-authentication.fixture.js';
import { DrizzlePasswordResetDelivery } from './drizzle-password-reset-delivery.js';
import { identityJobQueues, PASSWORD_RESET_DELIVERY_QUEUE } from './identity-job-queues.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('DrizzlePasswordResetDelivery', () => {
  describe.each([
    { provider: 'PGlite', url: undefined, enabled: true },
    { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
  ])('$provider recovery delivery', ({ url, enabled }) => {
    it.skipIf(!enabled)(
      'queues native recovery once, retries an uncertain send and skips obsolete recipients and tokens',
      async () => {
        const fixture = new NativeAuthenticationFixture();
        const auth = await fixture.open(url);
        const jobs = createTestJobClient(fixture.database, {
          mode: JobClientMode.MIGRATION,
          instanceName: 'recovery-qualification',
        });
        const failures: Error[] = [];
        jobs.on('error', (error) => {
          failures.push(error);
        });
        try {
          await jobs.start();
          for (const queue of identityJobQueues) await jobs.createQueue(queue.name, queue.options);
          const delivery = new DrizzlePasswordResetDelivery(fixture.database, jobs, new AccountRecoveryPolicy());
          fixture.onResetDelivery = (id, token) => delivery.accept(id, token, 'fr');
          await auth.api.signUpEmail({
            body: { name: 'recovery', email: 'recovery@example.test', password: 'Native-test-password' },
          });
          await auth.api.requestPasswordReset({ body: { email: 'recovery@example.test' } });
          const issued = fixture.resetLinks[0];
          await delivery.accept(issued.userId, issued.token, 'fr');
          const [job] = await jobs.fetch<PasswordResetDeliveryJob>(PASSWORD_RESET_DELIVERY_QUEUE);
          expect(await jobs.fetch(PASSWORD_RESET_DELIVERY_QUEUE)).toEqual([]);
          expect(job.data).toEqual({ version: 1, deliveryId: job.id });
          expect(await fixture.database.select().from(mailDeliveries)).toHaveLength(1);

          const mail: RecoveryMail = {
            send: vi
              .fn<RecoveryMail['send']>()
              .mockRejectedValueOnce(new Error('SMTP_UNCERTAIN'))
              .mockResolvedValue(undefined),
          };
          const send = new SendPasswordResetUseCase(delivery, mail);
          const signal = new AbortController().signal;
          await expect(send.execute(job.data.deliveryId, signal)).rejects.toThrow('SMTP_UNCERTAIN');
          expect((await delivery.pending(job.data.deliveryId))?.token).toBe(issued.token);
          await send.execute(job.data.deliveryId, signal);
          await send.execute(job.data.deliveryId, signal);
          expect(mail.send).toHaveBeenCalledTimes(2);
          expect(mail.send).toHaveBeenLastCalledWith(
            expect.objectContaining({ locale: 'fr', token: issued.token }),
            signal,
          );
          expect(await delivery.pending(job.data.deliveryId)).toBeNull();

          await auth.api.requestPasswordReset({ body: { email: 'recovery@example.test' } });
          const [changedRecipientJob] = await jobs.fetch<PasswordResetDeliveryJob>(PASSWORD_RESET_DELIVERY_QUEUE);
          await fixture.database
            .update(users)
            .set({ email: 'replacement@example.test' })
            .where(eq(users.id, issued.userId));
          await send.execute(changedRecipientJob.data.deliveryId, signal);
          expect(mail.send).toHaveBeenCalledTimes(2);
          await fixture.database.update(authVerifications).set({ expiresAt: new Date(0) });
          await delivery.removeExpired();
          expect(await fixture.database.select().from(mailDeliveries)).toEqual([]);
          await send.execute(changedRecipientJob.data.deliveryId, signal);
          expect(mail.send).toHaveBeenCalledTimes(2);
          expect(failures).toEqual([]);
        } finally {
          await jobs.stop();
          await fixture.close();
        }
      },
      30_000,
    );
  });
});
