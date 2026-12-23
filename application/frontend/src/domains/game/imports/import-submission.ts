import type { GameType, GameTypeId } from '@pleey/domain/game';
import type { ProcessingStatus } from '@pleey/domain/processing';
import type { ProjectId } from '../../project/entities/project';

export interface ImportDraft {
  readonly gameType: GameType;
  readonly title: string;
  readonly description: string | null;
  readonly fileName: string;
}
export interface PendingImport extends ImportDraft {
  readonly id: string;
  readonly projectId: ProjectId;
}
export interface ImportSubmission extends PendingImport {
  readonly status: ProcessingStatus;
  readonly resultDefinitionId: GameTypeId | null;
  readonly failureCode: string | null;
  readonly failureItemIndex: number | null;
}
export interface ImportSubmissions {
  createIdentifier(): string;
  submit(input: PendingImport, file: File): Promise<ImportSubmission>;
  find(id: string, signal?: AbortSignal): Promise<ImportSubmission | null>;
}
export const ImportSubmissionsToken = Symbol('ImportSubmissions');
