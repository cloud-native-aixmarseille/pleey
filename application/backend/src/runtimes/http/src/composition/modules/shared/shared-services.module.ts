import { Module } from '@nestjs/common';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { GraphqlUploadReader } from '../../../presentation/shared/graphql/graphql-upload-reader.js';

@Module({
  providers: [PaginationQueryNormalizer, GraphqlUploadReader],
  exports: [PaginationQueryNormalizer, GraphqlUploadReader],
})
export class SharedServicesModule {}
