import { IdentityTransferState } from '@pleey/domain/identity';
import type { IdentityAuthority, IdentityTransferView } from '../../../domain/types/identity-transfer.js';
import type { IdentityTransferStore } from '../ports/identity-transfer.js';
import type { ProcessIdentityTransferUseCase } from './process-identity-transfer-use-case.js';

export enum AuthenticationTransferOutcome {
  PUBLISH_SESSION = 'publish-session',
  PENDING = 'pending',
  UNAVAILABLE = 'unavailable',
}

type Completion =
  | { readonly kind: AuthenticationTransferOutcome.PUBLISH_SESSION }
  | { readonly kind: AuthenticationTransferOutcome.UNAVAILABLE }
  | { readonly kind: AuthenticationTransferOutcome.PENDING; readonly transfer: IdentityTransferView };

export class CompleteAuthenticationTransferUseCase {
  constructor(
    private readonly transfers: IdentityTransferStore,
    private readonly process: ProcessIdentityTransferUseCase,
  ) {}

  async execute(
    source: (IdentityAuthority & { readonly anonymous: boolean }) | null,
    target: { readonly anonymous: boolean } | null,
    intentId: string | null,
    signal: AbortSignal,
  ): Promise<Completion> {
    if (!source?.anonymous || !target || target.anonymous)
      return { kind: AuthenticationTransferOutcome.PUBLISH_SESSION };
    if (!intentId) return { kind: AuthenticationTransferOutcome.UNAVAILABLE };
    try {
      await this.process.execute(intentId, signal);
      const transfer = await this.transfers.read(source, intentId);
      return transfer.state === IdentityTransferState.COMPLETED
        ? { kind: AuthenticationTransferOutcome.PUBLISH_SESSION }
        : { kind: AuthenticationTransferOutcome.PENDING, transfer };
    } catch {
      return { kind: AuthenticationTransferOutcome.UNAVAILABLE };
    }
  }
}
