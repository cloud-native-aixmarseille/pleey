import { Inject, Injectable } from '@nestjs/common';
import type { AuthToken } from '@pleey/domain/identity';
import { InvalidRefreshTokenError, RefreshTokenExpiredError } from '../../../domain/errors/index.js';
import {
  type AuthTokenResponse,
  type AuthTokenService,
  AuthTokenServiceProvider,
} from '../../../domain/ports/auth-token.service.js';
import type { UserAuthenticationRepository } from '../../../domain/ports/user-authentication.repository.js';
import { UserAuthenticationRepositoryProvider } from '../../../domain/ports/user-authentication.repository.js';
@Injectable()
export class RefreshAccessTokenUseCase {
  constructor(
    @Inject(UserAuthenticationRepositoryProvider)
    private readonly authenticationRepository: UserAuthenticationRepository,
    @Inject(AuthTokenServiceProvider)
    private readonly authTokenService: AuthTokenService,
  ) {}

  async execute(refreshToken: AuthToken): Promise<AuthTokenResponse> {
    const userId = await this.authTokenService.verifyRefreshToken(refreshToken);

    const refreshTokenHash = this.authTokenService.hashToken(refreshToken);
    const authentication = await this.authenticationRepository.findByRefreshToken(userId, refreshTokenHash);
    if (!authentication?.refreshTokenHash || !authentication.sessionId) {
      throw new InvalidRefreshTokenError({
        reason: 'missingStoredRefreshToken',
        userId,
      });
    }

    if (!authentication.refreshTokenExpiresAt || authentication.refreshTokenExpiresAt.getTime() <= Date.now()) {
      throw new RefreshTokenExpiredError({
        reason: 'expiredStoredRefreshToken',
        userId,
      });
    }

    const isTokenValid = refreshTokenHash === authentication.refreshTokenHash;
    if (!isTokenValid) {
      throw new InvalidRefreshTokenError({
        reason: 'refreshTokenMismatch',
        userId,
      });
    }

    const { user } = authentication;
    const tokenPair = this.authTokenService.createTokenPair({
      id: user.id,
      username: user.username,
      sessionId: authentication.sessionId,
    });

    const saved = await this.authenticationRepository.saveSession(
      user.id,
      {
        sessionId: authentication.sessionId,
        refreshTokenHash: this.authTokenService.hashToken(tokenPair.refreshToken),
        refreshTokenExpiresAt: tokenPair.refreshTokenExpiresAt,
      },
      { refreshTokenHash: authentication.refreshTokenHash },
    );
    if (!saved) {
      throw new InvalidRefreshTokenError({ userId, reason: 'sessionChanged' });
    }

    return this.authTokenService.mapTokensToResponse(tokenPair, user.toProfileSnapshot());
  }
}
