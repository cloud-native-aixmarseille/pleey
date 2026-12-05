import type { Database } from '@pleey/backend-database/runtime';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import type { OrganizationId } from '@pleey/domain/organization';
import { ThemeAssetIdentifier } from '../../application/services/theme-asset-identifier.js';
import { ThemeDocumentValidator } from '../../application/services/theme-document-validator.js';
import { ThemeIdentifier } from '../../application/services/theme-identifier.js';
import { ThemeDocumentNormalizer } from '../../domain/services/theme-document-normalizer.js';
import { DrizzleThemeRepository } from '../../infrastructure/drizzle-theme-repository.js';

class TestOrganizationIdentifier extends UuidV7IdentifierParser<OrganizationId> {
  constructor() {
    super('OrganizationId');
  }
}

export class ThemePersistenceFixture {
  readonly repository: DrizzleThemeRepository;
  readonly organizationIdentifier = new TestOrganizationIdentifier();
  private constructor(
    private readonly native: NativeDatabaseFixture,
    readonly database: Database,
  ) {
    this.repository = new DrizzleThemeRepository(
      database,
      new PaginationQueryNormalizer(),
      new ThemeIdentifier(),
      this.organizationIdentifier,
      new ThemeAssetIdentifier(),
      new ThemeDocumentValidator(new ThemeDocumentNormalizer()),
    );
  }
  static async open(serverUrl?: string): Promise<ThemePersistenceFixture> {
    const native = new NativeDatabaseFixture();
    return new ThemePersistenceFixture(native, await native.open(serverUrl));
  }
  close(): Promise<void> {
    return this.native.close();
  }
}
