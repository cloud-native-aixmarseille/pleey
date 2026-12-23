import { Readable } from 'node:stream';
import { PlayableContentImportParserErrorCode } from '@pleey/backend-games/domain';
import { describe, expect, it } from 'vitest';
import { GraphqlUploadFixtureFactory } from '../../../../../test-utils/fixtures/graphql-upload-fixture-factory.js';
import { PlayableContentUploadReader } from './playable-content-upload-reader.js';

describe('PlayableContentUploadReader', () => {
  it('applies the import byte limit and import error at the shared upload boundary', async () => {
    // Arrange
    const { reader, file } = new GraphqlUploadFixtureFactory().create({ chunks: ['é', 'é'] });
    const source = await new PlayableContentUploadReader(reader, 3).read(Promise.resolve(file));
    // Act + Assert
    await expect(Readable.from(source.readChunks()).toArray()).rejects.toThrow(
      PlayableContentImportParserErrorCode.INVALID_FILE,
    );
  });
});
