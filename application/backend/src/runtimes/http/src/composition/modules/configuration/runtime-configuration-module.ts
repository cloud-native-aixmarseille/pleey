import { Module } from '@nestjs/common';
import { GetPublicRuntimeConfigurationUseCase } from '../../../application/use-cases/get-public-runtime-configuration-use-case.js';
import {
  APP_RUNTIME_CONFIGURATION,
  type AppRuntimeConfiguration,
} from '../../../configuration/app-runtime-configuration.token.js';
import { RuntimeConfigurationController } from '../../../presentation/configuration/http/runtime-configuration-controller.js';

@Module({
  controllers: [RuntimeConfigurationController],
  providers: [
    {
      provide: GetPublicRuntimeConfigurationUseCase,
      useFactory: (configuration: AppRuntimeConfiguration) =>
        new GetPublicRuntimeConfigurationUseCase({
          contractVersion: 1,
          appVersion: configuration.applicationVersion,
          feedbackUrl: configuration.feedbackUrl,
          capabilities: configuration.capabilities,
        }),
      inject: [APP_RUNTIME_CONFIGURATION],
    },
  ],
})
export class RuntimeConfigurationModule {}
