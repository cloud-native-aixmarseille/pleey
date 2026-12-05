import { ContainerModule } from 'inversify';
import { AccountFacade } from '../../../../application/identity/facades/account.facade';
import { AccountGatewayToken } from '../../../../application/identity/ports/account.gateway';
import { CaptchaWidgetPortToken } from '../../../../application/identity/ports/captcha-widget.port';
import { GuestIdentifier } from '../../../../application/identity/shared/services/identifiers/guest-identifier';
import { UserIdentifier } from '../../../../application/identity/shared/services/identifiers/user-identifier';
import { GetCurrentUserUseCase } from '../../../../application/identity/use-cases/get-current-user-use-case';
import { LoginUserUseCase } from '../../../../application/identity/use-cases/login-user-use-case';
import { LogoutUserUseCase } from '../../../../application/identity/use-cases/logout-user-use-case';
import { RegenerateAvatarUseCase } from '../../../../application/identity/use-cases/regenerate-avatar-use-case';
import { RegisterUserUseCase } from '../../../../application/identity/use-cases/register-user-use-case';
import { RequestPasswordResetUseCase } from '../../../../application/identity/use-cases/request-password-reset-use-case';
import { ResetPasswordUseCase } from '../../../../application/identity/use-cases/reset-password-use-case';
import { UpdateProfileUseCase } from '../../../../application/identity/use-cases/update-profile-use-case';
import { ROUTE_FACTORY, type RouteFactory } from '../../../../application/shared/ports/routing.port';
import { AuthRepositoryToken } from '../../../../domains/identity/ports/auth-repository';
import { IdentityLinkingPolicy } from '../../../../domains/identity/services/identity-linking-policy';
import { GraphqlClient } from '../../../../infrastructure/graphql/client/graphql-client';
import { CapWidgetAdapter } from '../../../../infrastructure/identity/cap-widget.adapter';
import { IdentityLinkingHint } from '../../../../infrastructure/identity/identity-linking-hint';
import { NativeAuthRepository } from '../../../../infrastructure/identity/native-auth.repository';
import { NativeAuthenticationClient } from '../../../../infrastructure/identity/native-authentication-client';
import { AuthRoutesFactory } from '../../../../presentation/identity/routes/auth-routes-factory';
import { AppProviderFactoryToken } from '../../app-provider-factory';
import { AppAuthProviderFactory } from './app-auth-provider-factory';
import { AppCaptchaProviderFactory } from './app-captcha-provider-factory';

export const identityContainerModule = new ContainerModule(({ bind }) => {
  bind(IdentityLinkingPolicy)
    .toDynamicValue(() => new IdentityLinkingPolicy())
    .inSingletonScope();
  bind(CaptchaWidgetPortToken).to(CapWidgetAdapter).inSingletonScope();
  bind(AppCaptchaProviderFactory).toSelf().inSingletonScope();
  bind(AppProviderFactoryToken).toService(AppCaptchaProviderFactory);
  bind(IdentityLinkingHint).toSelf().inSingletonScope();
  bind(NativeAuthenticationClient).toSelf().inSingletonScope();
  bind(NativeAuthRepository).toSelf().inSingletonScope();
  bind(AuthRepositoryToken).toService(NativeAuthRepository);
  bind(AccountGatewayToken).to(AccountFacade).inSingletonScope();
  bind(GetCurrentUserUseCase).toSelf().inSingletonScope();
  bind(RequestPasswordResetUseCase).toSelf().inSingletonScope();
  bind(ResetPasswordUseCase).toSelf().inSingletonScope();
  bind(GraphqlClient).toSelf().inSingletonScope();
  bind(AppAuthProviderFactory).toSelf().inSingletonScope();
  bind(UserIdentifier)
    .toDynamicValue(() => new UserIdentifier())
    .inSingletonScope();
  bind(GuestIdentifier)
    .toDynamicValue(() => new GuestIdentifier())
    .inSingletonScope();
  bind(LoginUserUseCase).toSelf().inSingletonScope();
  bind(RegisterUserUseCase).toSelf().inSingletonScope();
  bind(LogoutUserUseCase).toSelf().inSingletonScope();
  bind(UpdateProfileUseCase).toSelf().inSingletonScope();
  bind(RegenerateAvatarUseCase).toSelf().inSingletonScope();
  bind(AppProviderFactoryToken).toService(AppAuthProviderFactory);
  bind<RouteFactory>(ROUTE_FACTORY).to(AuthRoutesFactory).inSingletonScope();
});
