import { ObjectType } from '@nestjs/graphql';
import { Paginated } from '../../../shared/graphql/types/paginated.js';
import { ProjectType } from './project-type.js';

const PaginatedProjectListType = Paginated(ProjectType);

@ObjectType()
export class ProjectListType extends PaginatedProjectListType {}
