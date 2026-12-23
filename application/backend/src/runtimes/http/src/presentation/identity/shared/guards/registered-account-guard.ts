import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';

/** Native AuthGuard owns authentication. Management additionally requires a registered account. */
@Injectable()
export class RegisteredAccountGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request =
      context.getType<'http' | 'graphql'>() === 'graphql'
        ? GqlExecutionContext.create(context).getContext().req
        : context.switchToHttp().getRequest();
    if (!request?.user || request.user.isAnonymous) throw new UnauthorizedException('AUTHENTICATION_REQUIRED');
    return true;
  }
}
