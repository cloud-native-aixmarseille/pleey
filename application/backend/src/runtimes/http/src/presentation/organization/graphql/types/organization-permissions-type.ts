import { Field, ObjectType, registerEnumType } from '@nestjs/graphql';
import { OrganizationErrorCode } from '@pleey/backend-workspaces/domain';
import type { ActionPermission } from '@pleey/domain/permissions';
import { createActionPermissionType } from '../../../shared/graphql/types/action-permission-type.js';

registerEnumType(OrganizationErrorCode, { name: 'OrganizationPermissionReason' });
const OrganizationActionPermissionType = createActionPermissionType<OrganizationErrorCode>(
  'OrganizationActionPermission',
  OrganizationErrorCode,
);

@ObjectType()
export class OrganizationPermissionsType {
  @Field(() => OrganizationActionPermissionType)
  read!: ActionPermission<OrganizationErrorCode>;
  @Field(() => OrganizationActionPermissionType)
  update!: ActionPermission<OrganizationErrorCode>;
  @Field(() => OrganizationActionPermissionType)
  createProject!: ActionPermission<OrganizationErrorCode>;
  @Field(() => OrganizationActionPermissionType)
  manageMembers!: ActionPermission<OrganizationErrorCode>;
}

@ObjectType()
export class OrganizationMemberPermissionsType {
  @Field(() => OrganizationActionPermissionType)
  updateRole!: ActionPermission<OrganizationErrorCode>;
  @Field(() => OrganizationActionPermissionType)
  remove!: ActionPermission<OrganizationErrorCode>;
}
