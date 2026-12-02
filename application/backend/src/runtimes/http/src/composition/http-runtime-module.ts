import * as path from 'node:path';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { type DynamicModule, Inject, MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { JwtSessionAuthenticator } from '@pleey/backend-identity/infrastructure';
import { THEME_ASSET_MAX_FILE_SIZE_BYTES } from '@pleey/backend-themes/domain';
import { GraphQLUpload, graphqlUploadExpress } from 'graphql-upload-minimal';
import { AcceptLanguageResolver, I18nJsonLoader, I18nModule, QueryResolver } from 'nestjs-i18n';
import { AppConfigModule } from '../configuration/app-config.module.js';
import { type AppRuntimeConfiguration } from '../configuration/app-runtime-configuration.token.js';
import { APP_SERVER_CONFIG, type AppServerConfig } from '../configuration/app-server-config.token.js';
import { GameErrorHttpStatusService } from '../presentation/game/shared/error-handling/game-error-http-status.service.js';
import { GameErrorTranslationService } from '../presentation/game/shared/error-handling/game-error-translation.service.js';
import { PredictionErrorHttpStatusService } from '../presentation/game/types/prediction/shared/error-handling/prediction-error-http-status.service.js';
import { PredictionErrorTranslationService } from '../presentation/game/types/prediction/shared/error-handling/prediction-error-translation.service.js';
import { QuizErrorHttpStatusService } from '../presentation/game/types/quiz/shared/error-handling/quiz-error-http-status.service.js';
import { QuizErrorTranslationService } from '../presentation/game/types/quiz/shared/error-handling/quiz-error-translation.service.js';
import { PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES_TOKEN } from '../presentation/game/types/shared/graphql/playable-content-upload.constants.js';
import { IdentityErrorHttpStatusService } from '../presentation/identity/shared/error-handling/identity-error-http-status.service.js';
import { IdentityErrorTranslationService } from '../presentation/identity/shared/error-handling/identity-error-translation.service.js';
import { MediaErrorHttpStatusService } from '../presentation/media/shared/error-handling/media-error-http-status.service.js';
import { MediaErrorTranslationService } from '../presentation/media/shared/error-handling/media-error-translation.service.js';
import { OrganizationErrorHttpStatusService } from '../presentation/organization/shared/error-handling/organization-error-http-status.service.js';
import { OrganizationErrorTranslationService } from '../presentation/organization/shared/error-handling/organization-error-translation.service.js';
import { ProjectErrorHttpStatusService } from '../presentation/project/shared/error-handling/project-error-http-status.service.js';
import { ProjectErrorTranslationService } from '../presentation/project/shared/error-handling/project-error-translation.service.js';
import { ErrorCodeHttpStatusService } from '../presentation/shared/error-handling/error-code-http-status.service.js';
import { ERROR_CODE_HTTP_STATUS_RESOLVERS } from '../presentation/shared/error-handling/error-code-http-status-resolvers.token.js';
import { ERROR_CODE_TRANSLATORS } from '../presentation/shared/error-handling/error-code-translators.token.js';
import { ErrorTranslationService } from '../presentation/shared/error-handling/error-translation-service.js';
import { ThemeErrorHttpStatusService } from '../presentation/theme/error-handling/theme-error-http-status.service.js';
import { ThemeErrorTranslationService } from '../presentation/theme/error-handling/theme-error-translation.service.js';
import { RuntimeConfigurationModule } from './modules/configuration/runtime-configuration-module.js';
import { GameModule } from './modules/game/game-module.js';
import { PredictionModule } from './modules/game/types/prediction-module.js';
import { QuizModule } from './modules/game/types/quiz-module.js';
import { HealthModule } from './modules/health/health-module.js';
import { IdentityModule } from './modules/identity/identity-module.js';
import { OrganizationModule } from './modules/organization/organization-module.js';
import { ThemeModule } from './modules/theme/theme-module.js';

function parseAuthorizationHeader(connectionParams?: Record<string, unknown>): string | null {
  const authorizationValue = connectionParams?.authorization;

  if (authorizationValue === undefined) return null;
  if (typeof authorizationValue !== 'string') throw new Error('Unauthorized');

  const [scheme, token, extra] = authorizationValue.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token || extra !== undefined) {
    throw new Error('Unauthorized');
  }

  return token;
}

