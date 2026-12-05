import { type DynamicModule, Logger, Module, type ModuleMetadata } from '@nestjs/common';
import { type Database, getDrizzleToken } from '@pleey/backend-database/runtime';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import type { CaptchaPort } from '../application/captcha/ports/captcha.port.js';
import { CaptchaPortProvider } from '../application/captcha/ports/captcha.port.js';
import {
  type IdentityTransferStore,
  IdentityTransferStoreProvider,
  type ParticipationIdentityTransfer,
  ParticipationIdentityTransferProvider,
} from '../application/linking/ports/identity-transfer.js';
import { CompleteAuthenticationTransferUseCase } from '../application/linking/use-cases/complete-authentication-transfer-use-case.js';
import { ProcessIdentityTransferUseCase } from '../application/linking/use-cases/process-identity-transfer-use-case.js';
import {
  type DefaultWorkspaceProvisioning,
  DefaultWorkspaceProvisioningProvider,
} from '../application/session/ports/default-workspace-provisioning.js';
import { InitializeAuthenticatedSessionUseCase } from '../application/session/use-cases/initialize-authenticated-session-use-case.js';
import { PrepareAuthenticationUseCase } from '../application/session/use-cases/prepare-authentication-use-case.js';
import { AccountRecoveryPolicy } from '../domain/services/account-recovery-policy.js';
import { AdministratorPolicy } from '../domain/services/administrator-policy.js';
import { AuthenticationEntryPolicy } from '../domain/services/authentication-entry-policy.js';
import { AuthenticationMutationPolicy } from '../domain/services/authentication-mutation-policy.js';
import { IdentityTransferPolicy } from '../domain/services/identity-transfer-policy.js';
import { PasswordService } from '../domain/services/password-service.js';
import {
  type AuthenticationConfiguration,
  NativeAuthenticationProvider,
} from '../infrastructure/authentication-configuration.js';
import { AuthenticationRequestLimits } from '../infrastructure/authentication-request-limits.js';
import { CapCaptchaAdapter } from '../infrastructure/captcha/cap-captcha-adapter.js';
import { CAPTCHA_CONFIG, type CaptchaConfig } from '../infrastructure/captcha/captcha-config.token.js';
import { ValkeyCaptchaStore } from '../infrastructure/captcha/valkey-captcha-store.js';
import { createAuthentication } from '../infrastructure/create-authentication.js';
import { DrizzleIdentityTransferStore } from '../infrastructure/drizzle-identity-transfer-store.js';
import { DrizzlePasswordResetDelivery } from '../infrastructure/drizzle-password-reset-delivery.js';
import { NativePasswordService } from '../infrastructure/native-password-service.js';

export interface AuthenticationModuleConfiguration {
  readonly authentication: AuthenticationConfiguration;
  readonly captcha: CaptchaConfig | null;
  readonly email: boolean;
}

/** Shared native identity resources. Runtime composition supplies cross-module application ports. */
@Module({})
export class AuthenticationModule {
  static register(
    configuration: AuthenticationModuleConfiguration,
    bindings: Pick<ModuleMetadata, 'imports' | 'providers'>,
  ): DynamicModule {
    return {
      module: AuthenticationModule,
      global: true,
      imports: bindings.imports ?? [],
      providers: [
        ...(bindings.providers ?? []),
        { provide: NativePasswordService, useFactory: () => new NativePasswordService() },
        { provide: PasswordService, useExisting: NativePasswordService },
        {
          provide: IdentityTransferStoreProvider,
          inject: [getDrizzleToken(), PgBoss],
          useFactory: (database: Database, jobs: PgBoss) =>
            new DrizzleIdentityTransferStore(database, jobs, new IdentityTransferPolicy()),
        },
        {
          provide: ProcessIdentityTransferUseCase,
          inject: [IdentityTransferStoreProvider, ParticipationIdentityTransferProvider],
          useFactory: (store: IdentityTransferStore, participants: ParticipationIdentityTransfer) =>
            new ProcessIdentityTransferUseCase(store, participants),
        },
        ...(configuration.captcha
          ? [
              { provide: CAPTCHA_CONFIG, useValue: configuration.captcha },
              ValkeyCaptchaStore,
              CapCaptchaAdapter,
              { provide: CaptchaPortProvider, useExisting: CapCaptchaAdapter },
            ]
          : [{ provide: CaptchaPortProvider, useValue: null }]),
        {
          provide: NativeAuthenticationProvider,
          inject: [
            getDrizzleToken(),
            PgBoss,
            DefaultWorkspaceProvisioningProvider,
            IdentityTransferStoreProvider,
            ProcessIdentityTransferUseCase,
            CaptchaPortProvider,
            NativePasswordService,
          ],
          useFactory: (
            database: Database,
            jobs: PgBoss,
            workspaces: DefaultWorkspaceProvisioning,
            transfers: IdentityTransferStore,
            processTransfer: ProcessIdentityTransferUseCase,
            captcha: CaptchaPort | null,
            passwords: NativePasswordService,
          ) => {
            const logger = new Logger('NativeAuthentication');
            const administrators = new AdministratorPolicy();
            const reset = configuration.email
              ? new DrizzlePasswordResetDelivery(database, jobs, new AccountRecoveryPolicy())
              : null;
            return createAuthentication(configuration.authentication, {
              database,
              administrators,
              mutations: new AuthenticationMutationPolicy(administrators),
              requestLimits: new AuthenticationRequestLimits(database, configuration.authentication.secret),
              initializeSession: new InitializeAuthenticatedSessionUseCase(workspaces),
              transfers,
              prepare: new PrepareAuthenticationUseCase(new AuthenticationEntryPolicy(), transfers, captcha),
              completeTransfer: new CompleteAuthenticationTransferUseCase(transfers, processTransfer),
              passwords,
              resetDelivery: reset ? (userId, token, locale) => reset.accept(userId, token, locale) : null,
              reportFailure: () => logger.error('AUTHENTICATION_OPERATION_FAILED'),
            });
          },
        },
      ],
      exports: [
        NativeAuthenticationProvider,
        PasswordService,
        NativePasswordService,
        CaptchaPortProvider,
        IdentityTransferStoreProvider,
        ProcessIdentityTransferUseCase,
      ],
    };
  }
}
