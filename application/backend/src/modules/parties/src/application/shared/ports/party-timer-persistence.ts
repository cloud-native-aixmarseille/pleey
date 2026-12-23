import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyTimerEvent } from '../../../domain/shared/entities/party-timer-event.js';
export interface PartyTimerPersistence {
  /** Invoked by the room's native clock, in its command lane. An obsolete/delayed timer is harmless. */
  advance(authority: PartyAuthority, roundExecutionId: string, event: PartyTimerEvent): Promise<boolean>;
}
