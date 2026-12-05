import { FileReference } from '@pleey/backend-file-storage/contracts';
import { ProcessingStatus } from '@pleey/domain/processing';
import { describe, expect, it } from 'vitest';
import { ImportWorkerFixture } from '../../test-utils/import-worker.fixture.js';

describe('ImportConsumer', () => {
  it('processes a durable private input through the production worker module', async ({ onTestFinished }) => {
    // Arrange - native queue, parser, database and filesystem with the actual Nest bindings.
    const fixture = await ImportWorkerFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const request = fixture.imports.request({ fileName: 'questions.txt' });
    const input = await fixture.imports.input(
      Buffer.from('Prompt: Where is this processed?\n- [x] Worker\n- [ ] Browser'),
    );
    await fixture.imports.submissions.accept(request, input);
    const abandoned = await fixture.imports.input(Buffer.from('unaccepted'));
    await fixture.imports.expireInput(abandoned.reference);
    // Act
    await fixture.start();
    // Assert - bounded wait for the real worker protocol, no fixed sleep.
    await expect
      .poll(async () => (await fixture.imports.submissions.find(request.id))?.status, { timeout: 5000 })
      .toBe(ProcessingStatus.SUCCEEDED);
    const result = await fixture.imports.submissions.find(request.id);
    expect(result?.resultDefinitionId).toBeTruthy();
    await expect
      .poll(() => fixture.imports.files.storage.stat(new FileReference(abandoned.reference)), { timeout: 5000 })
      .toBeNull();
    expect(await fixture.imports.files.storage.stat(new FileReference(input.reference))).not.toBeNull();
    expect(await fixture.imports.games.database.query.questions.findMany()).toMatchObject([
      { questionText: 'Where is this processed?' },
    ]);
  });
});
