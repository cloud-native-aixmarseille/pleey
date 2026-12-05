import { Controller, Get, Header } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import {
  GetPublicRuntimeConfigurationUseCase,
  type PublicRuntimeConfiguration,
} from '../../../application/use-cases/get-public-runtime-configuration-use-case.js';

@Controller('api/runtime-config')
@AllowAnonymous()
export class RuntimeConfigurationController {
  constructor(private readonly getConfiguration: GetPublicRuntimeConfigurationUseCase) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get(): PublicRuntimeConfiguration {
    return this.getConfiguration.execute();
  }
}
