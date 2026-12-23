import { GameType } from '@pleey/domain/game';
import { inject, injectable } from 'inversify';
import {
  type ImportDraft,
  type ImportSubmissions,
  ImportSubmissionsToken,
  type PendingImport,
} from '../../../domains/game/imports/import-submission';
import type { ProjectId } from '../../../domains/project/entities/project';
import { type StoragePort, StoragePortToken } from '../../../domains/shared/ports/storage.port';
import { ImportSubmissionIdentifier } from './import-submission-identifier';

/** A browser hint for reconciliation, never an authorization or completion receipt. */
@injectable()
export class ImportRecoveryService {
  constructor(
    @inject(StoragePortToken) private readonly storage: StoragePort,
    @inject(ImportSubmissionsToken) private readonly submissions: ImportSubmissions,
    @inject(ImportSubmissionIdentifier) private readonly identifiers: ImportSubmissionIdentifier,
  ) {}

  pending(userId: string, projectId: ProjectId): PendingImport | null {
    const raw = this.storage.getItem(this.key(userId, projectId));
    if (!raw) return null;
    try {
      const value = JSON.parse(raw);
      if (
        value.projectId !== projectId ||
        !this.identifiers.parseOrNull(value.id) ||
        !Object.values(GameType).includes(value.gameType) ||
        typeof value.title !== 'string' ||
        value.title.length > 160 ||
        (value.description !== null && (typeof value.description !== 'string' || value.description.length > 500)) ||
        typeof value.fileName !== 'string' ||
        value.fileName.length > 255
      )
        return null;
      return value;
    } catch {
      return null;
    }
  }
  begin(userId: string, projectId: ProjectId, draft: ImportDraft): PendingImport {
    const existing = this.pending(userId, projectId);
    if (existing) return existing;
    const pending = { ...draft, id: this.submissions.createIdentifier(), projectId };
    // Persist identity before sending. A reload must not manufacture a duplicate request.
    this.storage.setItem(this.key(userId, projectId), JSON.stringify(pending));
    return pending;
  }
  submit(pending: PendingImport, file: File) {
    return this.submissions.submit(pending, file);
  }
  inspect(id: string, signal?: AbortSignal) {
    return this.submissions.find(id, signal);
  }
  forget(userId: string, projectId: ProjectId, id: string): void {
    if (this.pending(userId, projectId)?.id === id) this.storage.removeItem(this.key(userId, projectId));
  }
  private key(userId: string, projectId: ProjectId): string {
    return `pleey:import:v1:${userId}:${projectId}`;
  }
}
