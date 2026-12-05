import { Injectable } from '@nestjs/common';
import { ProcessingStatus } from '@pleey/domain/processing';
import { ImportSubmissionErrorCode } from '../enums/import-submission-error-code.enum.js';
import { ImportSubmissionError } from '../errors/import-submission.error.js';

interface ImportPublicationAccess {
  readonly lockedOrganizationId: string | null;
  readonly project: { readonly organizationId: string; readonly deletedAt: Date | null } | null;
  readonly organization: { readonly deletedAt: Date | null } | null;
  readonly membership: { readonly deletedAt: Date | null } | null;
  readonly account: { readonly deletedAt: Date | null; readonly banned: boolean; readonly anonymous: boolean } | null;
}

@Injectable()
export class ImportSubmissionPolicy {
  isTerminal(status: ProcessingStatus): boolean {
    return status === ProcessingStatus.SUCCEEDED || status === ProcessingStatus.FAILED;
  }
  assertAccess(access: ImportPublicationAccess): void {
    if (
      !access.project ||
      access.project.deletedAt ||
      access.project.organizationId !== access.lockedOrganizationId ||
      !access.organization ||
      access.organization.deletedAt ||
      !access.membership ||
      access.membership.deletedAt ||
      !access.account ||
      access.account.deletedAt ||
      access.account.banned ||
      access.account.anonymous
    ) {
      throw new ImportSubmissionError(ImportSubmissionErrorCode.ACCESS_REVOKED);
    }
  }
  assertSameRequest(actual: string, expected: string): void {
    if (actual !== expected) throw new ImportSubmissionError(ImportSubmissionErrorCode.CONFLICT);
  }
  assertItemCount(count: number, maximum: number): void {
    if (count < 1 || count > maximum) throw new ImportSubmissionError(ImportSubmissionErrorCode.INVALID_INPUT);
  }
}
