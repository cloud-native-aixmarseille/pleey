import { Inject, Injectable } from '@nestjs/common';
import type { PaginatedResult } from '@pleey/domain/pagination';
import type { PartySummary } from '../../../domain/shared/entities/party-summary.js';
import type { ListPartiesDto } from '../dto/list-parties.dto.js';
import { PartyManagementPort } from '../ports/party-management.port.js';

@Injectable()
export class ListPartiesUseCase {
  constructor(@Inject(PartyManagementPort) private readonly partyManagement: PartyManagementPort) {}

  async execute(input: ListPartiesDto): Promise<PaginatedResult<PartySummary>> {
    return this.partyManagement.listUserParties(input);
  }
}
