import { ImportSubmissionErrorCode } from '@pleey/domain/processing';
import { inject, injectable } from 'inversify';
import { v7 as uuidv7 } from 'uuid';
import { GameTypeIdentifier } from '../../../application/game/types/shared/services/game-type-identifier';
import { GameTypeParser } from '../../../application/game/types/shared/services/game-type-parser';
import { ProjectIdentifier } from '../../../application/workspace/shared/services/identifiers/project-identifier';
import type {
  ImportSubmission,
  ImportSubmissions,
  PendingImport,
} from '../../../domains/game/imports/import-submission';
import { isDomainError } from '../../../domains/shared/errors/domain-error';
import { GraphqlClient } from '../../graphql/client/graphql-client';
import {
  ImportSubmissionDocument,
  type ImportSubmissionFieldsFragment,
  SubmitImportDocument,
} from '../../graphql/generated/graphql';

import { processingStatuses } from '../../graphql/processing-statuses';

@injectable()
export class GraphqlImportSubmissions implements ImportSubmissions {
  constructor(
    @inject(GraphqlClient) private readonly client: GraphqlClient,
    @inject(GameTypeParser) private readonly types: GameTypeParser,
    @inject(GameTypeIdentifier) private readonly definitions: GameTypeIdentifier,
    @inject(ProjectIdentifier) private readonly projects: ProjectIdentifier,
  ) {}
  createIdentifier(): string {
    return uuidv7();
  }
  async submit(input: PendingImport, file: File): Promise<ImportSubmission> {
    const result = await this.client.request(
      SubmitImportDocument,
      {
        input: {
          submissionId: input.id,
          projectId: input.projectId,
          gameType: input.gameType,
          title: input.title,
          description: input.description,
          file,
        },
      },
      { signal: AbortSignal.timeout(5 * 60 * 1000) },
    );
    return this.map(result.submitImport);
  }
  async find(id: string, signal?: AbortSignal): Promise<ImportSubmission | null> {
    try {
      const result = await this.client.request(ImportSubmissionDocument, { id }, { signal });
      return this.map(result.importSubmission);
    } catch (error) {
      if (isDomainError(error) && error.code === ImportSubmissionErrorCode.NOT_FOUND) return null;
      throw error;
    }
  }
  private map(value: ImportSubmissionFieldsFragment): ImportSubmission {
    return {
      ...value,
      projectId: this.projects.parse(value.projectId),
      gameType: this.types.parse(value.gameType),
      status: processingStatuses[value.status],
      resultDefinitionId: this.definitions.parse(value.resultDefinitionId),
    };
  }
}
