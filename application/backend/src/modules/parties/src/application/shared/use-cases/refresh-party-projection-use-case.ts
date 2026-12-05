import { PartyParticipantStatus } from '@pleey/domain/party';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import { PartyTimerEvent } from '../../../domain/shared/entities/party-timer-event.js';
import { PartyTimerPolicy } from '../../../domain/shared/services/party-timer-policy.js';
import type { PartyProjectionReader } from '../ports/party-projection-reader.js';
import type { PartyTimerPersistence } from '../ports/party-timer-persistence.js';

export class RefreshPartyProjectionUseCase {
  constructor(
    private readonly reader: PartyProjectionReader,
    private readonly timers: PartyTimerPersistence,
    private readonly policy: PartyTimerPolicy,
  ) {}

  async execute(authority: PartyAuthority) {
    const projection = await this.reader.read(authority);
    if (!projection.round) return projection;
    const answered = new Set(
      projection.answers.filter((answer) => answer.selectedActionId !== null).map((answer) => answer.participantId),
    );
    const admitted = projection.participants.filter(
      (participant) => participant.status === PartyParticipantStatus.ADMITTED,
    );
    const lifecycle = projection.runtime.lifecycle;
    const decision = this.policy.decide(
      {
        status: projection.status,
        phase: lifecycle.phase,
        roundState: projection.round.state,
        nowMs: projection.databaseTimeMs,
        readingEndsAtMs: lifecycle.reading?.endsAtEpochMs ?? null,
        closesAtMs: lifecycle.stageEndsAtEpochMs,
        allowOptionChangeAfterVoting: projection.settings.allowOptionChangeAfterVoting,
        admittedCount: admitted.length,
        answeredCount: admitted.filter((participant) => answered.has(participant.id)).length,
      },
      PartyTimerEvent.COMPLETE,
    );
    // The projection is a hint. Persistence evaluates the same policy with fresh, locked facts.
    if (decision && (await this.timers.advance(authority, projection.round.id, PartyTimerEvent.COMPLETE))) {
      return this.reader.read(authority);
    }
    return projection;
  }
}
