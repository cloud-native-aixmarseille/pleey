import { inject, injectable } from 'inversify';
import { lazy } from 'react';
import { type AccountGateway, AccountGatewayToken } from '../../../application/identity/ports/account.gateway';
import type { PresentationRouteObject, RouteFactory } from '../../../application/shared/ports/routing.port';
import { GuestOnlyRoute } from '../../shared/routing/guest-only-route';
import { ProtectedRoute } from '../../shared/routing/protected-route';
import { PatienceRouteProvider } from '../../shared/ui/patience';
import { AccountProvider } from '../contexts/account-context';

const ForgotPasswordScreen = lazy(() =>
  import('../screens/forgot-password/forgot-password-screen').then((module) => ({
    default: module.ForgotPasswordScreen,
  })),
);
const ProfileScreen = lazy(() =>
  import('../screens/profile/profile-screen').then((module) => ({ default: module.ProfileScreen })),
);
const RegisterScreen = lazy(() =>
  import('../screens/register/register-screen').then((module) => ({ default: module.RegisterScreen })),
);
const ResetPasswordScreen = lazy(() =>
  import('../screens/reset-password/reset-password-screen').then((module) => ({ default: module.ResetPasswordScreen })),
);
const SignInScreen = lazy(() =>
  import('../screens/sign-in/sign-in-screen').then((module) => ({ default: module.SignInScreen })),
);

@injectable()
export class AuthRoutesFactory implements RouteFactory {
  constructor(@inject(AccountGatewayToken) private readonly account: AccountGateway) {}

  create(): PresentationRouteObject[] {
    return [
      {
        path: 'identity/sign-in',
        element: (
          <PatienceRouteProvider>
            <GuestOnlyRoute>
              <SignInScreen />
            </GuestOnlyRoute>
          </PatienceRouteProvider>
        ),
      },
      {
        path: 'identity/register',
        element: (
          <PatienceRouteProvider>
            <GuestOnlyRoute>
              <RegisterScreen />
            </GuestOnlyRoute>
          </PatienceRouteProvider>
        ),
      },
      {
        path: 'identity/forgot-password',
        element: (
          <PatienceRouteProvider>
            <ForgotPasswordScreen />
          </PatienceRouteProvider>
        ),
      },
      {
        path: 'identity/reset-password',
        element: (
          <PatienceRouteProvider>
            <ResetPasswordScreen />
          </PatienceRouteProvider>
        ),
      },
      {
        path: 'identity/profile/:section?',
        element: (
          <PatienceRouteProvider>
            <ProtectedRoute>
              <AccountProvider value={this.account}>
                <ProfileScreen />
              </AccountProvider>
            </ProtectedRoute>
          </PatienceRouteProvider>
        ),
      },
    ];
  }
}
