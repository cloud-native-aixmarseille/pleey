import { Inject, Injectable } from '@nestjs/common';
import { Mailer } from '@nestjs/mail';
import type { PasswordResetMessage, RecoveryMail } from '@pleey/backend-identity/application';
import { I18nService } from 'nestjs-i18n';
import { type WorkerMailConfiguration, WorkerMailConfigurationProvider } from '../../worker-mail-configuration.js';

@Injectable()
export class NestRecoveryMail implements RecoveryMail {
  constructor(
    @Inject(Mailer) private readonly mailer: Mailer,
    @Inject(I18nService) private readonly i18n: I18nService,
    @Inject(WorkerMailConfigurationProvider) private readonly configuration: WorkerMailConfiguration,
  ) {}

  async send(message: PasswordResetMessage, signal: AbortSignal): Promise<void> {
    const url = new URL('/identity/reset-password', this.configuration.frontendUrl);
    url.hash = new URLSearchParams({ token: message.token }).toString();
    const lang = message.locale === 'fr' ? 'fr' : 'en';
    await this.mailer.send({
      to: message.email,
      subject: this.i18n.translate('auth.recovery.subject', { lang }),
      text: this.i18n.translate('auth.recovery.message', {
        lang,
        args: {
          lifetimeMinutes: Math.max(1, Math.ceil((message.expiresAt.getTime() - Date.now()) / 60_000)),
          url: url.toString(),
        },
      }),
      locale: lang,
      retry: false,
      idempotencyKey: `password-reset:${message.deliveryId}`,
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
  }
}
