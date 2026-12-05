import { dirname } from 'node:path';
import { MailModule, type MailTransport } from '@nestjs/mail';
import { Test, type TestingModule } from '@nestjs/testing';
import type { PasswordResetMessage, RecoveryMail } from '@pleey/backend-identity/application';
import { RecoveryMailProvider } from '@pleey/backend-identity/application';
import { I18nModule } from 'nestjs-i18n';
import { RecoveryMailModule } from '../composition/recovery-mail-module.js';
import { NestRecoveryMail } from '../infrastructure/mail/nest-recovery-mail.js';
import { type WorkerMailConfiguration, WorkerMailConfigurationProvider } from '../worker-mail-configuration.js';

export class RecoveryMailFixture {
  private module?: TestingModule;
  readonly message: PasswordResetMessage = {
    deliveryId: 'native-recovery-qualification',
    email: 'recipient@example.test',
    token: 'native-opaque-reset-token',
    locale: 'fr',
    expiresAt: new Date(Date.now() + 30 * 60_000),
  };

  async open(port: number, transport?: MailTransport): Promise<RecoveryMail> {
    const configuration: WorkerMailConfiguration = {
      frontendUrl: 'https://play.example.test',
      from: 'Pleey <noreply@example.test>',
      smtp: { host: '127.0.0.1', port, secure: false, requireTls: true },
    };
    const translations = I18nModule.forRoot({
      fallbackLanguage: 'en',
      logging: false,
      loaderOptions: {
        path: dirname(dirname(require.resolve('@pleey/backend-identity/i18n/en/auth.json'))),
        watch: false,
      },
    });
    this.module = await Test.createTestingModule(
      transport
        ? {
            imports: [translations, MailModule.forRoot({ transport, from: configuration.from, retry: false })],
            providers: [
              { provide: WorkerMailConfigurationProvider, useValue: configuration },
              NestRecoveryMail,
              { provide: RecoveryMailProvider, useExisting: NestRecoveryMail },
            ],
          }
        : { imports: [translations, RecoveryMailModule.register(configuration)] },
    ).compile();
    await this.module.init();
    return this.module.get<RecoveryMail>(RecoveryMailProvider);
  }

  async close(): Promise<void> {
    await this.module?.close();
  }
}
