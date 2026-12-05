import { describe, expect, it } from 'vitest';
import { ThemeFixtureFactory } from '../../../test-utils/fixtures/theme-fixture-factory';
import { ThemeDraftPolicy } from './theme-draft-policy';

describe('ThemeDraftPolicy', () => {
  it('retains the twenty most recent drafts regardless of insertion order', () => {
    // Arrange
    const document = new ThemeFixtureFactory().createDocument();
    const drafts = Object.fromEntries(
      Array.from({ length: 21 }, (_, index) => [
        String(index),
        { document, sourceRevision: null, updatedAt: 21 - index },
      ]),
    );
    // Act
    const retained = new ThemeDraftPolicy().keepRecent(drafts);
    // Assert
    expect(Object.keys(retained)).toHaveLength(20);
    expect(retained['0']).toEqual(drafts['0']);
    expect(retained['20']).toBeUndefined();
  });
});
