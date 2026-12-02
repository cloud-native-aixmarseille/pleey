import type { PartySettings } from '@pleey/domain/party';
import type { ThemeId } from '@pleey/domain/theme';
import type { Organization, OrganizationId } from '../entities/organization.js';

/**
 * Organization Repository Interface
 * Defines the contract for organization data access
 */
export interface OrganizationRepository {
  create(
    name: string,
    description: string | null,
    defaults: {
      readonly defaultPartySettings: PartySettings | null;
      readonly defaultThemeId?: ThemeId | null;
    },
  ): Promise<Organization>;
  update(
    id: OrganizationId,
    name: string,
    description: string | null,
    defaults: {
      readonly defaultPartySettings: PartySettings | null;
      readonly defaultThemeId?: ThemeId | null;
    },
  ): Promise<Organization>;
  findById(id: OrganizationId): Promise<Organization | null>;
  findByIds(ids: OrganizationId[]): Promise<Organization[]>;
  findByName(name: string): Promise<Organization | null>;
}

/**
 * Provider token for dependency injection
 */
export const OrganizationRepositoryProvider = Symbol('OrganizationRepository');
