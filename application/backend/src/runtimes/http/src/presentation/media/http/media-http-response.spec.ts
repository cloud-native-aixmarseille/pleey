import { setImmediate } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { MediaResponseFixture } from '../../../test-utils/fixtures/unit/media-response.fixture.js';
import { MediaHttpResponse } from './media-http-response.js';

describe('MediaHttpResponse', () => {
  it('bounds storage prefetch when the HTTP client stops reading and closes it on cancellation', async () => {
    // Arrange - native stream backpressure, without OS socket-buffer timing assumptions.
    const fixture = new MediaResponseFixture();
    const controller = new AbortController();
    const response = new MediaHttpResponse();
    const sending = response.send('asset', fixture.file, fixture.request, fixture.response, controller.signal);
    const stopped = expect(sending).rejects.toMatchObject({ name: 'AbortError' });
    // Act + Assert
    try {
      // Act - wait for the blocked output and one event-loop turn for any eager reads.
      await fixture.started;
      await setImmediate();
      // Assert - at most one buffered native chunk in addition to the blocked write.
      expect(fixture.reads).toBeLessThanOrEqual(2);
    } finally {
      controller.abort();
      await stopped;
    }
    expect(fixture.iteratorClosed).toBe(true);
  });
});
