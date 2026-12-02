import { Field, ObjectType } from '@nestjs/graphql';
import { OrganizationErrorCode } from '@pleey/backend-workspaces/domain';
import type { ThemePermissions } from '@pleey/domain/theme';
import { createActionPermissionType } from '../../shared/graphql/types/action-permission-type.js';

const ThemeActionPermissionType = createActionPermissionType<OrganizationErrorCode>(
  'ThemeActionPermission',
  OrganizationErrorCode,
);

@ObjectType()
export class ThemePermissionsType {
  @Field(() => ThemeActionPermissionType) read!: ThemePermissions['read'];
  @Field(() => ThemeActionPermissionType) create!: ThemePermissions['create'];
  @Field(() => ThemeActionPermissionType) update!: ThemePermissions['update'];
  @Field(() => ThemeActionPermissionType) uploadAsset!: ThemePermissions['uploadAsset'];
}
