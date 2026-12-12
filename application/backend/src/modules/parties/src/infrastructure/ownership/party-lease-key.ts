import { OperationalError } from '@pleey/backend-primitives/errors';
import { validate as validUuid } from 'uuid';
import type { PreparedPartyOwnership } from '../../application/shared/ports/party-ownership.js';

/** Native lock keys carry reservation preconditions; SQL still locks the one canonical party row. */
export function encodePartyLeaseKey(partyId: string, preparation?: PreparedPartyOwnership): string {
  return preparation
    ? JSON.stringify([partyId, preparation.operationId, preparation.roomId, preparation.generation])
    : partyId;
}
export function decodePartyLeaseKey(key: string): { partyId: string; preparation?: PreparedPartyOwnership } {
  if (validUuid(key)) return { partyId: key };
  try {
    const value: unknown = JSON.parse(key);
    if (
      Array.isArray(value) &&
      value.length === 4 &&
      validUuid(value[0]) &&
      validUuid(value[1]) &&
      typeof value[2] === 'string' &&
      value[2].length > 0 &&
      value[2].length <= 128 &&
      Number.isSafeInteger(value[3]) &&
      value[3] > 0
    ) {
      return { partyId: value[0], preparation: { operationId: value[1], roomId: value[2], generation: value[3] } };
    }
  } catch {
    /* Invalid native resource input is rejected below. */
  }
  throw new OperationalError('INVALID_PARTY_OWNERSHIP_REQUEST');
}
