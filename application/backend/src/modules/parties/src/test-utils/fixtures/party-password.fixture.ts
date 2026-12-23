import { createPasswordServiceMock } from '@pleey/backend-identity/testing';
import { PartyCommandKind, PartyRole } from '@pleey/domain/party';
import { v7 as uuidv7 } from 'uuid';
import { vi } from 'vitest';
import type {
  PartyPasswordCommand,
  PartyPasswordPersistence,
  PartyPasswordReceipt,
} from '../../application/host/ports/party-password-persistence.js';
import { ReplacePartyPasswordUseCase } from '../../application/host/use-cases/replace-party-password-use-case.js';
import { QueuedPartyCommandLane } from '../../infrastructure/runtime/queued-party-command-lane.js';

export class PartyPasswordFixture {
  readonly command: PartyPasswordCommand = {
    authority: { partyId: uuidv7(), workerInstanceId: uuidv7(), leaseToken: uuidv7(), generation: 1 },
    actor: {
      role: PartyRole.HOST,
      userId: uuidv7(),
      sessionId: uuidv7(),
      controllerId: uuidv7(),
      controllerGeneration: 1,
    },
    commandId: uuidv7(),
  };
  readonly receipt: PartyPasswordReceipt = {
    kind: PartyCommandKind.PASSWORD,
    commandId: this.command.commandId,
    revision: 1,
  };
  readonly passwords = createPasswordServiceMock({
    hash: 'synthetic-new-salted-verifier',
    compare: true,
    isValidPassword: true,
  });
  readonly persistence = {
    replace: vi.fn<PartyPasswordPersistence['replace']>().mockResolvedValue({
      replayVerifier: 'synthetic-committed-salted-verifier',
    }),
    replay: vi.fn<PartyPasswordPersistence['replay']>().mockResolvedValue({
      receipt: this.receipt,
      replayed: true,
    }),
  };
  readonly lane = new QueuedPartyCommandLane(4);
  readonly useCase = new ReplacePartyPasswordUseCase(this.passwords, this.persistence);
}
