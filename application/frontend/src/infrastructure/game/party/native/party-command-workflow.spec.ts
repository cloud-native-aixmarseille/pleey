import { GameErrorCode } from '@pleey/domain/errors';
import { PartyCommandKind, type PartyRealtimeCommand } from '@pleey/domain/party';
import { describe, expect, it, vi } from 'vitest';
import { createActor, waitFor } from 'xstate';
import { PartyCommandReconciliationPolicy } from '../../../../domains/game/party/services/party-command-reconciliation-policy';
import { createPartyCommandWorkflow } from './party-command-workflow';

describe('Party command reconciliation', () => {
  it('retains the same uncertain command across a denied retry until its receipt is recovered', async () => {
    // Arrange + Act + Assert
    const command: PartyRealtimeCommand = {
      kind: PartyCommandKind.ANSWER,
      commandId: crypto.randomUUID(),
      roundExecutionId: crypto.randomUUID(),
      selectedActionId: crypto.randomUUID(),
    };
    const execute = vi
      .fn()
      .mockRejectedValueOnce(new Error('Connection closed'))
      .mockRejectedValueOnce(
        Object.assign(new Error('Rejected'), { name: 'rejected', reason: { code: 'PARTY_ACCESS_DENIED' } }),
      )
      .mockResolvedValueOnce({ commandId: command.commandId });
    const actor = createActor(createPartyCommandWorkflow(new PartyCommandReconciliationPolicy())).start();
    try {
      actor.send({ type: 'SUBMIT', execution: { command, execute } });
      await waitFor(actor, (state) => state.matches('uncertain'));
      expect(
        actor
          .getSnapshot()
          .can({ type: 'SUBMIT', execution: { command: { ...command, commandId: crypto.randomUUID() }, execute } }),
      ).toBe(false);
      actor.send({ type: 'RETRY', execute });
      await waitFor(actor, (state) => state.matches('uncertain'));
      actor.send({ type: 'RETRY', execute });
      await waitFor(actor, (state) => state.context.completed?.commandId === command.commandId);
      expect(execute.mock.calls).toEqual([[command], [command], [command]]);
      expect(actor.getSnapshot().context.execution).toBeNull();
      expect(actor.getSnapshot().context.completed?.error).toBeUndefined();
    } finally {
      actor.stop();
    }
  });

  it('only reconciles an answer from its matching authoritative round and selection', async () => {
    // Arrange + Act + Assert
    const command: PartyRealtimeCommand = {
      kind: PartyCommandKind.ANSWER,
      commandId: crypto.randomUUID(),
      roundExecutionId: crypto.randomUUID(),
      selectedActionId: crypto.randomUUID(),
    };
    const actor = createActor(createPartyCommandWorkflow(new PartyCommandReconciliationPolicy())).start();
    try {
      actor.send({ type: 'SUBMIT', execution: { command, execute: vi.fn().mockRejectedValue(new Error('Timeout')) } });
      await waitFor(actor, (state) => state.matches('uncertain'));
      actor.send({
        type: 'OBSERVED',
        roundExecutionId: crypto.randomUUID(),
        selectedActionId: command.selectedActionId,
      });
      expect(actor.getSnapshot().matches('uncertain')).toBe(true);
      actor.send({
        type: 'OBSERVED',
        roundExecutionId: command.roundExecutionId,
        selectedActionId: command.selectedActionId,
      });
      expect(actor.getSnapshot().context.completed).toEqual({ commandId: command.commandId });
    } finally {
      actor.stop();
    }
  });

  it('reports a certain first rejection and ignores late completion after leaving the journey', async () => {
    // Arrange + Act + Assert
    const command: PartyRealtimeCommand = { kind: PartyCommandKind.LEAVE, commandId: crypto.randomUUID() };
    const denied = Object.assign(new Error('Rejected'), {
      name: 'rejected',
      reason: { code: GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE },
    });
    let settle!: (value: unknown) => void;
    const pending = new Promise<unknown>((resolve) => {
      settle = resolve;
    });
    const actor = createActor(createPartyCommandWorkflow(new PartyCommandReconciliationPolicy())).start();
    try {
      actor.send({ type: 'SUBMIT', execution: { command, execute: vi.fn().mockRejectedValue(denied) } });
      await waitFor(actor, (state) => state.matches('idle'));
      expect(actor.getSnapshot().context.completed?.error).toBe(denied);
      actor.send({ type: 'SUBMIT', execution: { command, execute: () => pending } });
      actor.send({ type: 'RESET' });
      settle({ commandId: command.commandId });
      await pending;
      expect(actor.getSnapshot().context).toMatchObject({ execution: null, completed: null, error: null });
    } finally {
      actor.stop();
    }
  });
});
