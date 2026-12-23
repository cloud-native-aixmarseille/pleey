import type { GuestId } from '@pleey/domain/identity';
import type { Guest } from '../entities/guest.js';

export const GuestRepositoryProvider = Symbol('GuestRepository');

/** Reads native anonymous identities; guest creation belongs exclusively to Better Auth. */
export interface GuestRepository {
  findById(id: GuestId): Promise<Guest | null>;
}
