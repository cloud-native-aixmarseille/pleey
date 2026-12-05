import { Module } from '@nestjs/common';
import { DatabasePartySettingsMapper } from '@pleey/backend-database/mapping';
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
  DrizzleOrganizationMemberRepository,
  DrizzleOrganizationRepository,
  DrizzleProjectRepository,
} from '@pleey/backend-workspaces/infrastructure';
import { SharedServicesModule } from '../shared/shared-services.module.js';

@Module({
  imports: [SharedServicesModule],
  providers: [
    OrganizationAuthorization,
    ProjectIdentifier,
    DrizzleProjectRepository,
    { provide: ProjectRepositoryProvider, useExisting: DrizzleProjectRepository },
    ProjectAccessService,
    OrganizationIdentifier,
    OrganizationMemberIdentifier,
    ThemeIdentifier,
    DatabasePartySettingsMapper,
    DrizzleOrganizationRepository,
    DrizzleOrganizationMemberRepository,
    { provide: OrganizationRepositoryProvider, useExisting: DrizzleOrganizationRepository },
    { provide: OrganizationMemberRepositoryProvider, useExisting: DrizzleOrganizationMemberRepository },
    { provide: OrganizationMembershipPolicyProvider, useValue: new OrganizationMembershipPolicy() },
    OrganizationMembershipAccessService,
  ],
  exports: [
    DrizzleProjectRepository,
    DrizzleOrganizationMemberRepository,
    ProjectRepositoryProvider,
    OrganizationAuthorization,
    ProjectAccessService,
    OrganizationRepositoryProvider,
    OrganizationMemberRepositoryProvider,
    OrganizationMembershipPolicyProvider,
    OrganizationMembershipAccessService,
  ],
})
export class OrganizationAccessModule {}
