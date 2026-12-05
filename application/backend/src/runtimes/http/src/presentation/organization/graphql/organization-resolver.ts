import { UnauthorizedException, UseGuards } from '@nestjs/common';
import { Args, Context, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import {
  AddMemberToOrganizationUseCase,
  CreateOrganizationUseCase,
  GetOrganizationDashboardUseCase,
  ListOrganizationMembersUseCase,
  ListUserOrganizationsUseCase,
  OrganizationIdentifier,
  OrganizationMemberIdentifier,
  RemoveMemberFromOrganizationUseCase,
  UpdateOrganizationMemberRoleUseCase,
  UpdateOrganizationUseCase,
} from '@pleey/backend-workspaces/application';
import { IdentityErrorCode } from '@pleey/domain/errors';
import { type UserId } from '@pleey/domain/identity';
import { OrganizationRole } from '@pleey/domain/organization';
import { DEFAULT_PARTY_SETTINGS, type PartySettings } from '@pleey/domain/party';
import { RegisteredAccountGuard } from '../../identity/shared/guards/registered-account-guard.js';
import { AddOrganizationMemberInput } from './types/add-organization-member-input.js';
import { CreateOrganizationInput } from './types/create-organization-input.js';
import { ListOrganizationsInput } from './types/list-organizations-input.js';
import { OrganizationDashboardType } from './types/organization-dashboard-type.js';
import { OrganizationListType } from './types/organization-list-type.js';
import { OrganizationMemberListType } from './types/organization-member-list-type.js';
import { OrganizationMemberType } from './types/organization-member-type.js';
import { OrganizationMembersInput } from './types/organization-members-input.js';
import { OrganizationType } from './types/organization-type.js';
import { UpdateOrganizationInput } from './types/update-organization-input.js';
import { UpdateOrganizationMemberRoleInput } from './types/update-organization-member-role-input.js';

type GraphqlAuthContext = {
  req?: {
    user?: {
      id: UserId;
    };
  };
  user?: {
    id: UserId;
  };
};

@Resolver()
export class OrganizationResolver {
  constructor(
    private readonly createOrganizationUseCase: CreateOrganizationUseCase,
    private readonly updateOrganizationUseCase: UpdateOrganizationUseCase,
    private readonly listUserOrganizationsUseCase: ListUserOrganizationsUseCase,
    private readonly listOrganizationMembersUseCase: ListOrganizationMembersUseCase,
    private readonly addMemberToOrganizationUseCase: AddMemberToOrganizationUseCase,
    private readonly removeMemberFromOrganizationUseCase: RemoveMemberFromOrganizationUseCase,
    private readonly updateOrganizationMemberRoleUseCase: UpdateOrganizationMemberRoleUseCase,
    private readonly getOrganizationDashboardUseCase: GetOrganizationDashboardUseCase,
    private readonly organizationIdentifier: OrganizationIdentifier,
    private readonly organizationMemberIdentifier: OrganizationMemberIdentifier,
  ) {}

  @Mutation(() => OrganizationType)
  @UseGuards(RegisteredAccountGuard)
  async createOrganization(
    @Args('input') input: CreateOrganizationInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<OrganizationType> {
    const userId = this.resolveUserId(context);
    const organization = await this.createOrganizationUseCase.execute(
      {
        ...input,
        defaultPartySettings: this.toPartySettings(input.defaultPartySettings),
      },
      userId,
    );
    return { ...organization, role: OrganizationRole.OWNER };
  }

  @Mutation(() => OrganizationType)
  @UseGuards(RegisteredAccountGuard)
  async updateOrganization(
    @Args('organizationId', { type: () => ID }) organizationId: string,
    @Args('input') input: UpdateOrganizationInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<OrganizationType> {
    const userId = this.resolveUserId(context);

    return this.updateOrganizationUseCase.execute(
      this.organizationIdentifier.parse(organizationId),
      {
        ...input,
        defaultPartySettings: this.toPartySettings(input.defaultPartySettings),
      },
      userId,
    );
  }

  @Query(() => OrganizationListType)
  @UseGuards(RegisteredAccountGuard)
  async myOrganizations(
    @Args('input', { nullable: true, type: () => ListOrganizationsInput })
    input: ListOrganizationsInput | undefined,
    @Context() context: GraphqlAuthContext,
  ): Promise<OrganizationListType> {
    const userId = this.resolveUserId(context);

    return this.listUserOrganizationsUseCase.execute(input ?? {}, userId);
  }

  @Query(() => OrganizationDashboardType)
  @UseGuards(RegisteredAccountGuard)
  async organizationDashboard(
    @Args('organizationId', { type: () => ID }) organizationId: string,
    @Context() context: GraphqlAuthContext,
  ): Promise<OrganizationDashboardType> {
    const userId = this.resolveUserId(context);
    return this.getOrganizationDashboardUseCase.execute(this.organizationIdentifier.parse(organizationId), userId);
  }

  @Query(() => OrganizationMemberListType)
  @UseGuards(RegisteredAccountGuard)
  async organizationMembers(
    @Args('input') input: OrganizationMembersInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<OrganizationMemberListType> {
    const userId = this.resolveUserId(context);

    return this.listOrganizationMembersUseCase.execute(
      {
        ...input,
        organizationId: this.organizationIdentifier.parse(input.organizationId),
      },
      userId,
    );
  }

  @Mutation(() => OrganizationMemberType)
  @UseGuards(RegisteredAccountGuard)
  async addOrganizationMember(
    @Args('organizationId', { type: () => ID }) organizationId: string,
    @Args('input') input: AddOrganizationMemberInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<OrganizationMemberType> {
    const userId = this.resolveUserId(context);
    return this.addMemberToOrganizationUseCase.execute(
      this.organizationIdentifier.parse(organizationId),
      input,
      userId,
    );
  }

  @Mutation(() => Boolean)
  @UseGuards(RegisteredAccountGuard)
  async removeOrganizationMember(
    @Args('memberId', { type: () => ID }) memberId: string,
    @Context() context: GraphqlAuthContext,
  ): Promise<boolean> {
    const userId = this.resolveUserId(context);
    await this.removeMemberFromOrganizationUseCase.execute(this.organizationMemberIdentifier.parse(memberId), userId);
    return true;
  }

  @Mutation(() => OrganizationMemberType)
  @UseGuards(RegisteredAccountGuard)
  async updateOrganizationMemberRole(
    @Args('memberId', { type: () => ID }) memberId: string,
    @Args('input') input: UpdateOrganizationMemberRoleInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<OrganizationMemberType> {
    const userId = this.resolveUserId(context);
    return this.updateOrganizationMemberRoleUseCase.execute(
      this.organizationMemberIdentifier.parse(memberId),
      input.role,
      userId,
    );
  }

  private resolveUserId(context: GraphqlAuthContext): UserId {
    const userId = context.req?.user?.id ?? context.user?.id;

    if (!userId) {
      throw new UnauthorizedException(IdentityErrorCode.UNAUTHORIZED);
    }

    return userId;
  }

  private toPartySettings(
    settings:
      | {
          readonly allowJoiningAfterStart?: boolean;
          readonly allowOptionChangeAfterVoting?: boolean;
          readonly randomizeOptionOrder?: boolean;
          readonly randomizeStageOrder?: boolean;
          readonly questionReadingTimeSeconds?: number;
        }
      | undefined,
  ): PartySettings | null {
    if (!settings) {
      return null;
    }

    return {
      allowJoiningAfterStart: settings.allowJoiningAfterStart ?? DEFAULT_PARTY_SETTINGS.allowJoiningAfterStart,
      allowOptionChangeAfterVoting:
        settings.allowOptionChangeAfterVoting ?? DEFAULT_PARTY_SETTINGS.allowOptionChangeAfterVoting,
      randomizeOptionOrder: settings.randomizeOptionOrder ?? DEFAULT_PARTY_SETTINGS.randomizeOptionOrder,
      randomizeStageOrder: settings.randomizeStageOrder ?? DEFAULT_PARTY_SETTINGS.randomizeStageOrder,
      questionReadingTimeSeconds:
        settings.questionReadingTimeSeconds ?? DEFAULT_PARTY_SETTINGS.questionReadingTimeSeconds,
    };
  }
}
