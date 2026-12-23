import { ProcessingStatus } from '@pleey/domain/processing';
import { ProcessingStatus as GraphqlProcessingStatus } from './generated/graphql';
export const processingStatuses: Record<GraphqlProcessingStatus, ProcessingStatus> = {
  [GraphqlProcessingStatus.Queued]: ProcessingStatus.QUEUED,
  [GraphqlProcessingStatus.Processing]: ProcessingStatus.PROCESSING,
  [GraphqlProcessingStatus.Succeeded]: ProcessingStatus.SUCCEEDED,
  [GraphqlProcessingStatus.Failed]: ProcessingStatus.FAILED,
};
