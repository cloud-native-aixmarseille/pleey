import { createHash } from 'node:crypto';
import { isDomainError } from '@pleey/backend-primitives/errors';
import { PartyRole, PartySettingsPolicy, type PartyStatus } from '@pleey/domain/party';
import { PartyCommandNotAvailableError } from '../../../domain/errors/party-command-not-available.error.js';
import type { PartyTransfer } from '../../../domain/lifecycle/entities/party-transfer.js';
import { PartyTransferPolicy } from '../../../domain/lifecycle/services/party-transfer-policy.js';
import { PartyAdmissionAction, PartyAdmissionPolicy } from '../../../domain/player/services/party-admission-policy.js';
import type { PartyCommandActor } from '../../../domain/shared/entities/party-command-actor.js';
import type {
  ParticipantControllerFacts,
  PartyControllerFacts,
} from '../../../domain/shared/services/party-command-policy.js';
import type { PartyAttachmentRequest, PartyAttachmentResult } from '../ports/party-admission.js';

interface AdmissionParty extends PartyControllerFacts {
  readonly id: string;
  readonly status: PartyStatus;
  readonly revision: number;
  readonly isPrivate: boolean;
  readonly passwordHash: string | null;
  readonly passwordResetRequired: boolean;
  readonly settings: unknown;
}
interface AdmissionReceipt {
  readonly partyId: string;
  readonly actorScope: string;
  readonly commandId: string;
  readonly payloadHash: string;
}
interface NewParticipant extends ReturnType<PartyAdmissionPolicy['admissionValues']> {
  readonly id: string;
  readonly partyId: string;
  readonly userId: string;
}
export interface PartyAdmissionBatchFacts {
  readonly party: AdmissionParty;
  readonly usersBySession: ReadonlyMap<
    string,
    { readonly id: string; readonly username: string; readonly isAnonymous: boolean }
  >;
  readonly participants: readonly ParticipantControllerFacts[];
  readonly receipts: readonly AdmissionReceipt[];
  readonly activeClaims: readonly { readonly userId: string | null; readonly partyId: string }[];
  readonly transfers: readonly PartyTransfer[];
  readonly candidateParticipantIds: readonly string[];
}

/** One ordered admission decision path for initial joins, observers and handover continuations. */
export class PartyAdmissionBatch {
  constructor(
    private readonly policy: PartyAdmissionPolicy,
    private readonly settings: PartySettingsPolicy,
    private readonly transfers: PartyTransferPolicy,
  ) {}

