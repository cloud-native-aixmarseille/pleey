import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import type { OrganizationId } from '@pleey/domain/organization';
import { vi } from 'vitest';

class TestOrganizationIdentifier extends UuidV7IdentifierParser<OrganizationId> {
  constructor() {
    super('OrganizationId');
  }
}

import { type PrismaService } from '@pleey/backend-database/runtime';
import { ThemeAssetIdentifier } from '../../application/services/theme-asset-identifier.js';
import { ThemeDocumentValidator } from '../../application/services/theme-document-validator.js';
import { ThemeIdentifier } from '../../application/services/theme-identifier.js';
import { ThemeDocumentNormalizer } from '../../domain/services/theme-document-normalizer.js';
import { PrismaThemeRepository } from '../../infrastructure/prisma-theme-repository.js';
export class PrismaThemeRepositoryFixtureFactory {
  create() {
    const prisma = {
      theme: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]), update: vi.fn() },
      $transaction: vi.fn((operations: readonly Promise<unknown>[]) => Promise.all(operations)),
    };
    const repository = new PrismaThemeRepository(
      prisma as unknown as PrismaService,
      new PaginationQueryNormalizer(),
      new ThemeIdentifier(),
      new TestOrganizationIdentifier(),
      new ThemeAssetIdentifier(),
      new ThemeDocumentValidator(new ThemeDocumentNormalizer()),
    );
    return { prisma, repository };
  }
}
