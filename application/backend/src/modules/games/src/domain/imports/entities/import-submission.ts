import type { GameType } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import type { ProcessingStatus } from '@pleey/domain/processing';
import type { ProjectId } from '@pleey/domain/project';

export type ImportSubmissionId = string & { readonly __identifierBrand: 'ImportSubmissionId' };
export interface ImportInput {
  readonly reference: string;
  readonly sha256: string;
  readonly size: number;
  readonly contentType: string;
}
export interface ImportSubmissionRequest {
  readonly id: ImportSubmissionId;
  readonly userId: UserId;
  readonly projectId: ProjectId;
  readonly gameType: GameType;
  readonly title: string;
  readonly description: string | null;
  readonly fileName: string;
}
export interface ImportSubmission extends ImportSubmissionRequest {
  readonly input: ImportInput;
  readonly status: ProcessingStatus;
  readonly resultGameId: string | null;
  readonly resultDefinitionId: string | null;
  readonly failureCode: string | null;
  readonly failureDetails: ImportFailureDetails | null;
  readonly createdAt: Date;
  readonly completedAt: Date | null;
}
export interface ImportFailureDetails {
  readonly itemIndex?: number;
  readonly field?: string;
}
