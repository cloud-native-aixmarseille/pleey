import type { PartyRoundState } from '@pleey/domain/party';
import { PartyHostAction, PartyParticipantStatus, PartyRole, PartyStatus } from '@pleey/domain/party';
import { PartyCommandNotAvailableError } from '../../errors/party-command-not-available.error.js';
import { HostPartyCommandPolicy } from '../../host/services/host-party-command-policy.js';
import type { HostPartyLifecycleState } from '../../host/services/host-party-lifecycle-policy.js';
import type { PartyAuthority } from '../../shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../shared/entities/party-command-actor.js';
import type { ParticipantControllerFacts, PartyControllerFacts } from '../../shared/services/party-command-policy.js';
import type { PartyOwnershipObservation } from '../entities/party-ownership-observation.js';
import type { PartySourceSettlement } from '../entities/party-source-settlement.js';
import type { PartyTransfer, TransferController } from '../entities/party-transfer.js';
import type { WorkerInstance } from '../entities/worker-instance.js';
import { LifecycleRejection } from '../enums/lifecycle-rejection.js';
import { PartyTransferKind, PartyTransferState } from '../enums/party-transfer-state.js';
import { WorkerAdmissionState } from '../enums/worker-admission-state.js';

interface TransferControllerStatus {
  readonly participantId: string;
  readonly controllerGeneration: number;
  readonly status: PartyParticipantStatus;
  readonly ready: boolean;
}

export class PartyTransferPolicy {
  static readonly terminalStates: readonly PartyTransferState[] = [
    PartyTransferState.COMPLETED,
    PartyTransferState.CANCELED,
  ];
  constructor(private readonly host: HostPartyCommandPolicy) {}

  canReuseRecovery(transfer: PartyTransfer, generation: number): boolean {
    return (
      transfer.kind === PartyTransferKind.RECOVERY &&
      transfer.sourceGeneration === generation &&
      [PartyTransferState.REQUESTED, PartyTransferState.PREPARED].includes(transfer.state)
    );
  }

  recoveryRequest(input: {
    readonly operationId: string;
    readonly installationId: string;
    readonly partyId: string;
    readonly ownership: PartyOwnershipObservation;
    readonly managedSource: boolean;
    readonly previous: PartyTransfer | null;
  }): PartyTransfer | null {
    const { ownership, previous } = input;
    if (ownership.occupied) return previous;
    if (previous && this.canReuseRecovery(previous, ownership.generation)) return previous;
    const preservePreparation =
      previous?.state === PartyTransferState.PREPARED &&
      previous.sourceGeneration === ownership.generation &&
      previous.sourceWorkerInstanceId === ownership.workerInstanceId;
    const sourceRoomId =
      previous?.destinationWorkerInstanceId === ownership.workerInstanceId
        ? previous?.destinationRoomId
        : previous?.sourceWorkerInstanceId === ownership.workerInstanceId
          ? previous?.sourceRoomId
          : null;
    return {
      id: previous?.id ?? input.operationId,
      installationId: input.installationId,
      partyId: input.partyId,
      drainId: previous?.drainId ?? null,
      kind: PartyTransferKind.RECOVERY,
      state: preservePreparation ? PartyTransferState.PREPARED : PartyTransferState.REQUESTED,
      sourceWorkerInstanceId: input.managedSource ? ownership.workerInstanceId : null,
      sourceRoomId: sourceRoomId ?? null,
      sourceGeneration: ownership.generation,
      destinationWorkerInstanceId: preservePreparation ? previous.destinationWorkerInstanceId : null,
      destinationRoomId: preservePreparation ? previous.destinationRoomId : null,
      destinationWorkerGeneration: preservePreparation ? previous.destinationWorkerGeneration : null,
      destinationGeneration: null,
      previouslyRunning: false,
      controllers: [],
      activatedAtMs: null,
      resumeAfterMs: null,
      sourceSettled: !input.managedSource,
    };
  }

