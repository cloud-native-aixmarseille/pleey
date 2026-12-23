import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { organizations } from '@pleey/backend-database/schema';
import { ThemeIdentifier } from '@pleey/backend-themes/api';
import { PartySettingsPolicy } from '@pleey/domain/party';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { OrganizationIdentifier } from '../../../application/shared/services/identifiers/organization-identifier.js';
import { Organization, type OrganizationId } from '../../../domain/organizations/entities/organization.js';
import { OrganizationNotFoundError } from '../../../domain/organizations/errors/index.js';
import type { OrganizationRepository } from '../../../domain/organizations/ports/organization.repository.js';

@Injectable()
export class DrizzleOrganizationRepository implements OrganizationRepository {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly organizationIdentifier: OrganizationIdentifier,
    private readonly partySettings: PartySettingsPolicy,
    private readonly themeIdentifier: ThemeIdentifier,
  ) {}

  async create(
    name: string,
    description: string | null,
    defaults: Parameters<OrganizationRepository['create']>[2],
  ): Promise<Organization> {
    const [organization] = await this.database
      .insert(organizations)
      .values({
        name,
        description,
        defaultThemeId: defaults.defaultThemeId,
        defaultPartySettings:
          defaults.defaultPartySettings === null ? null : this.partySettings.copy(defaults.defaultPartySettings),
      })
      .returning();
    return this.toDomain(organization);
  }

  async update(
    id: OrganizationId,
    name: string,
    description: string | null,
    defaults: Parameters<OrganizationRepository['update']>[3],
  ): Promise<Organization> {
    const [organization] = await this.database
      .update(organizations)
      .set({
        name,
        description,
        defaultThemeId: defaults.defaultThemeId,
        defaultPartySettings:
          defaults.defaultPartySettings === null ? null : this.partySettings.copy(defaults.defaultPartySettings),
      })
      .where(and(eq(organizations.id, id), isNull(organizations.deletedAt)))
      .returning();
    if (!organization) throw new OrganizationNotFoundError({ operation: 'drizzle-organization-repository' });
    return this.toDomain(organization);
  }

  async findById(id: OrganizationId): Promise<Organization | null> {
    const [organization] = await this.database
      .select()
      .from(organizations)
      .where(and(eq(organizations.id, id), isNull(organizations.deletedAt)))
      .limit(1);
    return organization ? this.toDomain(organization) : null;
  }

  async findByName(name: string): Promise<Organization | null> {
    const [organization] = await this.database
      .select()
      .from(organizations)
      .where(and(eq(organizations.name, name), isNull(organizations.deletedAt)))
      .limit(1);
    return organization ? this.toDomain(organization) : null;
  }

  async findByIds(ids: OrganizationId[]): Promise<Organization[]> {
    if (ids.length === 0) return [];
    const records = await this.database
      .select()
      .from(organizations)
      .where(and(inArray(organizations.id, ids), isNull(organizations.deletedAt)));
    return records.map((organization) => this.toDomain(organization));
  }

  private toDomain(organization: typeof organizations.$inferSelect): Organization {
    return new Organization(
      this.organizationIdentifier.parse(organization.id),
      organization.name,
      organization.description,
      organization.createdAt,
      organization.updatedAt,
      this.partySettings.normalizeOptional(organization.defaultPartySettings),
      this.themeIdentifier.parse(organization.defaultThemeId),
    );
  }
}