  decide(requests: readonly PartyAttachmentRequest[], facts: PartyAdmissionBatchFacts) {
    let party = facts.party;
    const participants = new Map(facts.participants.map((participant) => [participant.userId, participant]));
    const receipts = new Map(facts.receipts.map((receipt) => [`${receipt.actorScope}:${receipt.commandId}`, receipt]));
    const transfers = new Map(facts.transfers.map((transfer) => [transfer.id, transfer]));
    const changedTransfers = new Map<string, PartyTransfer>();
    const admissions = new Map<string, NewParticipant>();
    const controllers = new Map<string, string>();
    const acceptedReceipts: (AdmissionReceipt & {
      readonly outcome: { readonly kind: string; readonly participantId?: string; readonly revision: number };
    })[] = [];
    const results = requests.map(
      ({ authority, input, challenge }, index): PromiseSettledResult<PartyAttachmentResult> => {
        try {
          const user = facts.usersBySession.get(input.identity.sessionId);
          if (!user || user.id !== input.identity.userId)
            throw new PartyCommandNotAvailableError({ reason: 'sessionRevoked' });
          const participant = participants.get(user.id);
          const { role } = this.policy.challenge({
            hostId: party.hostId,
            userId: user.id,
            requestedRole: input.role,
            isPrivate: party.isPrivate,
            passwordHash: party.passwordHash,
            participantStatus: participant?.status,
          });
          const payloadHash = createHash('sha256')
            .update(
              JSON.stringify([
                'admission',
                role,
                input.intent,
                input.displayName?.trim() ?? null,
                input.avatarSeed ?? null,
              ]),
            )
            .digest('hex');
          const actorScope = `admission:${role}:${user.id}`;
          const key = `${actorScope}:${input.commandId}`;
          const decision = this.policy.attachment({
            role,
            intent: input.intent,
            user,
            party,
            participant,
            receipt: receipts.get(key),
            payloadHash,
            challenge,
          });
          const controller = { ...input.identity, controllerId: input.connectionId, controllerGeneration: 0 };
          let result: PartyAttachmentResult;
          let accepted: (typeof acceptedReceipts)[number] | undefined;
          if (decision.kind === PartyAdmissionAction.INITIAL_HOST) {
            party = {
              ...party,
              hostControllerId: input.connectionId,
              hostControllerGeneration: decision.controllerGeneration,
              revision: party.revision + 1,
            };
            result = {
              actor: { ...controller, role: PartyRole.HOST, controllerGeneration: decision.controllerGeneration },
              revision: party.revision,
            };
            accepted = {
              partyId: party.id,
              actorScope,
              commandId: input.commandId,
              payloadHash,
              outcome: { kind: 'host-attachment', revision: party.revision },
            };
          } else if (decision.kind === PartyAdmissionAction.ADMIT_PLAYER) {
            const values = this.policy.admissionValues({
              user,
              requestedDisplayName: input.displayName,
              avatarSeed: input.avatarSeed,
              connectionId: input.connectionId,
              previousGeneration: participant?.controllerGeneration,
            });
            this.policy.assertNewPlayer({
              partyId: party.id,
              partyStatus: party.status,
              activePartyId: facts.activeClaims.find((claim) => claim.userId === user.id)?.partyId ?? null,
              hostIsPlayer: party.hostId === user.id,
              displayName: values.displayName,
              settings: this.settings.normalize(party.settings),
              passwordResetRequired: party.passwordResetRequired,
            });
            const admitted = {
              ...values,
              id: participant?.id ?? facts.candidateParticipantIds[index],
              partyId: party.id,
              userId: user.id,
            };
            admissions.set(admitted.id, admitted);
            participants.set(user.id, admitted);
            party = { ...party, revision: party.revision + 1 };
            result = {
              actor: {
                ...controller,
                role: PartyRole.PLAYER,
                participantId: admitted.id,
                controllerGeneration: admitted.controllerGeneration,
              },
              revision: party.revision,
            };
            accepted = {
              partyId: party.id,
              actorScope,
              commandId: input.commandId,
              payloadHash,
              outcome: { kind: 'admission', participantId: admitted.id, revision: party.revision },
            };
          } else {
            const actor: PartyCommandActor =
              decision.kind === PartyAdmissionAction.OBSERVE_HOST
                ? { ...controller, role: PartyRole.HOST, controllerGeneration: decision.controllerGeneration }
                : {
                    ...controller,
                    role: PartyRole.PLAYER,
                    participantId: decision.participantId,
                    controllerGeneration: decision.controllerGeneration,
                  };
            if (input.reconnectionProof) {
              const hash = createHash('sha256').update(input.reconnectionProof).digest('hex');
              const transfer = [...transfers.values()].find((candidate) =>
                candidate.controllers.some((grant) => grant.proofHash === hash),
              );
              const continuation =
                transfer &&
                this.transfers.continuation(
                  transfer,
                  authority,
                  actor,
                  { hash, commandId: input.commandId },
                  party,
                  participant ?? null,
                );
              if (transfer && continuation) {
                const changed = { ...transfer, controllers: continuation };
                transfers.set(transfer.id, changed);
                changedTransfers.set(transfer.id, changed);
                if (actor.role === PartyRole.HOST) party = { ...party, hostControllerId: actor.controllerId };
                else if (participant) {
                  participants.set(user.id, { ...participant, controllerId: actor.controllerId });
                  controllers.set(participant.id, actor.controllerId);
                }
              }
            }
            result = { actor, revision: party.revision };
          }
          if (accepted) {
            receipts.set(key, accepted);
            acceptedReceipts.push(accepted);
          }
          return { status: 'fulfilled', value: result };
        } catch (reason) {
          if (!isDomainError(reason)) throw reason;
          return { status: 'rejected', reason };
        }
      },
    );
    return {
      party,
      results,
      admissions: [...admissions.values()],
      controllers,
      transfers: [...changedTransfers.values()],
      receipts: acceptedReceipts,
    };
  }
}
