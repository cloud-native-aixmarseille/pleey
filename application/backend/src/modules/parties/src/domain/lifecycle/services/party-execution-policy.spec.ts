import { describe, expect, it } from 'vitest';
import { PartyExecutionPolicy } from './party-execution-policy.js';

describe('PartyExecutionPolicy', () => {
  it.each([
    {
      exists: false,
      leaseRecorded: false,
      leaseActive: false,
      ownershipOccupied: false,
      create: false,
      recover: false,
    },
    { exists: true, leaseRecorded: false, leaseActive: false, ownershipOccupied: false, create: true, recover: false },
    { exists: true, leaseRecorded: true, leaseActive: true, ownershipOccupied: true, create: false, recover: false },
    { exists: true, leaseRecorded: true, leaseActive: false, ownershipOccupied: true, create: false, recover: false },
    { exists: true, leaseRecorded: true, leaseActive: false, ownershipOccupied: false, create: false, recover: true },
  ])('distinguishes fresh creation, occupied ownership and recovery: %j', ({ create, recover, ...facts }) => {
    // Arrange: a reserved successor is occupied even before it acquires its running lease.
    const policy = new PartyExecutionPolicy();
    // Act
    const location = policy.resolve({ ...facts, processId: 'native-process' });
    // Assert
    expect(location).toEqual({
      processId: facts.exists && facts.leaseActive ? 'native-process' : null,
      mayCreate: create,
      mayRecover: recover,
    });
  });
});
