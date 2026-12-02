import { ObjectType } from '@nestjs/graphql';
import { Paginated } from '../../../shared/graphql/types/paginated.js';
import { OrganizationMemberType } from './organization-member-type.js';

const PaginatedOrganizationMemberListType = Paginated(OrganizationMemberType);

@ObjectType()
export class OrganizationMemberListType extends PaginatedOrganizationMemberListType {}
