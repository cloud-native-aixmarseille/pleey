import { type DynamicModule, Module } from '@nestjs/common';
import { QuizQuestionIdentifier } from '@pleey/backend-games/application';
import { GetMediaProcessingUseCase, MediaFiles, SubmitMediaProcessingUseCase } from '@pleey/backend-media/application';
import { MediaAccessIssuer } from '@pleey/backend-media/domain';
import {
  DrizzleMediaAccessIssuer,
  DrizzleMediaAssetLifecycle,
  MEDIA_ACCESS_TTL_SECONDS,
  MediaProcessingPersistenceModule,
  StoredMediaFiles,
} from '@pleey/backend-media/infrastructure';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { OrganizationIdentifier } from '@pleey/backend-workspaces/api';
import { WorkspaceMediaPermissionsModule } from '@pleey/backend-workspaces/infrastructure';
import { Capability, CapabilityErrorCode } from '@pleey/domain/capabilities';
import { MediaDeliveryUrls } from '@pleey/domain/media';
import type { AppRuntimeConfiguration } from '../../../configuration/app-runtime-configuration.token.js';
import { MediaProcessingResolver } from '../../../presentation/media/graphql/media-processing-resolver.js';
import { MediaProcessingUploadReader } from '../../../presentation/media/graphql/media-processing-upload-reader.js';
import { SharedServicesModule } from '../shared/shared-services.module.js';

@Module({})
export class MediaModule {
  static register(configuration: AppRuntimeConfiguration): DynamicModule {
    const unavailable = async (): Promise<never> => {
      throw createDomainError(
        { code: CapabilityErrorCode.DISABLED, messageKey: 'shared.errors.capabilityDisabled' },
        { capability: 'media' },
      );
    };
    return {
      module: MediaModule,
      global: true,
      imports: [SharedServicesModule, MediaProcessingPersistenceModule.register([WorkspaceMediaPermissionsModule])],
      providers: [
        GetMediaProcessingUseCase,
        SubmitMediaProcessingUseCase,
        QuizQuestionIdentifier,
        OrganizationIdentifier,
        MediaProcessingResolver,
        MediaProcessingUploadReader,
        DrizzleMediaAssetLifecycle,
        ...(configuration.capabilities[Capability.MEDIA]
          ? [
              { provide: MEDIA_ACCESS_TTL_SECONDS, useValue: configuration.mediaAccessTtlSeconds },
              MediaDeliveryUrls,
              DrizzleMediaAccessIssuer,
              StoredMediaFiles,
              { provide: MediaFiles, useExisting: StoredMediaFiles },
              { provide: MediaAccessIssuer, useExisting: DrizzleMediaAccessIssuer },
            ]
          : [
              { provide: MediaAccessIssuer, useValue: { issue: unavailable } },
              { provide: MediaFiles, useValue: { open: unavailable } },
            ]),
      ],
      exports: [DrizzleMediaAssetLifecycle, MediaAccessIssuer, MediaFiles],
    };
  }
}
