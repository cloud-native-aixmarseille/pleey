import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import type { NodeResponse } from '@nestjs/platform-node';
import { DrizzleRequestLimiter } from '@pleey/backend-database/limits';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { RequestErrorCode } from '@pleey/domain/errors';
import {
  APP_RUNTIME_CONFIGURATION,
  type AppRuntimeConfiguration,
} from '../../../../../configuration/app-runtime-configuration.token.js';

@Injectable()
export class PartyEntryLimitGuard implements CanActivate {
  private readonly limiter: DrizzleRequestLimiter;
  constructor(
    @InjectDrizzle() database: Database,
    @Inject(APP_RUNTIME_CONFIGURATION) configuration: AppRuntimeConfiguration,
  ) {
    this.limiter = new DrizzleRequestLimiter(database, configuration.identity.authentication.secret, {
      namespace: 'party-entry-v1',
      points: 30,
      durationSeconds: 60,
    });
  }

  async canActivate(context: ExecutionContext) {
    const { req, res } = GqlExecutionContext.create(context).getContext<{
      req: { user?: { id: string } };
      res: NodeResponse;
    }>();
    if (!req.user) throw new UnauthorizedException();
    let result: Awaited<ReturnType<DrizzleRequestLimiter['consume']>>;
    try {
      result = await this.limiter.consume(req.user.id);
    } catch {
      throw new HttpException(RequestErrorCode.LIMIT_UNAVAILABLE, 503);
    }
    if (result.allowed) return true;
    res.setHeader('Retry-After', String(result.retryAfterSeconds));
    throw new HttpException(
      { message: RequestErrorCode.RATE_LIMITED, retryAfterSeconds: result.retryAfterSeconds },
      429,
    );
  }
}
