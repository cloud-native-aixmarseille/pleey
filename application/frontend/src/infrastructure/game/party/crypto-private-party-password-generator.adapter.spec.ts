import { describe, expect, it, vi } from 'vitest';
import { CryptoPrivatePartyPasswordGeneratorAdapter } from './crypto-private-party-password-generator.adapter';

describe('CryptoPrivatePartyPasswordGeneratorAdapter', () => {
  it('generates a 12-character password with valid alphabet characters', () => {
    // Arrange
    const adapter = new CryptoPrivatePartyPasswordGeneratorAdapter();

    // Act
    const password = adapter.generatePrivatePartyPassword();

    // Assert
    expect(password).toHaveLength(12);
    expect(/^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*]+$/.test(password)).toBe(true);
  });

  it('rejects unused random indices and refills until the password is complete', ({ onTestFinished }) => {
    // Arrange
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    vi.spyOn(crypto, 'getRandomValues')
      .mockImplementationOnce((buffer) => {
        (buffer as Uint8Array).set([0, 63, 64, 127, 128, 191, 192, 255, 1, 62, 254, 2]);
        return buffer;
      })
      .mockImplementation((buffer) => {
        (buffer as Uint8Array).fill(3);
        return buffer;
      });
    const adapter = new CryptoPrivatePartyPasswordGeneratorAdapter();

    // Act
    const password = adapter.generatePrivatePartyPassword();

    // Assert
    expect(password).toBe('AAAAB**CDDDD');
  });

  it('fails when secure randomness is unavailable', ({ onTestFinished }) => {
    // Arrange
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    vi.stubGlobal('crypto', undefined);
    const adapter = new CryptoPrivatePartyPasswordGeneratorAdapter();

    // Act + Assert
    expect(() => adapter.generatePrivatePartyPassword()).toThrow();
  });
});
