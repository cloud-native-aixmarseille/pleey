import { Field, ID, ObjectType } from '@nestjs/graphql';
import { OrganizationRole } from '@pleey/domain/organization';
import { PartySettingsType } from '../../../shared/graphql/types/party-settings-type.js';
import { OrganizationPermissionsType } from './organization-permissions-type.js';
import './organization-role-enum-type.js';

@ObjectType()
export class OrganizationType {
  @Field(() => OrganizationPermissionsType)
  permissions!: OrganizationPermissionsType;

  @Field(() => [OrganizationRole])
  assignableRoles!: readonly OrganizationRole[];

  @Field(() => ID)
  id!: string;

  @Field()
  name!: string;

  @Field(() => String, { nullable: true })
  description!: string | null;

  @Field()
  createdAt!: Date;

  @Field()
  updatedAt!: Date;

  @Field(() => PartySettingsType, { nullable: true })
  defaultPartySettings!: PartySettingsType | null;

  @Field(() => String, { nullable: true })
  defaultThemeId!: string | null;

  @Field(() => OrganizationRole, { nullable: true })
  role?: OrganizationRole | null;
}
