import { Inject, Injectable } from '@nestjs/common';
import { CapabilityErrorCode } from '@pleey/domain/capabilities';
import { RequestErrorCode } from '@pleey/domain/errors';
import type { ErrorCodeHttpStatusPort } from './error-code-http-status.port.js';
import { ERROR_CODE_HTTP_STATUS_RESOLVERS } from './error-code-http-status-resolvers.token.js';

@Injectable()
export class ErrorCodeHttpStatusService {
  constructor(
    @Inject(ERROR_CODE_HTTP_STATUS_RESOLVERS)
    private readonly resolvers: readonly ErrorCodeHttpStatusPort[],
  ) {}

  resolve(errorCode: string): number {
    if (errorCode === RequestErrorCode.RATE_LIMITED) return 429;
    if (errorCode === RequestErrorCode.LIMIT_UNAVAILABLE) return 503;
    if (errorCode === CapabilityErrorCode.DISABLED) return 403;
    for (const resolver of this.resolvers) {
      if (resolver.canResolve(errorCode)) {
        return resolver.resolve(errorCode);
      }
    }

    return 500;
  }
}