  recover(transfer: PartyTransfer, ownership: PartyOwnershipObservation): boolean {
    if (
      [PartyTransferState.TRANSFERRED, PartyTransferState.ACTIVE, PartyTransferState.COMPLETED].includes(transfer.state)
    )
      return false;
    this.assertState(transfer, PartyTransferState.PREPARED);
    if (
      transfer.kind !== PartyTransferKind.RECOVERY ||
      ownership.occupied ||
      transfer.sourceGeneration !== ownership.generation
    )
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.SOURCE_CHANGED });
    return true;
  }

  finishEnded(transfer: PartyTransfer, ended: boolean): boolean {
    return (
      ended &&
      transfer.kind === PartyTransferKind.HANDOVER &&
      [PartyTransferState.REQUESTED, PartyTransferState.PREPARED].includes(transfer.state)
    );
  }

  resetPreparation(transfer: PartyTransfer, destination: WorkerInstance | null): boolean {
    return (
      transfer.state === PartyTransferState.PREPARED &&
      (!destination?.routeReady ||
        destination.admission !== WorkerAdmissionState.SERVING ||
        destination.generation !== transfer.destinationWorkerGeneration)
    );
  }

  cancelSelectivePreparation(transfer: PartyTransfer, source: WorkerInstance | null): boolean {
    return (
      transfer.kind === PartyTransferKind.HANDOVER &&
      transfer.drainId === null &&
      [PartyTransferState.REQUESTED, PartyTransferState.PREPARED].includes(transfer.state) &&
      source?.drainId != null
    );
  }

  discardPreparation(transfer: PartyTransfer | null, workerInstanceId: string, roomId: string): boolean {
    return (
      !transfer ||
      transfer.state === PartyTransferState.CANCELED ||
      (transfer.destinationGeneration === null &&
        [PartyTransferState.FINISHING, PartyTransferState.COMPLETED].includes(transfer.state)) ||
      transfer.destinationWorkerInstanceId !== workerInstanceId ||
      transfer.destinationRoomId !== roomId
    );
  }

  assertState(transfer: PartyTransfer, ...allowed: readonly PartyTransferState[]): void {
    if (!allowed.includes(transfer.state))
      throw new PartyCommandNotAvailableError({
        reason: LifecycleRejection.TRANSFER_CHANGED,
        operationId: transfer.id,
      });
  }

  prepare(transfer: PartyTransfer, destination: WorkerInstance | null, generation: number, roomId: string): boolean {
    if (
      !destination ||
      destination.installationId !== transfer.installationId ||
      destination.id === transfer.sourceWorkerInstanceId ||
      destination.generation !== generation ||
      destination.admission !== WorkerAdmissionState.SERVING ||
      !destination.routeReady
    )
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.DESTINATION_UNAVAILABLE });
    if (
      transfer.destinationWorkerInstanceId === destination.id &&
      transfer.destinationRoomId === roomId &&
      transfer.destinationWorkerGeneration === generation &&
      [
        PartyTransferState.PREPARED,
        PartyTransferState.TRANSFERRED,
        PartyTransferState.ACTIVE,
        PartyTransferState.COMPLETED,
      ].includes(transfer.state)
    )
      return false;
    this.assertState(transfer, PartyTransferState.REQUESTED);
    return true;
  }

  cutover(transfer: PartyTransfer, source: PartyAuthority): boolean {
    if (
      transfer.sourceWorkerInstanceId !== source.workerInstanceId ||
      transfer.sourceGeneration !== source.generation ||
      transfer.partyId !== source.partyId
    )
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.SOURCE_CHANGED });
    if (
      [
        PartyTransferState.FINISHING,
        PartyTransferState.TRANSFERRED,
        PartyTransferState.ACTIVE,
        PartyTransferState.COMPLETED,
      ].includes(transfer.state)
    )
      return false;
    this.assertState(transfer, PartyTransferState.PREPARED);
    return true;
  }

  activate(transfer: PartyTransfer, destination: PartyAuthority): boolean {
    this.assertDestination(transfer, destination);
    if ([PartyTransferState.ACTIVE, PartyTransferState.COMPLETED].includes(transfer.state)) return false;
    this.assertState(transfer, PartyTransferState.TRANSFERRED);
    return true;
  }

  assertDestination(transfer: PartyTransfer, destination: PartyAuthority): void {
    if (
      transfer.destinationWorkerInstanceId !== destination.workerInstanceId ||
      transfer.destinationGeneration !== destination.generation ||
      transfer.partyId !== destination.partyId
    )
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.DESTINATION_UNAVAILABLE });
  }

  retainSource(transfer: PartyTransfer, source: PartyAuthority): void {
    if (
      transfer.partyId !== source.partyId ||
      transfer.sourceWorkerInstanceId !== source.workerInstanceId ||
      transfer.sourceGeneration !== source.generation
    )
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.SOURCE_CHANGED });
    this.assertState(transfer, PartyTransferState.REQUESTED, PartyTransferState.PREPARED, PartyTransferState.CANCELED);
  }

  needsSourceSettlement(transfer: PartyTransfer): boolean {
    return (
      !transfer.sourceSettled &&
      transfer.sourceWorkerInstanceId !== null &&
      [PartyTransferState.FINISHING, PartyTransferState.TRANSFERRED, PartyTransferState.ACTIVE].includes(transfer.state)
    );
  }

  authorizeSourceDisposal(transfer: PartyTransfer, observation: Omit<PartySourceSettlement, 'settled'>): void {
    if (
      transfer.id !== observation.operationId ||
      transfer.installationId !== observation.installationId ||
      transfer.partyId !== observation.partyId ||
      transfer.sourceWorkerInstanceId !== observation.workerInstanceId ||
      transfer.sourceGeneration !== observation.sourceGeneration
    )
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.SOURCE_CHANGED });
    this.assertState(
      transfer,
      PartyTransferState.FINISHING,
      PartyTransferState.TRANSFERRED,
      PartyTransferState.ACTIVE,
      PartyTransferState.COMPLETED,
    );
  }

  observeSourceSettlement(transfer: PartyTransfer, observation: PartySourceSettlement): boolean {
    this.authorizeSourceDisposal(transfer, observation);
    return observation.settled && !transfer.sourceSettled;
  }

  ready(transfer: PartyTransfer, actor: PartyCommandActor): readonly TransferController[] {
    return transfer.controllers.map((controller) =>
      controller.userId === actor.userId &&
      controller.role === actor.role &&
      controller.controllerGeneration === actor.controllerGeneration &&
      controller.attachedControllerId === actor.controllerId
        ? { ...controller, ready: true }
        : controller,
    );
  }

  captureControllers(
    candidates: readonly TransferController[],
    party: PartyControllerFacts,
    participants: readonly ParticipantControllerFacts[],
  ): readonly TransferController[] {
    const current: Omit<TransferController, 'proofHash'>[] = participants.flatMap((participant) =>
      participant.status === PartyParticipantStatus.ADMITTED && participant.controllerId && participant.userId
        ? [
            {
              role: PartyRole.PLAYER,
              participantId: participant.id,
              userId: participant.userId,
              controllerId: participant.controllerId,
              controllerGeneration: participant.controllerGeneration,
            },
          ]
        : [],
    );
    if (party.hostControllerId)
      current.push({
        role: PartyRole.HOST,
        participantId: null,
        userId: party.hostId,
        controllerId: party.hostControllerId,
        controllerGeneration: party.hostControllerGeneration,
      });
    return current.flatMap((owner) => {
      const candidate = candidates.find(
        (candidate) =>
          candidate.role === owner.role &&
          candidate.participantId === owner.participantId &&
          candidate.userId === owner.userId &&
          candidate.controllerId === owner.controllerId &&
          candidate.controllerGeneration === owner.controllerGeneration,
      );
      return candidate ? [{ ...owner, proofHash: candidate.proofHash }] : [];
    });
  }

  complete(transfer: PartyTransfer): boolean {
    return (
      [PartyTransferState.ACTIVE, PartyTransferState.FINISHING].includes(transfer.state) &&
      transfer.sourceSettled &&
      transfer.resumeAfterMs === null
    );
  }

  freeze(
    state: HostPartyLifecycleState & { readonly nowEpochMs: number },
    roundState: PartyRoundState | null,
  ): ReturnType<HostPartyCommandPolicy['decide']> | null {
    return state.status === PartyStatus.ACTIVE
      ? this.host.decide(state, { action: PartyHostAction.PAUSE, roundState, stages: [] })
      : null;
  }

  mayResume(transfer: PartyTransfer, controllers: readonly TransferControllerStatus[], nowMs: number): boolean {
    if (
      transfer.kind !== PartyTransferKind.HANDOVER ||
      transfer.state !== PartyTransferState.ACTIVE ||
      !transfer.previouslyRunning ||
      transfer.resumeAfterMs === null
    )
      return false;
    if (nowMs >= transfer.resumeAfterMs) return true;
    return transfer.controllers
      .filter((controller) => controller.role === PartyRole.PLAYER)
      .every((previous) => {
        const current = controllers.find((participant) => participant.participantId === previous.participantId);
        return (
          !current ||
          current.status !== PartyParticipantStatus.ADMITTED ||
          current.controllerGeneration !== previous.controllerGeneration ||
          current.ready
        );
      });
  }

  resume(
    state: HostPartyLifecycleState & { readonly nowEpochMs: number },
    roundState: PartyRoundState | null,
  ): ReturnType<HostPartyCommandPolicy['decide']> | null {
    return state.status === PartyStatus.PAUSED
      ? this.host.decide(state, { action: PartyHostAction.RESUME, roundState, stages: [] })
      : null;
  }

  continuation(
    transfer: PartyTransfer,
    authority: PartyAuthority,
    actor: PartyCommandActor,
    proof: { readonly hash: string; readonly commandId: string },
    party: PartyControllerFacts,
    participant: ParticipantControllerFacts | null,
  ): readonly TransferController[] | null {
    if (
      ![PartyTransferState.ACTIVE, PartyTransferState.COMPLETED].includes(transfer.state) ||
      transfer.partyId !== authority.partyId ||
      transfer.destinationGeneration === null ||
      transfer.destinationGeneration > authority.generation
    )
      return null;
    const previous = transfer.controllers.find(
      (controller) =>
        controller.role === actor.role &&
        controller.userId === actor.userId &&
        controller.proofHash === proof.hash &&
        controller.controllerGeneration === actor.controllerGeneration &&
        (actor.role !== PartyRole.PLAYER || controller.participantId === actor.participantId),
    );
    if (!previous) return null;
    if (
      previous.attachedControllerId &&
      previous.attachedControllerId !== actor.controllerId &&
      (previous.ready || previous.attachmentCommandId !== proof.commandId)
    )
      return null;
    const current =
      actor.role === PartyRole.HOST
        ? {
            userId: party.hostId,
            controllerId: party.hostControllerId,
            controllerGeneration: party.hostControllerGeneration,
          }
        : participant?.status === PartyParticipantStatus.ADMITTED
          ? participant
          : null;
    if (
      current?.userId !== actor.userId ||
      current.controllerGeneration !== previous.controllerGeneration ||
      current.controllerId !== (previous.attachedControllerId ?? previous.controllerId)
    )
      return null;
    return transfer.controllers.map((controller) =>
      controller === previous
        ? { ...controller, attachedControllerId: actor.controllerId, attachmentCommandId: proof.commandId }
        : controller,
    );
  }
}
