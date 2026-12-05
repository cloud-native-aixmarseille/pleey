import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { parties, roundExecutions } from '@pleey/backend-database/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { PartyMediaAccessReader } from '../../application/shared/ports/party-media-access-reader.js';
import type { PlayedPartyContent } from '../../domain/shared/entities/played-party-content.js';

@Injectable()
export class DrizzlePartyMediaAccessReader extends PartyMediaAccessReader {
  constructor(@InjectDrizzle() private readonly database: Database) {
    super();
  }
  async read(partyId: string) {
    const [facts] = await this.database
      .select({
        hostId: parties.hostId,
        phase: parties.phase,
        roundState: roundExecutions.state,
        stageId: roundExecutions.stageId,
        content: parties.playedContent,
      })
      .from(parties)
      .leftJoin(
        roundExecutions,
        and(eq(roundExecutions.id, parties.currentRoundExecutionId), eq(roundExecutions.partyId, parties.id)),
      )
      .where(and(eq(parties.id, partyId), isNull(parties.deletedAt)))
      .limit(1);
    if (!facts) return null;
    const content = facts.content as PlayedPartyContent | null;
    const media = content?.stages.find((stage) => stage.id === facts.stageId)?.media;
    return {
      hostId: facts.hostId,
      phase: facts.phase,
      roundState: facts.roundState,
      currentAssetId: media?.id ?? null,
    };
  }
}
