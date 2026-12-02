import { ObjectType } from '@nestjs/graphql';
import { Paginated } from '../../../../shared/graphql/types/paginated.js';
import { ProjectGameListItemType } from './project-game-list-item-type.js';

const PaginatedProjectGamesType = Paginated(ProjectGameListItemType);

@ObjectType()
export class ProjectGamesType extends PaginatedProjectGamesType {}
