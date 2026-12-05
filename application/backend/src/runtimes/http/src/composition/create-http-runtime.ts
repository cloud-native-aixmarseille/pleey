import { ValidationPipe } from '@nestjs/common';
import { NodeAdapter } from '@nestjs/platform-node';
import type { RuntimeDefinition } from '@pleey/backend-bootstrap/contracts';
import { IMPORT_FAILURE_QUEUE, IMPORT_QUEUE } from '@pleey/backend-games/infrastructure';
import { identityJobQueues } from '@pleey/backend-identity/infrastructure';
import { PARTY_RUNTIME_QUEUE } from '@pleey/backend-parties/infrastructure';
import type { AppRuntimeConfiguration } from '../configuration/app-runtime-configuration.token.js';
import { ErrorCodeHttpStatusService } from '../presentation/shared/error-handling/error-code-http-status.service.js';
import { ErrorTranslationService } from '../presentation/shared/error-handling/error-translation-service.js';
import { I18nHttpExceptionFilter } from '../presentation/shared/error-handling/i18n-http-exception-filter.js';
import { configureHttpSecurity } from './configure-http-security.js';
import { HttpRuntimeModule } from './http-runtime-module.js';

export function createHttpRuntime(
  configuration: AppRuntimeConfiguration,
): RuntimeDefinition & { http: NonNullable<RuntimeDefinition['http']> } {
  const adapter = new NodeAdapter({ trustProxy: configuration.server.trustedProxyCidrs });
  const runtimeModule = HttpRuntimeModule.register(configuration);
  return {
    module: runtimeModule,
    jobs: {
      requiredQueues: [
        ...identityJobQueues.map((queue) => queue.name),
        PARTY_RUNTIME_QUEUE,
        IMPORT_QUEUE,
        IMPORT_FAILURE_QUEUE,
      ],
      consume: false,
    },
    http: {
      adapter,
      bodyParser: false,
      port: configuration.server.port,
      configure(app) {
        const appModuleContext = app.select(runtimeModule);
        configureHttpSecurity(app, configuration.identity.authentication.trustedOrigins);
        app.enableCors({ origin: [...configuration.identity.authentication.trustedOrigins], credentials: true });

        const errorCodeHttpStatusService = appModuleContext.get(ErrorCodeHttpStatusService, {
          strict: true,
        });
        const errorTranslationService = appModuleContext.get(ErrorTranslationService, {
          strict: true,
        });
        app.useGlobalFilters(new I18nHttpExceptionFilter(errorTranslationService, errorCodeHttpStatusService));

        app.useGlobalPipes(
          new ValidationPipe({
            whitelist: true,
            forbidNonWhitelisted: true,
            transform: true,
          }),
        );
      },
    },
  };
}
