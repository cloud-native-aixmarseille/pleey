import { Injectable } from '@nestjs/common';
import { Prisma, type Organization as PrismaOrganization } from '@pleey/backend-database/client';
import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
import { PrismaService } from '@pleey/backend-database/runtime';
import { ThemeIdentifier } from '@pleey/backend-themes/api';
import type { ThemeId } from '@pleey/domain/theme';
import { OrganizationIdentifier } from '../../../application/shared/services/identifiers/organization-identifier.js';
import { Organization, type OrganizationId } from '../../../domain/organizations/entities/organization.js';
import type { OrganizationRepository } from '../../../domain/organizations/ports/organization.repository.js';

@Injectable()
export class PrismaOrganizationRepository implements OrganizationRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly organizationIdentifier: OrganizationIdentifier,
    private readonly partySettingsMapper: PrismaPartySettingsMapper,
    private readonly themeIdentifier: ThemeIdentifier,
  ) {}

  async create(
    name: string,
    description: string | null,
    defaults: {
      readonly defaultPartySettings: Parameters<PrismaPartySettingsMapper['toPersistedPartySettings']>[0] | null;
      readonly defaultThemeId?: ThemeId | null;
    },
  ): Promise<Organization> {
    const organization = await this.prisma.organization.create({
      data: {
        ...(defaults.defaultThemeId === undefined ? {} : { defaultThemeId: defaults.defaultThemeId }),
        defaultPartySettings:
          defaults.defaultPartySettings === null
            ? Prisma.DbNull
            : this.partySettingsMapper.toPersistedPartySettings(defaults.defaultPartySettings),
        name,
        description,
      },
    });

    return this.toDomain(organization);
  }

  async update(
    id: OrganizationId,
    name: string,
    description: string | null,
    defaults: {
      readonly defaultPartySettings: Parameters<PrismaPartySettingsMapper['toPersistedPartySettings']>[0] | null;
      readonly defaultThemeId?: ThemeId | null;
    },
  ): Promise<Organization> {
    const organization = await this.prisma.organization.update({
      where: { id },
      data: {
        ...(defaults.defaultThemeId === undefined ? {} : { defaultThemeId: defaults.defaultThemeId }),
        defaultPartySettings:
          defaults.defaultPartySettings === null
            ? Prisma.DbNull
            : this.partySettingsMapper.toPersistedPartySettings(defaults.defaultPartySettings),
        name,
        description,
      },
    });

    return this.toDomain(organization);
  }

  async findById(id: OrganizationId): Promise<Organization | null> {
    const organization = await this.prisma.organization.findFirst({
      where: {
        id,
        deletedAt: null,
      },
    });

    if (!organization) {
      return null;
    }

    return this.toDomain(organization);
  }

  async findByName(name: string): Promise<Organization | null> {
    const organization = await this.prisma.organization.findFirst({
      where: {
        name,
        deletedAt: null,
      },
    });

    if (!organization) {
      return null;
    }

    return this.toDomain(organization);
  }

  async findByIds(ids: OrganizationId[]): Promise<Organization[]> {
    const organizations = await this.prisma.organization.findMany({
      where: {
        id: {
          in: ids,
        },
        deletedAt: null,
      },
    });

    return organizations.map((organization) => this.toDomain(organization));
  }

  private toDomain(organization: PrismaOrganization): Organization {
    return new Organization(
      this.organizationIdentifier.parse(organization.id),
      organization.name,
      organization.description,
      organization.createdAt,
      organization.updatedAt,
      this.partySettingsMapper.toOptionalPartySettings(organization.defaultPartySettings),
      this.themeIdentifier.parse(organization.defaultThemeId),
    );
  }
}
