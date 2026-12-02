import { ValidationPipe } from '@nestjs/common';
import { ExpressAdapter } from '@nestjs/platform-express';
import type { RuntimeDefinition } from '@pleey/backend-bootstrap/contracts';
import type { AppRuntimeConfiguration } from '../configuration/app-runtime-configuration.token.js';
import { APP_SERVER_CONFIG, type AppServerConfig } from '../configuration/app-server-config.token.js';
import { ConfiguredIoAdapter } from '../configuration/configured-io-adapter.js';
import { GAME_SOCKET_CORS_OPTIONS } from '../configuration/game-socket-cors-options.token.js';
import { ErrorCodeHttpStatusService } from '../presentation/shared/error-handling/error-code-http-status.service.js';
import { ErrorTranslationService } from '../presentation/shared/error-handling/error-translation-service.js';
import { I18nHttpExceptionFilter } from '../presentation/shared/error-handling/i18n-http-exception-filter.js';
import { HttpRuntimeModule } from './http-runtime-module.js';

export function createHttpRuntime(configuration: AppRuntimeConfiguration): RuntimeDefinition {
  const adapter = new ExpressAdapter();
  const runtimeModule = HttpRuntimeModule.register(configuration);
  return {
    module: runtimeModule,
    http: {
      adapter,
      port: configuration.server.port,
      configure(app) {
        const appModuleContext = app.select(runtimeModule);
        const serverConfig = app.get<AppServerConfig>(APP_SERVER_CONFIG);
        const socketCorsOptions = app.get(GAME_SOCKET_CORS_OPTIONS);

        adapter.set('trust proxy', serverConfig.trustedProxyCidrs);
        app.enableCors();
        app.useWebSocketAdapter(new ConfiguredIoAdapter(app, socketCorsOptions));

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
