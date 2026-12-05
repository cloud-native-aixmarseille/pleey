import assert from 'node:assert/strict';
import { describe, expect, it } from 'vitest';
import {
  PrivatePartyRoomFixture,
  waitForLeave,
  waitForState,
} from '../test-utils/fixtures/integration/private-party-room.fixture.js';

describe('Native Colyseus session and private state boundaries', () => {
  it('filters initial snapshots and patches, reauthenticates reconnections and stops publication after native sign-out', async () => {
    const fixture = new PrivatePartyRoomFixture();
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      await fixture.open();
      const first = await fixture.player();
      const second = await fixture.player();
      const browser = await fixture.join(first.headers);
      expect(browser.state.toJSON()).toEqual({});
      fixture.setSelection(first.participant.id, 'first-private-answer');
      fixture.setSelection(second.participant.id, 'second-private-answer');
      const visible = waitForState(browser, (state) => Boolean(state.common));
      await fixture.publish();
      const state = await visible;
      expect(state.toJSON()).toEqual({
        common: { revision: 0, question: 'Visible after authorization' },
        host: {},
        players: { [first.participant.id]: { selection: 'first-private-answer' } },
      });
      const lateBrowser = await fixture.join(second.headers);
      expect(lateBrowser.state.toJSON()).toEqual({});
      const lateState = waitForState(lateBrowser, (value) => Boolean(value.common));
      await fixture.publish();
      expect((await lateState).players.has(first.participant.id)).toBe(false);

      const firstDrop = fixture.dropped.get(first.user.id);
      assert(firstDrop);
      const originalToken = browser.reconnectionToken;
      browser.connection.close(1000);
      await firstDrop.promise;
      const reconnected = await fixture.client(first.headers).reconnect(originalToken);
      fixture.track(reconnected);
      const emptyReconnect = await waitForState(reconnected, () => true);
      expect(emptyReconnect.toJSON()).toEqual({});
      const reconnectedState = waitForState(reconnected, (value) => Boolean(value.common));
      await fixture.publish();
      expect((await reconnectedState).players.get(first.participant.id)?.selection).toBe('first-private-answer');

      const token = reconnected.reconnectionToken;
      const secondDrop = Promise.withResolvers<void>();
      fixture.dropped.set(first.user.id, secondDrop);
      reconnected.connection.close(1000);
      await secondDrop.promise;
      await expect(fixture.client(second.headers).reconnect(token)).rejects.toThrow('PARTY_ACCESS_DENIED');
      // The stolen capability cannot authorize another identity, even with its own valid cookie.
      const resumed = await fixture.join(first.headers);
      const resumedState = waitForState(resumed, (value) => Boolean(value.common));
      await fixture.publish();
      expect((await resumedState).players.get(first.participant.id)?.selection).toBe('first-private-answer');
      await fixture.database.authentication.api.signOut({ headers: first.headers });
      fixture.room.state.common.question = 'Changed after revocation';
      const closed = waitForLeave(resumed);
      await fixture.publish();
      expect(await closed).toBe(4001);
      expect(resumed.state.common.question).toBe('Visible after authorization');
      await expect(
        fixture.client(second.headers, 'https://other.example').joinOrCreate('private-qualification'),
      ).rejects.toThrow();
    } finally {
      await fixture.close();
    }
  });
});
