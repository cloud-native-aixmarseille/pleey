import { Module } from '@nestjs/common';
import { GameIdentifier } from '@pleey/backend-games/api';
import {
  GetGuestAvatarPreviewUseCase,
  GetGuestAvatarUseCase,
  GetUserAvatarUseCase,
  GuestIdentifier,
  GuestProfiles,
  ManageIdentityTransferUseCase,
  RegenerateUserAvatarUseCase,
  UserDirectory,
  UserIdentifier,
} from '@pleey/backend-identity/application';
import {
  AvatarGeneratorAdapterProvider,
  GuestRepositoryProvider,
  UserAvatarService,
  UserRepositoryProvider,
} from '@pleey/backend-identity/domain';
import {
  DicebearAvatarGeneratorAdapter,
  DrizzleGuestRepository,
  DrizzleUserRepository,
  type NativeAuthentication,
  NativeAuthenticationProvider,
} from '@pleey/backend-identity/infrastructure';
import {
  GetUserGameHistoryUseCase,
  PartyIdentifier,
  PartyPinIdentifier,
  UserGameHistoryPortProvider,
} from '@pleey/backend-parties/application';
import { DrizzlePartyHistory, PartySummaryMapper } from '@pleey/backend-parties/infrastructure';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { ProfileResolver } from '../../../presentation/identity/graphql/profile-resolver.js';
import { AvatarController } from '../../../presentation/identity/http/avatar-controller.js';
import { CaptchaController } from '../../../presentation/identity/http/captcha-controller.js';
import { IdentityTransferController } from '../../../presentation/identity/http/identity-transfer-controller.js';
import { RegisteredAccountGuard } from '../../../presentation/identity/shared/guards/registered-account-guard.js';
import { AuthProfilePresenter } from '../../../presentation/identity/shared/presenters/auth-profile-presenter.js';
import { authenticationHttpOptions } from '../../authentication-http-options.js';
import { SharedServicesModule } from '../shared/shared-services.module.js';

@Module({
  imports: [
    SharedServicesModule,
    AuthModule.forRootAsync({
      disableGlobalAuthGuard: true,
      inject: [NativeAuthenticationProvider],
      useFactory: (auth: NativeAuthentication) => authenticationHttpOptions(auth),
    }),
  ],
  controllers: [AvatarController, CaptchaController, IdentityTransferController],
  providers: [
    UserIdentifier,
    GuestIdentifier,
    UserDirectory,
    GuestProfiles,
    UserAvatarService,
    AuthProfilePresenter,
    RegisteredAccountGuard,
    GetUserAvatarUseCase,
    GetGuestAvatarUseCase,
    GetGuestAvatarPreviewUseCase,
    RegenerateUserAvatarUseCase,
    ManageIdentityTransferUseCase,
    GetUserGameHistoryUseCase,
    ProfileResolver,
    PartyIdentifier,
    PartyPinIdentifier,
    GameIdentifier,
    PartySummaryMapper,
    DrizzlePartyHistory,
    { provide: UserGameHistoryPortProvider, useExisting: DrizzlePartyHistory },
    DrizzleUserRepository,
    { provide: UserRepositoryProvider, useExisting: DrizzleUserRepository },
    DrizzleGuestRepository,
    { provide: GuestRepositoryProvider, useExisting: DrizzleGuestRepository },
    DicebearAvatarGeneratorAdapter,
    { provide: AvatarGeneratorAdapterProvider, useExisting: DicebearAvatarGeneratorAdapter },
  ],
  exports: [UserDirectory, GuestProfiles, RegisteredAccountGuard, UserRepositoryProvider, GuestRepositoryProvider],
})
export class IdentityModule {}
