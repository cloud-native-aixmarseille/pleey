import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
import {
  CaptchaPortProvider,
  DefaultWorkspaceProvisioningProvider,
  DeliverPasswordResetUseCase,
  GetCurrentSessionUseCase,
  GetCurrentUserUseCase,
  GetGuestAvatarPreviewUseCase,
  GetGuestAvatarUseCase,
  GetUserAvatarUseCase,
  GuestIdentifier,
  GuestProfiles,
  ListOtherSessionsUseCase,
  LoginUserUseCase,
  LogoutUserUseCase,
  RefreshAccessTokenUseCase,
  RegenerateUserAvatarUseCase,
  RegisterUserUseCase,
  RequestPasswordResetUseCase,
  ResetPasswordUseCase,
  RevokeOtherSessionsUseCase,
  UpdateUserProfileUseCase,
  UserDirectory,
  UserIdentifier,
} from '@pleey/backend-identity/application';
import {
  ACCESS_TOKEN_CONFIG,
  AuthTokenServiceProvider,
  AvatarGeneratorAdapterProvider,
  GuestRepositoryProvider,
  PasswordRecoveryPortProvider,
  PasswordResetMailerProvider,
  PasswordService,
  RecoveryTokenProvider,
  type TokenConfig,
  UserAuthenticationRepositoryProvider,
  UserAvatarService,
  UserRepositoryProvider,
  UserSessionManagementPortProvider,
} from '@pleey/backend-identity/domain';
import {
  BcryptPasswordService,
  CapCaptchaAdapter,
  CryptoRecoveryToken,
  DicebearAvatarGeneratorAdapter,
  JwtAuthTokenService,
  JwtSessionAuthenticator,
  PasswordResetDeliveryWorker,
  PrismaGuestRepository,
  PrismaPasswordRecoveryAdapter,
  PrismaUserAuthenticationRepository,
  PrismaUserRepository,
  PrismaUserSessionManagementAdapter,
  SmtpPasswordResetMailer,
  ValkeyCaptchaStore,
} from '@pleey/backend-identity/infrastructure';
import {
  GetUserGameHistoryUseCase,
  PartyIdentifier,
  UserGameHistoryPortProvider,
} from '@pleey/backend-parties/application';
import { PrismaUserGameHistoryAdapter } from '@pleey/backend-parties/infrastructure';
import { ThemeIdentifier } from '@pleey/backend-themes/application';
import {
  DefaultWorkspaceService,
  OrganizationIdentifier,
  OrganizationMemberIdentifier,
  ProjectIdentifier,
} from '@pleey/backend-workspaces/application';
import {
  OrganizationMemberRepositoryProvider,
  OrganizationRepositoryProvider,
  ProjectRepositoryProvider,
} from '@pleey/backend-workspaces/domain';
import {
  PrismaOrganizationMemberRepository,
  PrismaOrganizationRepository,
  PrismaProjectRepository,
} from '@pleey/backend-workspaces/infrastructure';
import { JwtStrategy } from '../../../infrastructure/identity/jwt-strategy.js';
import { AuthResolver } from '../../../presentation/identity/graphql/auth-resolver.js';
import { AvatarController } from '../../../presentation/identity/http/avatar-controller.js';
import { CaptchaController } from '../../../presentation/identity/http/captcha-controller.js';
import { GqlJwtAuthGuard } from '../../../presentation/identity/shared/guards/gql-jwt-auth-guard.js';
import { AuthProfilePresenter } from '../../../presentation/identity/shared/presenters/auth-profile-presenter.js';
import { DatabaseModule } from '../database/database-module.js';
import { SharedServicesModule } from '../shared/shared-services.module.js';

