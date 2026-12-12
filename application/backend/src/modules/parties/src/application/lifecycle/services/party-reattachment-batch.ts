import { isDomainError } from '@pleey/backend-primitives/errors';
import { PartyCommandNotAvailableError } from '../../../domain/errors/party-command-not-available.error.js';
import type { PartyTransfer } from '../../../domain/lifecycle/entities/party-transfer.js';
import { LifecycleRejection } from '../../../domain/lifecycle/enums/lifecycle-rejection.js';
import { PartyTransferState } from '../../../domain/lifecycle/enums/party-transfer-state.js';
import { PartyTransferPolicy } from '../../../domain/lifecycle/services/party-transfer-policy.js';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import {
  type ParticipantControllerFacts,
  PartyCommandControl,
  PartyCommandPolicy,
  type PartyControllerFacts,
} from '../../../domain/shared/services/party-command-policy.js';
import type { PartyReattachmentReady } from '../ports/party-reattachment-readiness.js';

interface PartyReattachmentFacts {
  readonly party: PartyControllerFacts | undefined;
  readonly participants: readonly ParticipantControllerFacts[];
  readonly sessionUsers: ReadonlyMap<string, string>;
  readonly transfers: readonly PartyTransfer[];
}

export class PartyReattachmentBatch {
  constructor(
    private readonly commands: PartyCommandPolicy,
    private readonly policy: PartyTransferPolicy,
  ) {}

  decide(authority: PartyAuthority, inputs: readonly PartyReattachmentReady[], facts: PartyReattachmentFacts) {
    const transfers = new Map(facts.transfers.map((transfer) => [transfer.id, transfer]));
    const changed = new Map<string, PartyTransfer>();
    const participants = new Map(facts.participants.map((participant) => [participant.userId, participant]));
    const results = inputs.map(({ operationId, actor }): PromiseSettledResult<void> => {
      try {
        const transfer = transfers.get(operationId);
        if (!transfer || !facts.party)
          throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.TRANSFER_CHANGED });
        this.policy.assertDestination(transfer, authority);
        this.policy.assertState(transfer, PartyTransferState.ACTIVE, PartyTransferState.COMPLETED);
        this.commands.assertSession(facts.sessionUsers.get(actor.sessionId), actor.userId);
        this.commands.assertWrite(actor, facts.party, participants.get(actor.userId), PartyCommandControl.CURRENT);
        const updated = { ...transfer, controllers: this.policy.ready(transfer, actor) };
        transfers.set(operationId, updated);
        changed.set(operationId, updated);
        return { status: 'fulfilled', value: undefined };
      } catch (reason) {
        if (!isDomainError(reason)) throw reason;
        return { status: 'rejected', reason };
      }
    });
    return { results, transfers: [...changed.values()] };
  }
}