@Module({
  imports: [
    ThemeModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [IdentityModule],
      useFactory: (serverConfig: AppServerConfig, sessions: JwtSessionAuthenticator) => {
        return {
          autoSchemaFile: serverConfig.graphqlSchemaOutputPath ?? true,
          sortSchema: true,
          graphiql: serverConfig.graphiqlEnabled,
          introspection: serverConfig.graphqlIntrospectionEnabled,
          resolvers: {
            Upload: GraphQLUpload,
          },
          subscriptions: {
            'graphql-ws': {
              onConnect: async (context) => {
                const connectionParams =
                  context.connectionParams && typeof context.connectionParams === 'object'
                    ? (context.connectionParams as Record<string, unknown>)
                    : undefined;

                const token = parseAuthorizationHeader(connectionParams);

                if (!token) {
                  return true;
                }

                const payload = await sessions.authenticate(token);
                const extra = context.extra;
                if (extra && typeof extra === 'object') {
                  (extra as Record<string, unknown>).user = payload;
                  (extra as Record<string, unknown>).authorization = `Bearer ${token}`;
                }

                return true;
              },
            },
          },
          context: ({ req, extra }: { req?: unknown; extra?: Record<string, unknown> }) => ({
            req: req ?? { headers: { authorization: extra?.authorization } },
            user: extra?.user ?? null,
          }),
        };
      },
      inject: [APP_SERVER_CONFIG, JwtSessionAuthenticator],
    }),
    I18nModule.forRootAsync({
      imports: [],
      useFactory: (serverConfig: AppServerConfig) => ({
        fallbackLanguage: 'en',
        loader: I18nJsonLoader,
        loaderOptions: {
          path: path.dirname(path.dirname(require.resolve('@pleey/backend-http/i18n/en/auth.json'))),
          watch: serverConfig.i18nWatchEnabled,
        },
        resolvers: [{ use: QueryResolver, options: ['lang'] }, AcceptLanguageResolver],
      }),
      inject: [APP_SERVER_CONFIG],
    }),
    HealthModule,
    RuntimeConfigurationModule,
    IdentityModule,
    OrganizationModule,
    QuizModule,
    GameModule,
    PredictionModule,
  ],
  controllers: [],
  providers: [
    IdentityErrorHttpStatusService,
    IdentityErrorTranslationService,
    GameErrorHttpStatusService,
    GameErrorTranslationService,
    OrganizationErrorHttpStatusService,
    OrganizationErrorTranslationService,
    PredictionErrorHttpStatusService,
    PredictionErrorTranslationService,
    ProjectErrorHttpStatusService,
    ThemeErrorHttpStatusService,
    ProjectErrorTranslationService,
    ThemeErrorTranslationService,
    QuizErrorHttpStatusService,
    MediaErrorHttpStatusService,
    QuizErrorTranslationService,
    MediaErrorTranslationService,
    {
      provide: ERROR_CODE_TRANSLATORS,
      useFactory: (
        identityErrorTranslationService: IdentityErrorTranslationService,
        gameErrorTranslationService: GameErrorTranslationService,
        organizationErrorTranslationService: OrganizationErrorTranslationService,
        predictionErrorTranslationService: PredictionErrorTranslationService,
        projectErrorTranslationService: ProjectErrorTranslationService,
        themeErrorTranslationService: ThemeErrorTranslationService,
        quizErrorTranslationService: QuizErrorTranslationService,
        mediaErrorTranslationService: MediaErrorTranslationService,
      ) => [
        identityErrorTranslationService,
        quizErrorTranslationService,
        mediaErrorTranslationService,
        gameErrorTranslationService,
        organizationErrorTranslationService,
        predictionErrorTranslationService,
        projectErrorTranslationService,
        themeErrorTranslationService,
      ],
      inject: [
        IdentityErrorTranslationService,
        GameErrorTranslationService,
        OrganizationErrorTranslationService,
        PredictionErrorTranslationService,
        ProjectErrorTranslationService,
        ThemeErrorTranslationService,
        QuizErrorTranslationService,
        MediaErrorTranslationService,
      ],
    },
    {
      provide: ERROR_CODE_HTTP_STATUS_RESOLVERS,
      useFactory: (
        identityErrorHttpStatusService: IdentityErrorHttpStatusService,
        gameErrorHttpStatusService: GameErrorHttpStatusService,
        organizationErrorHttpStatusService: OrganizationErrorHttpStatusService,
        predictionErrorHttpStatusService: PredictionErrorHttpStatusService,
        projectErrorHttpStatusService: ProjectErrorHttpStatusService,
        themeErrorHttpStatusService: ThemeErrorHttpStatusService,
        quizErrorHttpStatusService: QuizErrorHttpStatusService,
        mediaErrorHttpStatusService: MediaErrorHttpStatusService,
      ) => [
        identityErrorHttpStatusService,
        quizErrorHttpStatusService,
        mediaErrorHttpStatusService,
        gameErrorHttpStatusService,
        organizationErrorHttpStatusService,
        predictionErrorHttpStatusService,
        projectErrorHttpStatusService,
        themeErrorHttpStatusService,
      ],
      inject: [
        IdentityErrorHttpStatusService,
        GameErrorHttpStatusService,
        OrganizationErrorHttpStatusService,
        PredictionErrorHttpStatusService,
        ProjectErrorHttpStatusService,
        ThemeErrorHttpStatusService,
        QuizErrorHttpStatusService,
        MediaErrorHttpStatusService,
      ],
    },
    ErrorCodeHttpStatusService,
    ErrorTranslationService,
  ],
})
export class HttpRuntimeModule implements NestModule {
  static register(configuration: AppRuntimeConfiguration): DynamicModule {
    return {
      module: HttpRuntimeModule,
      imports: [AppConfigModule.register(configuration)],
    };
  }

  constructor(
    @Inject(PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES_TOKEN)
    private readonly playableContentImportMaxFileSizeBytes: number,
  ) {}

  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(
        graphqlUploadExpress({
          maxFileSize: Math.max(this.playableContentImportMaxFileSizeBytes, THEME_ASSET_MAX_FILE_SIZE_BYTES),
          maxFiles: 1,
        }),
      )
      .forRoutes('graphql');
  }
}
