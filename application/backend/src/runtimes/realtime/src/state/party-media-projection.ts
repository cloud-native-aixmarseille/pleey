import type { MediaAccessIssuer } from '@pleey/backend-media/contracts';
import type { PartyProjection } from '@pleey/backend-parties/application';
import { PartyVisibilityPolicy } from '@pleey/backend-parties/domain';
import type { MediaAccessGrant } from '@pleey/domain/media';
import { PartyMediaStatus } from '@pleey/domain/party';

export interface PartyMediaState {
  readonly mediaId: string;
  readonly mediaStatus: PartyMediaStatus.NONE | PartyMediaStatus.AVAILABLE | PartyMediaStatus.UNAVAILABLE;
  readonly mediaUri: string;
  readonly mediaType: string;
  readonly mediaExpiresAtMs: number;
}
const absent: PartyMediaState = {
  mediaId: '',
  mediaStatus: PartyMediaStatus.NONE,
  mediaUri: '',
  mediaType: '',
  mediaExpiresAtMs: 0,
};

/** One per room. Only the current permitted media can enter the native audience-filtered state. */
export class PartyMediaProjection {
  private grant: MediaAccessGrant | null = null;
  private readonly visibility = new PartyVisibilityPolicy();
  constructor(
    private readonly issuer: MediaAccessIssuer | null,
    private readonly reportUnavailable: () => void,
  ) {}

  async read(projection: PartyProjection, refresh = false): Promise<PartyMediaState> {
    const lifecycle = projection.runtime.lifecycle;
    if (!this.visibility.decide(lifecycle.phase, projection.round?.state ?? null).question) return absent;
    const media = projection.content?.stages.find((stage) => stage.id === lifecycle.stageId)?.media;
    if (!media) return absent;
    const unavailable: PartyMediaState = {
      ...absent,
      mediaId: media.id,
      mediaStatus: PartyMediaStatus.UNAVAILABLE,
      mediaType: media.mimeType,
    };
    const assetId = media.id;
    if (!this.issuer || !assetId) return unavailable;
    try {
      if (refresh || this.grant?.id !== assetId || Date.parse(this.grant.expiresAt) <= projection.databaseTimeMs) {
        this.grant = await this.issuer.issue(assetId, projection.partyId);
      }
      const expiresAt = Date.parse(this.grant.expiresAt);
      if (!Number.isFinite(expiresAt) || expiresAt <= projection.databaseTimeMs) return unavailable;
      return {
        mediaId: assetId,
        mediaStatus: PartyMediaStatus.AVAILABLE,
        mediaUri: this.grant.uri,
        mediaType: this.grant.mimeType,
        mediaExpiresAtMs: expiresAt,
      };
    } catch {
      this.grant = null;
      this.reportUnavailable();
      return unavailable;
    }
  }
}
