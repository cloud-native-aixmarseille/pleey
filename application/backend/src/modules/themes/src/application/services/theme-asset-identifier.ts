import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { ThemeAssetId } from '../../domain/entities/managed-theme.js';
@Injectable()
export class ThemeAssetIdentifier extends UuidV7IdentifierParser<ThemeAssetId> {
  constructor() {
    super('ThemeAssetId');
  }
}
