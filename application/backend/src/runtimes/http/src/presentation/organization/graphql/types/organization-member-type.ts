import { Field, ID, ObjectType } from '@nestjs/graphql';
import { OrganizationRole } from '@pleey/domain/organization';
import { OrganizationMemberPermissionsType } from './organization-permissions-type.js';
import './organization-role-enum-type.js';

@ObjectType()
export class OrganizationMemberType {
  @Field(() => OrganizationMemberPermissionsType)
  permissions!: OrganizationMemberPermissionsType;

  @Field(() => [OrganizationRole])
  assignableRoles!: readonly OrganizationRole[];

  @Field(() => ID)
  id!: string;

  @Field(() => ID)
  organizationId!: string;

  @Field(() => ID)
  userId!: string;

  @Field()
  username!: string;

  @Field(() => OrganizationRole)
  role!: OrganizationRole;

  @Field()
  joinedAt!: Date;
}
