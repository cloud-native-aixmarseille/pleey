import { type DynamicModule, Module } from '@nestjs/common';
import { MailModule, SmtpTransport } from '@nestjs/mail';
import { RecoveryMailProvider } from '@pleey/backend-identity/application';
import { NestRecoveryMail } from '../infrastructure/mail/nest-recovery-mail.js';
import { type WorkerMailConfiguration, WorkerMailConfigurationProvider } from '../worker-mail-configuration.js';

@Module({})
export class RecoveryMailModule {
  static register(configuration: WorkerMailConfiguration): DynamicModule {
    return {
      module: RecoveryMailModule,
      imports: [
        MailModule.forRootAsync({
          useFactory: () => ({
            from: configuration.from,
            retry: false,
            transport: new SmtpTransport({
              host: configuration.smtp.host,
              port: configuration.smtp.port,
              secure: configuration.smtp.secure,
              startTls: configuration.smtp.requireTls ? 'required' : 'opportunistic',
              auth: configuration.smtp.user
                ? { user: configuration.smtp.user, pass: configuration.smtp.password ?? '' }
                : undefined,
              tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
              timeouts: { connect: '10s', greeting: '10s', command: '10s', data: '10s' },
            }),
          }),
        }),
      ],
      providers: [
        { provide: WorkerMailConfigurationProvider, useValue: configuration },
        NestRecoveryMail,
        { provide: RecoveryMailProvider, useExisting: NestRecoveryMail },
      ],
      exports: [RecoveryMailProvider],
    };
  }
}
