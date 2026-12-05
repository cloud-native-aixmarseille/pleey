import { injectable } from 'inversify';
import type { PrivatePartyPasswordGeneratorPort } from '../../../domains/game/party/shared/ports/private-party-password-generator.port';

const PRIVATE_PARTY_PASSWORD_LENGTH = 12;
const PRIVATE_PARTY_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*';
const PRIVATE_PARTY_PASSWORD_INDEX_MASK = 0b111111;

@injectable()
export class CryptoPrivatePartyPasswordGeneratorAdapter implements PrivatePartyPasswordGeneratorPort {
  generatePrivatePartyPassword(): string {
    const randomValues = new Uint8Array(PRIVATE_PARTY_PASSWORD_LENGTH);
    let password = '';
    while (password.length < PRIVATE_PARTY_PASSWORD_LENGTH) {
      crypto.getRandomValues(randomValues);
      for (const value of randomValues) {
        // Six uniform random bits select 0..63. Reject the unused index instead of applying modulo.
        const character = PRIVATE_PARTY_PASSWORD_ALPHABET[value & PRIVATE_PARTY_PASSWORD_INDEX_MASK];
        if (character === undefined) continue;
        password += character;
        if (password.length === PRIVATE_PARTY_PASSWORD_LENGTH) break;
      }
    }
    return password;
  }
}
