import { createHash, timingSafeEqual } from 'node:crypto';
import { type CanActivate, type ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { type FleetRuntimeConfiguration, FleetRuntimeConfigurationProvider } from '../configuration/index.js';

@Injectable()
export class FleetAuthenticationGuard implements CanActivate {
  private readonly expected: Buffer;
  constructor(@Inject(FleetRuntimeConfigurationProvider) configuration: FleetRuntimeConfiguration) {
    this.expected = createHash('sha256').update(`Bearer ${configuration.token}`).digest();
  }
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ headers: { authorization?: unknown } }>();
    const received = request.headers.authorization;
    if (
      typeof received !== 'string' ||
      received.length > 1024 ||
      !timingSafeEqual(this.expected, createHash('sha256').update(received).digest())
    )
      throw new UnauthorizedException();
    return true;
  }
}
