import { Module } from '@nestjs/common';
import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
import { ThemeIdentifier } from '@pleey/backend-themes/application';
import {
  OrganizationAuthorization,
  OrganizationIdentifier,
  OrganizationMemberIdentifier,
  OrganizationMembershipAccessService,
  ProjectAccessService,
  ProjectIdentifier,
} from '@pleey/backend-workspaces/application';
import {
  OrganizationMemberRepositoryProvider,
  OrganizationMembershipPolicy,
  OrganizationMembershipPolicyProvider,
  OrganizationRepositoryProvider,
  ProjectRepositoryProvider,
} from '@pleey/backend-workspaces/domain';
import {
  PrismaOrganizationMemberRepository,
  PrismaOrganizationRepository,
  PrismaProjectRepository,
} from '@pleey/backend-workspaces/infrastructure';
import { DatabaseModule } from '../database/database-module.js';
import { SharedServicesModule } from '../shared/shared-services.module.js';

@Module({
  imports: [DatabaseModule, SharedServicesModule],
  providers: [
    OrganizationAuthorization,
    ProjectIdentifier,
    PrismaProjectRepository,
    { provide: ProjectRepositoryProvider, useExisting: PrismaProjectRepository },
    ProjectAccessService,
    OrganizationIdentifier,
    OrganizationMemberIdentifier,
    ThemeIdentifier,
    PrismaPartySettingsMapper,
    PrismaOrganizationRepository,
    PrismaOrganizationMemberRepository,
    { provide: OrganizationRepositoryProvider, useExisting: PrismaOrganizationRepository },
    { provide: OrganizationMemberRepositoryProvider, useExisting: PrismaOrganizationMemberRepository },
    { provide: OrganizationMembershipPolicyProvider, useValue: new OrganizationMembershipPolicy() },
    OrganizationMembershipAccessService,
  ],
  exports: [
    OrganizationAuthorization,
    ProjectAccessService,
    OrganizationRepositoryProvider,
    OrganizationMemberRepositoryProvider,
    OrganizationMembershipPolicyProvider,
    OrganizationMembershipAccessService,
  ],
})
export class OrganizationAccessModule {}
