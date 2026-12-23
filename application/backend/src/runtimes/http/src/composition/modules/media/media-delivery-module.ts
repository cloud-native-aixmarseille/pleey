import { Module } from '@nestjs/common';
import { GetQuizQuestionMediaAccessUseCase } from '@pleey/backend-games/application';
import { GetMediaDeliveryUseCase, MediaReadAccess, type MediaReadRequest } from '@pleey/backend-media/application';
import { AuthorizePartyMediaUseCase, PartyMediaAccessReader } from '@pleey/backend-parties/application';
import { PartyVisibilityPolicy } from '@pleey/backend-parties/domain';
import { DrizzlePartyMediaAccessReader, DrizzlePartyThemeAccess } from '@pleey/backend-parties/infrastructure';
import {
  AuthorizeThemeAssetUseCase,
  ThemeAssetAccessReader,
  ThemePartyAssetAccess,
} from '@pleey/backend-themes/application';
import { DrizzleThemeAssetAccessReader } from '@pleey/backend-themes/infrastructure';
import { MediaDeliveryScope } from '@pleey/domain/media';
import { MediaController } from '../../../presentation/media/http/media-controller.js';
import { MediaHttpResponse } from '../../../presentation/media/http/media-http-response.js';
import { QuizModule } from '../game/types/quiz-module.js';

@Module({
  imports: [QuizModule],
  controllers: [MediaController],
  providers: [
    DrizzlePartyMediaAccessReader,
    { provide: PartyMediaAccessReader, useExisting: DrizzlePartyMediaAccessReader },
    PartyVisibilityPolicy,
    AuthorizePartyMediaUseCase,
    DrizzlePartyThemeAccess,
    { provide: ThemePartyAssetAccess, useExisting: DrizzlePartyThemeAccess },
    DrizzleThemeAssetAccessReader,
    { provide: ThemeAssetAccessReader, useExisting: DrizzleThemeAssetAccessReader },
    AuthorizeThemeAssetUseCase,
    {
      provide: MediaReadAccess,
      inject: [GetQuizQuestionMediaAccessUseCase, AuthorizePartyMediaUseCase, AuthorizeThemeAssetUseCase],
      useFactory: (
        questions: GetQuizQuestionMediaAccessUseCase,
        parties: AuthorizePartyMediaUseCase,
        themes: AuthorizeThemeAssetUseCase,
      ): MediaReadAccess => ({
        authorize: async (request: MediaReadRequest) => {
          if (request.scope === MediaDeliveryScope.THEME) await themes.execute(request.assetId, request.userId);
          else if (request.partyId) await parties.execute(request.partyId, request.assetId, request.userId);
          else await questions.execute(request.assetId, request.userId);
        },
      }),
    },
    GetMediaDeliveryUseCase,
    MediaHttpResponse,
  ],
})
export class MediaDeliveryModule {}
