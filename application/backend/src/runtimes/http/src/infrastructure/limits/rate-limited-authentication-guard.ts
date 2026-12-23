import { type CanActivate, type ExecutionContext, HttpException, Inject, Injectable } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';
import { DrizzleRequestLimiter } from '@pleey/backend-database/limits';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { RequestErrorCode } from '@pleey/domain/errors';
import { AuthGuard } from '@thallesp/nestjs-better-auth';
import {
  APP_RUNTIME_CONFIGURATION,
  type AppRuntimeConfiguration,
} from '../../configuration/app-runtime-configuration.token.js';

type AuthenticatedRequest = NodeRequest & { user?: { id: string } | null };

/** Native authentication runs once; request budgets use its verified identity when available. */
@Injectable()
export class RateLimitedAuthenticationGuard implements CanActivate {
  private readonly user: DrizzleRequestLimiter;
  private readonly network: DrizzleRequestLimiter;
  constructor(
    @Inject(AuthGuard) private readonly authentication: AuthGuard,
    @InjectDrizzle() database: Database,
    @Inject(APP_RUNTIME_CONFIGURATION) configuration: AppRuntimeConfiguration,
  ) {
    const secret = configuration.identity.authentication.secret;
    this.user = new DrizzleRequestLimiter(database, secret, {
      namespace: 'api-identity-v1',
      points: 240,
      durationSeconds: 60,
    });
    this.network = new DrizzleRequestLimiter(database, secret, {
      namespace: 'api-network-v1',
      points: 1200,
      durationSeconds: 60,
    });
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    try {
      return await this.authentication.canActivate(context);
    } finally {
      await this.assertLimit(context);
    }
  }

  private async assertLimit(context: ExecutionContext): Promise<void> {
    const { request, response } =
      context.getType<'http' | 'graphql'>() === 'graphql'
        ? (() => {
            const { req, res } = GqlExecutionContext.create(context).getContext<{
              req: AuthenticatedRequest;
              res: NodeResponse;
            }>();
            return { request: req, response: res };
          })()
        : {
            request: context.switchToHttp().getRequest<AuthenticatedRequest>(),
            response: context.switchToHttp().getResponse<NodeResponse>(),
          };
    const path = request.url?.split('?')[0];
    if (path === '/healthz' || path === '/ready' || path === '/api/version') return;
    const limiter = request.user ? this.user : this.network;
    const subject = request.user?.id ?? request.ip ?? request.socket.remoteAddress ?? 'unknown';
    let result: Awaited<ReturnType<DrizzleRequestLimiter['consume']>>;
    try {
      result = await limiter.consume(subject);
    } catch {
      throw new HttpException(RequestErrorCode.LIMIT_UNAVAILABLE, 503);
    }
    if (!result.allowed) {
      response.setHeader('Retry-After', String(result.retryAfterSeconds));
      throw new HttpException(
        { message: RequestErrorCode.RATE_LIMITED, retryAfterSeconds: result.retryAfterSeconds },
        429,
      );
    }
  }
}
