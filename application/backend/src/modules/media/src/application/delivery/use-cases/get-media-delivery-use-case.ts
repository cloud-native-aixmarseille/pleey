import { Inject, Injectable } from '@nestjs/common';
import { type Capabilities, CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import type { FileReadOperation } from '@pleey/backend-file-storage/contracts';
import { Capability } from '@pleey/domain/capabilities';
import { MediaFiles, MediaReadAccess, type MediaReadRequest } from '../media-delivery.js';

@Injectable()
export class GetMediaDeliveryUseCase {
  constructor(
    @Inject(CapabilitiesProvider) private readonly capabilities: Capabilities,
    @Inject(MediaReadAccess) private readonly access: MediaReadAccess,
    @Inject(MediaFiles) private readonly files: MediaFiles,
  ) {}
  async execute(request: MediaReadRequest, operation: FileReadOperation) {
    this.capabilities.require(Capability.MEDIA);
    await this.access.authorize(request);
    return this.files.open(request.assetId, operation);
  }
}
