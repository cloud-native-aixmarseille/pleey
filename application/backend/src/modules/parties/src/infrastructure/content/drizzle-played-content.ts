import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { DatabaseMediaAssetStatus, mediaAssets, parties, partyMediaAssets } from '@pleey/backend-database/schema';
import { DrizzlePlayableContentReader } from '@pleey/backend-games/persistence';
import { OperationalError } from '@pleey/backend-primitives/errors';
import type { PartyActionId, PartySettings, PartyStageId } from '@pleey/domain/party';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { PartyCommandNotAvailableError } from '../../domain/errors/index.js';
import type { PlayedPartyContent } from '../../domain/shared/entities/played-party-content.js';
import { PlayedContentPolicy } from '../../domain/shared/services/played-content-policy.js';
import type { AuthoredGameLock } from './authored-game-lock.js';

/** Executed in the first-start transaction. Authoring locks precede party ownership/party locks. */
export class DrizzlePlayedContent {
  constructor(
    private readonly lockAuthoredGame: AuthoredGameLock,
    private readonly policy: PlayedContentPolicy,
    private readonly authored: DrizzlePlayableContentReader,
  ) {}
  async lockForStart(transaction: DatabaseTransaction, partyId: string, hostId: string): Promise<void> {
    const [party] = await transaction
      .select({ gameId: parties.gameId })
      .from(parties)
      .where(and(eq(parties.id, partyId), eq(parties.hostId, hostId), isNull(parties.deletedAt)));
    if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-played-content' });
    await this.lockAuthoredGame(transaction, party.gameId);
  }

  async capture(
    transaction: DatabaseTransaction,
    partyId: string,
    settings: PartySettings,
  ): Promise<PlayedPartyContent> {
    const [party] = await transaction
      .select({ gameId: parties.gameId, played: parties.playedContent })
      .from(parties)
      .where(eq(parties.id, partyId));
    if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-played-content' });
    if (party.played !== null) {
      const existing = party.played as PlayedPartyContent;
      if (existing.version !== 1) throw new OperationalError('UNSUPPORTED_PLAYED_CONTENT');
      return existing;
    }
    const authored = await this.authored.read(transaction, party.gameId);
    const content = this.policy.capture(
      authored.gameType,
      authored.stages.map((stage) => ({
        ...stage,
        id: stage.id as PartyStageId,
        actions: stage.actions.map((action) => ({ ...action, id: action.id as PartyActionId })),
      })),
      settings,
    );
    const { stages } = content;
    const assetIds = [...new Set(stages.map((stage) => stage.media?.id).filter((id): id is string => Boolean(id)))];
    if (assetIds.length) {
      const assets = await transaction
        .select({ id: mediaAssets.id, status: mediaAssets.status })
        .from(mediaAssets)
        .where(inArray(mediaAssets.id, assetIds))
        .orderBy(mediaAssets.id)
        .for('share');
      if (assets.length !== assetIds.length || assets.some((asset) => asset.status !== DatabaseMediaAssetStatus.READY))
        throw new OperationalError('PLAYED_MEDIA_NOT_READY');
      await transaction.insert(partyMediaAssets).values(assetIds.map((mediaAssetId) => ({ partyId, mediaAssetId })));
    }
    await transaction.update(parties).set({ playedContent: content }).where(eq(parties.id, partyId));
    return content;
  }
}
