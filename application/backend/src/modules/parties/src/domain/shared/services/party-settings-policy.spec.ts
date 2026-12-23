import { DEFAULT_PARTY_SETTINGS, PartySettingsPolicy } from '@pleey/domain/party';
import { describe, expect, it } from 'vitest';

describe('PartySettingsPolicy', () => {
  it.each([0, 5, 30])('persists and reloads %s seconds', (seconds) => {
    // Arrange
    const mapper = new PartySettingsPolicy();
    const settings = { ...DEFAULT_PARTY_SETTINGS, questionReadingTimeSeconds: seconds };
    // Act
    const reloaded = mapper.normalize(mapper.copy(settings));
    // Assert
    expect(reloaded).toEqual(settings);
  });

  it.each([undefined, null, '5', -1, 31, 2.5])(
    'uses the default for absent or invalid persisted reading time %s',
    (value) => {
      // Arrange
      const mapper = new PartySettingsPolicy();
      // Act
      const settings = mapper.normalize({ questionReadingTimeSeconds: value });
      // Assert
      expect(settings.questionReadingTimeSeconds).toBe(DEFAULT_PARTY_SETTINGS.questionReadingTimeSeconds);
    },
  );
});