@Module({
  imports: [
    DatabaseModule,
    SharedServicesModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ACCESS_TOKEN_CONFIG],
      useFactory: (accessTokenConfig: TokenConfig) => ({
        secret: accessTokenConfig.secret,
        signOptions: { expiresIn: accessTokenConfig.expiresInSeconds },
      }),
    }),
  ],
  controllers: [AvatarController, CaptchaController],
  providers: [
    GuestProfiles,
    UserDirectory,
    ThemeIdentifier,
    CapCaptchaAdapter,
    ValkeyCaptchaStore,
    { provide: CaptchaPortProvider, useExisting: CapCaptchaAdapter },
    GetCurrentSessionUseCase,
    ListOtherSessionsUseCase,
    RevokeOtherSessionsUseCase,
    PrismaUserSessionManagementAdapter,
    { provide: UserSessionManagementPortProvider, useExisting: PrismaUserSessionManagementAdapter },
    GetUserGameHistoryUseCase,
    PrismaUserGameHistoryAdapter,
    { provide: UserGameHistoryPortProvider, useExisting: PrismaUserGameHistoryAdapter },
    RequestPasswordResetUseCase,
    ResetPasswordUseCase,
    DeliverPasswordResetUseCase,
    PrismaPasswordRecoveryAdapter,
    CryptoRecoveryToken,
    SmtpPasswordResetMailer,
    PasswordResetDeliveryWorker,
    JwtSessionAuthenticator,
    { provide: PasswordRecoveryPortProvider, useExisting: PrismaPasswordRecoveryAdapter },
    { provide: PasswordResetMailerProvider, useExisting: SmtpPasswordResetMailer },
    { provide: RecoveryTokenProvider, useExisting: CryptoRecoveryToken },
    LoginUserUseCase,
    RefreshAccessTokenUseCase,
    LogoutUserUseCase,
    RegisterUserUseCase,
    GetCurrentUserUseCase,
    UpdateUserProfileUseCase,
    RegenerateUserAvatarUseCase,
    GetUserAvatarUseCase,
    GetGuestAvatarPreviewUseCase,
    GetGuestAvatarUseCase,
    GuestIdentifier,
    OrganizationIdentifier,
    OrganizationMemberIdentifier,
    { provide: PasswordService, useClass: BcryptPasswordService },
    PartyIdentifier,
    DefaultWorkspaceService,
    { provide: DefaultWorkspaceProvisioningProvider, useExisting: DefaultWorkspaceService },
    ProjectIdentifier,
    DicebearAvatarGeneratorAdapter,
    AuthProfilePresenter,
    UserIdentifier,
    UserAvatarService,
    JwtAuthTokenService,
    PrismaUserRepository,
    PrismaUserAuthenticationRepository,
    { provide: UserAuthenticationRepositoryProvider, useExisting: PrismaUserAuthenticationRepository },
    PrismaGuestRepository,
    PrismaPartySettingsMapper,
    PrismaOrganizationRepository,
    PrismaOrganizationMemberRepository,
    PrismaProjectRepository,
    {
      provide: UserRepositoryProvider,
      useExisting: PrismaUserRepository,
    },
    {
      provide: GuestRepositoryProvider,
      useExisting: PrismaGuestRepository,
    },
    {
      provide: OrganizationRepositoryProvider,
      useExisting: PrismaOrganizationRepository,
    },
    {
      provide: OrganizationMemberRepositoryProvider,
      useExisting: PrismaOrganizationMemberRepository,
    },
    {
      provide: ProjectRepositoryProvider,
      useExisting: PrismaProjectRepository,
    },
    {
      provide: AuthTokenServiceProvider,
      useExisting: JwtAuthTokenService,
    },
    {
      provide: AvatarGeneratorAdapterProvider,
      useExisting: DicebearAvatarGeneratorAdapter,
    },
    JwtStrategy,
    GqlJwtAuthGuard,
    AuthResolver,
  ],
  exports: [
    GuestProfiles,
    UserDirectory,
    JwtSessionAuthenticator,
    JwtModule,
    PassportModule,
    JwtStrategy,
    GqlJwtAuthGuard,
    PasswordService,
    GuestRepositoryProvider,
    UserRepositoryProvider,
  ],
})
export class IdentityModule {}
