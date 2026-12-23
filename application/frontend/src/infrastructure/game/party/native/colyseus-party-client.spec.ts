import { CloseCode } from '@colyseus/sdk';
import { describe, expect, it } from 'vitest';
import { ColyseusPartyClientFixture } from '../../../../test-utils/fixtures/colyseus-party-client-fixture';

describe('ColyseusPartyClient', () => {
  it('resolves a retired room directly while retaining its continuation proof', async () => {
    // Arrange + Act + Assert: release the client fixture even if a native callback fails.
    const fixture = new ColyseusPartyClientFixture();
    try {
      await fixture.client.connect(fixture.attachment);
      fixture.previous.onLeave.invoke(CloseCode.SERVER_SHUTDOWN);
      // Act
      await fixture.client.connect(fixture.attachment);
      // Assert: a known retired room has no seat worth probing.
      expect(fixture.reconnect).not.toHaveBeenCalled();
      expect(fixture.join).toHaveBeenLastCalledWith('party', {
        ...fixture.attachment.request,
        reconnectionProof: fixture.previous.reconnectionToken,
      });
    } finally {
      fixture.close();
    }
  });

  it('still tries an existing native seat after network retries are exhausted', async () => {
    // Arrange + Act + Assert: release the client fixture even if a native callback fails.
    const fixture = new ColyseusPartyClientFixture();
    try {
      await fixture.client.connect(fixture.attachment);
      fixture.previous.onLeave.invoke(CloseCode.FAILED_TO_RECONNECT);
      // Act
      await fixture.client.connect(fixture.attachment);
      // Assert
      expect(fixture.reconnect).toHaveBeenCalledWith(fixture.previous.reconnectionToken);
      expect(fixture.join).toHaveBeenCalledOnce();
    } finally {
      fixture.close();
    }
  });
});
