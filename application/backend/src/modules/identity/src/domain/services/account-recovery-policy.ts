import { AdministrationErrorCode } from '../enums/administration-error-code.js';
import { AdministrationError } from '../errors/administration.error.js';

export class AccountRecoveryPolicy {
  assertOwnership(confirmation: { readonly confirmed: boolean; readonly reference: string }): void {
    // The operator verifies evidence outside Pleey. An address or deployment access alone is not proof.
    if (
      confirmation.confirmed !== true ||
      confirmation.reference.trim().length < 3 ||
      confirmation.reference.length > 200 ||
      [...confirmation.reference].some((character) => character.charCodeAt(0) < 32)
    ) {
      throw new AdministrationError(AdministrationErrorCode.OWNERSHIP_PROOF_REQUIRED, {
        operation: 'verifyOwnershipEvidence',
      });
    }
  }
}
