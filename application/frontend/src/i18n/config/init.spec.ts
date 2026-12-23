import i18n from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { TranslationResourceComposer } from '../translation-resource-composer';
import { initializeI18n, LANGUAGE_STORAGE_KEY, LanguagePreferenceResolver, SupportedLanguage } from './init';

// The shared test setup has already initialized the default instance in English.
vi.mock('i18next', async (importOriginal) => {
  const { createInstance } = await importOriginal<typeof import('i18next')>();
  return { default: createInstance() };
});

describe('initializeI18n', () => {
  it('sets the document language on startup and follows language changes', async () => {
    // Arrange
    localStorage.setItem(LANGUAGE_STORAGE_KEY, SupportedLanguage.FR);

    // Act
    initializeI18n({
      languagePreferenceResolver: new LanguagePreferenceResolver(),
      translationResourceComposer: new TranslationResourceComposer(),
    });

    // Assert
    expect(document.documentElement.lang).toBe(SupportedLanguage.FR);
    await i18n.changeLanguage(SupportedLanguage.EN);
    expect(document.documentElement.lang).toBe(SupportedLanguage.EN);
  });
});

describe('LanguagePreferenceResolver', () => {
  function clearStoredLanguagePreference() {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
  }

  describe('resolve()', () => {
    it('returns "en" when "en" is persisted in localStorage', () => {
      // Arrange
      const languagePreferenceResolver = new LanguagePreferenceResolver();

      clearStoredLanguagePreference();
      // Act
      localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');

      // Assert
      try {
        const result = languagePreferenceResolver.resolve();

        expect(result).toBe(SupportedLanguage.EN);
      } finally {
        clearStoredLanguagePreference();
      }
    });

    it('returns "fr" when "fr" is persisted in localStorage', () => {
      // Arrange
      const languagePreferenceResolver = new LanguagePreferenceResolver();

      clearStoredLanguagePreference();
      // Act
      localStorage.setItem(LANGUAGE_STORAGE_KEY, 'fr');

      // Assert
      try {
        const result = languagePreferenceResolver.resolve();

        expect(result).toBe(SupportedLanguage.FR);
      } finally {
        clearStoredLanguagePreference();
      }
    });

    it('ignores an invalid persisted value and falls back to browser detection', () => {
      // Arrange
      const languagePreferenceResolver = new LanguagePreferenceResolver();

      clearStoredLanguagePreference();
      // Act
      localStorage.setItem(LANGUAGE_STORAGE_KEY, 'de');

      // Assert
      try {
        const result = languagePreferenceResolver.resolve();

        expect([SupportedLanguage.EN, SupportedLanguage.FR]).toContain(result);
      } finally {
        clearStoredLanguagePreference();
      }
    });

    it('returns "en" when no preference is stored and browser language is not fr', () => {
      // Arrange
      const languagePreferenceResolver = new LanguagePreferenceResolver();

      clearStoredLanguagePreference();

      // Act
      const result = languagePreferenceResolver.resolve();

      // Assert
      expect(result).toBe(SupportedLanguage.EN);
    });
  });
});
