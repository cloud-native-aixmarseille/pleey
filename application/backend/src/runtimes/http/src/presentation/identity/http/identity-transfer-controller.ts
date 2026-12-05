import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ManageIdentityTransferUseCase } from '@pleey/backend-identity/application';
import type { NativeAuthentication } from '@pleey/backend-identity/infrastructure';
import { IdentityTransferChoice } from '@pleey/domain/identity';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { IsEnum, IsInt, Max, Min } from 'class-validator';

class IdentityTransferDecisionInput {
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  generation!: number;
  @IsEnum(IdentityTransferChoice)
  choice!: IdentityTransferChoice;
}

@Controller('api/identity/transfers')
export class IdentityTransferController {
  constructor(private readonly transfers: ManageIdentityTransferUseCase) {}
  @Get(':intentId')
  @Header('Cache-Control', 'no-store')
  read(
    @Session() session: UserSession<NativeAuthentication>,
    @Param('intentId', new ParseUUIDPipe()) intentId: string,
  ) {
    return this.transfers.read({ userId: session.user.id, sessionId: session.session.id }, intentId);
  }
  @Post(':intentId/decision')
  @Header('Cache-Control', 'no-store')
  decide(
    @Session() session: UserSession<NativeAuthentication>,
    @Param('intentId', new ParseUUIDPipe()) intentId: string,
    @Body() input: IdentityTransferDecisionInput,
  ) {
    return this.transfers.decide(
      { userId: session.user.id, sessionId: session.session.id },
      intentId,
      input.generation,
      input.choice,
    );
  }
}
