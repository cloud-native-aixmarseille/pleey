import { registerEnumType } from '@nestjs/graphql';
import { ProcessingStatus } from '@pleey/domain/processing';

export const ProcessingStatusType = ProcessingStatus;
registerEnumType(ProcessingStatusType, { name: 'ProcessingStatus' });
