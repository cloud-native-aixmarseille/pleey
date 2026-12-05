import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { GameType } from '@pleey/domain/game';
import { describe, expect, it } from 'vitest';
import { SubmitImportInput } from '../../../imports/graphql/import-submission-types.js';

const validationPipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const metadata = { data: 'input', metatype: SubmitImportInput, type: 'body' as const };
const input = {
  submissionId: backendTestIdentifiers.project(4),
  projectId: backendTestIdentifiers.project(3),
  gameType: GameType.Quiz,
  title: 'Imported game',
  file: Promise.resolve({
    filename: 'quiz.json',
    mimetype: 'application/json',
    createReadStream: () => {
      throw new Error('Not consumed');
    },
  }),
};

describe('SubmitImportInput validation', () => {
  it('retains the upload promise and the durable submission identity', async () => {
    // Arrange + Act
    const result = await validationPipe.transform(input, metadata);
    // Assert
    expect(result).toBeInstanceOf(SubmitImportInput);
    expect(result.submissionId).toBe(input.submissionId);
    await expect(result.file).resolves.toMatchObject({ filename: 'quiz.json' });
  });
  it.each([{ unexpected: true }, { submissionId: 'invalid' }, { gameType: 'invalid' }, { title: '' }])(
    'rejects invalid submission fields %j',
    async (invalid) => {
      // Arrange + Act + Assert
      await expect(validationPipe.transform({ ...input, ...invalid }, metadata)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    },
  );
});
