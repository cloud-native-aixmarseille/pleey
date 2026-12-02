import { ObjectType } from '@nestjs/graphql';
import { Paginated } from '../../../shared/graphql/types/paginated.js';
import { OrganizationType } from './organization-type.js';

const PaginatedOrganizationListType = Paginated(OrganizationType);

@ObjectType()
export class OrganizationListType extends PaginatedOrganizationListType {}
