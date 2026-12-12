import {
  DEFAULT_PARTY_SETTINGS,
  PartyConnectionIntent,
  PartyRole,
  PartySettingsPolicy,
  PartyStatus,
} from '@pleey/domain/party';
import type { PartyAttachmentRequest } from '../../application/player/ports/party-admission.js';
import {
  PartyAdmissionBatch,
  type PartyAdmissionBatchFacts,
} from '../../application/player/services/party-admission-batch.js';
import { HostPartyCommandPolicy } from '../../domain/host/services/host-party-command-policy.js';
import { HostPartyLifecyclePolicy } from '../../domain/host/services/host-party-lifecycle-policy.js';
import { PartyTransferPolicy } from '../../domain/lifecycle/services/party-transfer-policy.js';
import { PartyAdmissionPolicy } from '../../domain/player/services/party-admission-policy.js';

export class PartyAdmissionBatchFixture {
  readonly batch = new PartyAdmissionBatch(
    new PartyAdmissionPolicy(),
    new PartySettingsPolicy(),
    new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy())),
  );
  request(input: Partial<PartyAttachmentRequest['input']> = {}): PartyAttachmentRequest {
    return {
      authority: { partyId: 'party', workerInstanceId: 'destination', generation: 2, leaseToken: 'lease' },
      input: {
        identity: { userId: 'user', sessionId: 'session' },
        role: PartyRole.PLAYER,
        intent: PartyConnectionIntent.JOIN,
        commandId: 'command',
        connectionId: 'seat',
        displayName: 'Player',
        ...input,
      },
      challenge: { role: PartyRole.PLAYER, passwordHash: null, passwordRequired: false },
    };
  }
  facts(overrides: Partial<PartyAdmissionBatchFacts> = {}): PartyAdmissionBatchFacts {
    return {
      party: {
        id: 'party',
        hostId: 'host',
        hostControllerId: 'host-seat',
        hostControllerGeneration: 1,
        status: PartyStatus.WAITING,
        revision: 0,
        isPrivate: false,
        passwordHash: null,
        passwordResetRequired: false,
        settings: DEFAULT_PARTY_SETTINGS,
      },
      usersBySession: new Map([['session', { id: 'user', username: 'Player', isAnonymous: true }]]),
      participants: [],
      receipts: [],
      activeClaims: [],
      transfers: [],
      candidateParticipantIds: ['participant'],
      ...overrides,
    };
  }
}
