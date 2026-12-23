import * as path from 'node:path';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { type DynamicModule, Inject, MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { GraphQLModule } from '@nestjs/graphql';
import { type Database, getDrizzleToken } from '@pleey/backend-database/runtime';
import { FileStorageModule } from '@pleey/backend-file-storage/infrastructure';
import {
  DefaultWorkspaceProvisioningProvider,
  type ParticipationIdentityTransfer,
  ParticipationIdentityTransferProvider,
} from '@pleey/backend-identity/application';
import { AccountAccessPolicy } from '@pleey/backend-identity/contracts';
import { AuthenticationModule } from '@pleey/backend-identity/infrastructure';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import { PgBossPartyIdentityDelivery } from '@pleey/backend-parties/infrastructure';
import { THEME_ASSET_MAX_FILE_SIZE_BYTES } from '@pleey/backend-themes/domain';
import { DefaultWorkspacePolicy } from '@pleey/backend-workspaces/api';
import { DefaultWorkspaceService } from '@pleey/backend-workspaces/application';
import { DrizzleDefaultWorkspacePersistence } from '@pleey/backend-workspaces/infrastructure';
import { AuthGuard } from '@thallesp/nestjs-better-auth';
import { GraphQLUpload, graphqlUploadExpress } from 'graphql-upload-minimal';
import { AcceptLanguageResolver, I18nJsonLoader, I18nModule, QueryResolver } from 'nestjs-i18n';
import { AppConfigModule } from '../configuration/app-config.module.js';
import { type AppRuntimeConfiguration } from '../configuration/app-runtime-configuration.token.js';
import { APP_SERVER_CONFIG, type AppServerConfig } from '../configuration/app-server-config.token.js';
import { RateLimitedAuthenticationGuard } from '../infrastructure/limits/rate-limited-authentication-guard.js';
import { ImportErrorHttpStatusService } from '../presentation/game/imports/graphql/import-error-http-status.service.js';
import { ImportErrorTranslationService } from '../presentation/game/imports/graphql/import-error-translation.service.js';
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
import { ImportSubmissionModule } from './modules/game/imports/import-submission-module.js';
import { PredictionModule } from './modules/game/types/prediction-module.js';
import { QuizModule } from './modules/game/types/quiz-module.js';
import { HealthModule } from './modules/health/health-module.js';
import { IdentityModule } from './modules/identity/identity-module.js';
import { MediaDeliveryModule } from './modules/media/media-delivery-module.js';
import { MediaModule } from './modules/media/media-module.js';
import { OrganizationModule } from './modules/organization/organization-module.js';
import { ThemeModule } from './modules/theme/theme-module.js';

@Module({
  imports: [
    ThemeModule,
    MediaDeliveryModule,
    ImportSubmissionModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [IdentityModule],
      useFactory: (serverConfig: AppServerConfig) => {
        return {
          autoSchemaFile: serverConfig.graphqlSchemaOutputPath ?? true,
          sortSchema: true,
          graphiql: serverConfig.graphiqlEnabled,
          introspection: serverConfig.graphqlIntrospectionEnabled,
          resolvers: {
            Upload: GraphQLUpload,
          },
          includeStacktraceInErrorResponses: false,
          context: ({ req, res }: { req: unknown; res: unknown }) => ({ req, res }),
        };
      },
      inject: [APP_SERVER_CONFIG],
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
    AuthGuard,
    { provide: APP_GUARD, useClass: RateLimitedAuthenticationGuard },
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
    ImportErrorHttpStatusService,
    QuizErrorTranslationService,
    MediaErrorTranslationService,
    ImportErrorTranslationService,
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
        importErrorTranslationService: ImportErrorTranslationService,
      ) => [
        identityErrorTranslationService,
        quizErrorTranslationService,
        mediaErrorTranslationService,
        importErrorTranslationService,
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
        ImportErrorTranslationService,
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
        importErrorHttpStatusService: ImportErrorHttpStatusService,
      ) => [
        identityErrorHttpStatusService,
        quizErrorHttpStatusService,
        mediaErrorHttpStatusService,
        importErrorHttpStatusService,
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
        ImportErrorHttpStatusService,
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
      imports: [
        AppConfigModule.register(configuration),
        FileStorageModule.register(configuration.fileStorage),
        MediaModule.register(configuration),
        AuthenticationModule.register(configuration.identity, {
          providers: [
            {
              provide: DefaultWorkspaceProvisioningProvider,
              inject: [getDrizzleToken()],
              useFactory: (database: Database) =>
                new DefaultWorkspaceService(
                  new DrizzleDefaultWorkspacePersistence(database, new AccountAccessPolicy()),
                  new DefaultWorkspacePolicy(),
                ),
            },
            {
              provide: ParticipationIdentityTransferProvider,
              inject: [PgBoss],
              useFactory: (jobs: PgBoss): ParticipationIdentityTransfer => {
                const delivery = new PgBossPartyIdentityDelivery(jobs);
                return { execute: (operation, signal) => delivery.transfer(operation, signal) };
              },
            },
          ],
        }),
      ],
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
