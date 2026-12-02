import { Field, ObjectType, registerEnumType } from '@nestjs/graphql';
import { OrganizationErrorCode, ProjectErrorCode } from '@pleey/backend-workspaces/domain';
import type { ActionPermission } from '@pleey/domain/permissions';
import { createActionPermissionType } from '../../../shared/graphql/types/action-permission-type.js';

const ProjectPermissionReason = { ...OrganizationErrorCode, ...ProjectErrorCode };
registerEnumType(ProjectPermissionReason, { name: 'ProjectPermissionReason' });
const ProjectActionPermissionType = createActionPermissionType<OrganizationErrorCode | ProjectErrorCode>(
  'ProjectActionPermission',
  ProjectPermissionReason,
);

@ObjectType()
export class ProjectPermissionsType {
  @Field(() => ProjectActionPermissionType)
  update!: ActionPermission<OrganizationErrorCode>;
  @Field(() => ProjectActionPermissionType)
  delete!: ActionPermission<OrganizationErrorCode | ProjectErrorCode>;
}
