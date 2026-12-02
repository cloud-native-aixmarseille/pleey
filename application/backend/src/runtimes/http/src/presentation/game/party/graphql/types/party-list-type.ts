import { ObjectType } from '@nestjs/graphql';
import { Paginated } from '../../../../shared/graphql/types/paginated.js';
import { PartyType } from './party-type.js';

const PaginatedPartyListType = Paginated(PartyType);

@ObjectType()
export class PartyListType extends PaginatedPartyListType {}
