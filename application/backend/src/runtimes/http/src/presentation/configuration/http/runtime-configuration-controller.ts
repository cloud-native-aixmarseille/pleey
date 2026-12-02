import { Controller, Get, Header } from '@nestjs/common';
import {
  GetPublicRuntimeConfigurationUseCase,
  type PublicRuntimeConfiguration,
} from '../../../application/use-cases/get-public-runtime-configuration-use-case.js';

@Controller('api/runtime-config')
export class RuntimeConfigurationController {
  constructor(private readonly getConfiguration: GetPublicRuntimeConfigurationUseCase) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get(): PublicRuntimeConfiguration {
    return this.getConfiguration.execute();
  }
}
