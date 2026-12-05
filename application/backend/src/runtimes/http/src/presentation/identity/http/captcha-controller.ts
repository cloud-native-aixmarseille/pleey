import {
  Body,
  Controller,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseEnumPipe,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { NodeRequest } from '@nestjs/platform-node';
import { type Capabilities, CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import { type CaptchaPort, CaptchaPortProvider } from '@pleey/backend-identity/application';
import { Capability } from '@pleey/domain/capabilities';
import { CaptchaAction } from '@pleey/domain/identity';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { CaptchaProofInput } from './types/captcha-proof-input.js';

@Controller('api/identity/captcha')
@AllowAnonymous()
export class CaptchaController {
  constructor(
    @Inject(CaptchaPortProvider) private readonly captcha: CaptchaPort | null,
    @Inject(CapabilitiesProvider) private readonly capabilities: Capabilities,
  ) {}

  @Post(':action/challenge')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  challenge(
    @Param('action', new ParseEnumPipe(CaptchaAction)) action: CaptchaAction,
    @Req() request: NodeRequest,
  ): ReturnType<CaptchaPort['challenge']> {
    this.capabilities.require(Capability.CAPTCHA);
    if (!this.captcha) throw new ServiceUnavailableException();
    return this.captcha.challenge(action, request.ip ?? 'unknown');
  }

  @Post(':action/redeem')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  redeem(
    @Param('action', new ParseEnumPipe(CaptchaAction)) action: CaptchaAction,
    @Body() proof: CaptchaProofInput,
    @Req() request: NodeRequest,
  ): ReturnType<CaptchaPort['redeem']> {
    this.capabilities.require(Capability.CAPTCHA);
    if (!this.captcha) throw new ServiceUnavailableException();
    return this.captcha.redeem(action, proof, request.ip ?? 'unknown');
  }
}
