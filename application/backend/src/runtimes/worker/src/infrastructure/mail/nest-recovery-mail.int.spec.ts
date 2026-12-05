import { once } from 'node:events';
import { InMemoryMailTransport, SmtpTransport } from '@nestjs/mail';
import { describe, expect, it } from 'vitest';
import { RecoveryMailFixture } from '../../test-utils/recovery-mail.fixture.js';
import { SmtpServerFixture } from '../../test-utils/smtp-server.fixture.js';

describe('NestRecoveryMail', () => {
  it('renders the existing translations and a fragment-only reset token', async () => {
    const fixture = new RecoveryMailFixture();
    const transport = new InMemoryMailTransport();
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      const mail = await fixture.open(587, transport);
      await mail.send(fixture.message, new AbortController().signal);
      await mail.send({ ...fixture.message, locale: 'en' }, new AbortController().signal);
      const messages = transport.mails;
      expect(messages).toHaveLength(2);
      expect(messages[0].message.text).toContain(
        'https://play.example.test/identity/reset-password#token=native-opaque-reset-token',
      );
      expect(messages[0].message.subject).not.toBe(messages[1].message.subject);
    } finally {
      await fixture.close();
    }
  });

  it('refuses a plaintext downgrade before sending content or authentication', async () => {
    const smtp = new SmtpServerFixture();
    const fixture = new RecoveryMailFixture();
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      await smtp.open();
      const mail = await fixture.open(smtp.port);
      await expect(mail.send(fixture.message, new AbortController().signal)).rejects.toThrow();
      expect(smtp.commands).not.toContain('AUTH');
      expect(smtp.messages).toEqual([]);
      expect(smtp.connections).toBe(1);
    } finally {
      await fixture.close();
      await smtp.close();
    }
  });

  it('sends through a verified TLS connection and rejects an untrusted certificate', async () => {
    const smtp = new SmtpServerFixture();
    const trusted = new RecoveryMailFixture();
    const untrusted = new RecoveryMailFixture();
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      await smtp.open(true);
      const successful = await trusted.open(
        smtp.port,
        new SmtpTransport({ host: '127.0.0.1', port: smtp.port, secure: true, tls: { ca: smtp.certificate } }),
      );
      await successful.send(trusted.message, new AbortController().signal);
      expect(smtp.messages).toHaveLength(1);
      const rejected = await untrusted.open(
        smtp.port,
        new SmtpTransport({ host: '127.0.0.1', port: smtp.port, secure: true }),
      );
      await expect(rejected.send(untrusted.message, new AbortController().signal)).rejects.toThrow();
      expect(smtp.messages).toHaveLength(1);
    } finally {
      await trusted.close();
      await untrusted.close();
      await smtp.close();
    }
  });

  it.each(['reject-recipient', 'drop-after-data'] as const)('leaves %s retries to pg-boss', async (behavior) => {
    const smtp = new SmtpServerFixture(behavior);
    const fixture = new RecoveryMailFixture();
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      await smtp.open();
      const mail = await fixture.open(smtp.port, new SmtpTransport({ host: '127.0.0.1', port: smtp.port }));
      await expect(mail.send(fixture.message, new AbortController().signal)).rejects.toThrow();
      expect(smtp.connections).toBe(1);
      expect(smtp.messages).toHaveLength(behavior === 'drop-after-data' ? 1 : 0);
    } finally {
      await fixture.close();
      await smtp.close();
    }
  });

  it('aborts an unsettled SMTP send before the native module closes', async () => {
    const smtp = new SmtpServerFixture('hold-data');
    const fixture = new RecoveryMailFixture();
    const controller = new AbortController();
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      await smtp.open();
      const mail = await fixture.open(smtp.port, new SmtpTransport({ host: '127.0.0.1', port: smtp.port }));
      const received = once(smtp.events, 'received');
      const sending = mail.send(fixture.message, controller.signal);
      const rejected = expect(sending).rejects.toThrow('WORKER_STOPPING');
      await received;
      controller.abort(new Error('WORKER_STOPPING'));
      await rejected;
      await fixture.close();
    } finally {
      controller.abort();
      await fixture.close();
      await smtp.close();
    }
  });
});
