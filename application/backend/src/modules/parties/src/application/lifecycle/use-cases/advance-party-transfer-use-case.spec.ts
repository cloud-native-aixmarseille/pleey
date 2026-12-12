import { describe, expect, it, vi } from 'vitest';
import { PartyTransferKind, PartyTransferState } from '../../../domain/lifecycle/enums/party-transfer-state.js';
import { PartyTransferExecutionFixture } from '../../../test-utils/fixtures/party-transfer-execution.fixture.js';
import { AdvancePartyTransferUseCase } from './advance-party-transfer-use-case.js';

describe('AdvancePartyTransferUseCase', () => {
  it.each([PartyTransferKind.HANDOVER, PartyTransferKind.RECOVERY])(
    'activates %s immediately after transfer and retries failed activation without repeating cutover',
    async (kind) => {
      // Arrange: the destination temporarily fails after authority has committed.
      const fixture = new PartyTransferExecutionFixture(kind);
      const useCase = new AdvancePartyTransferUseCase(fixture.persistence, fixture.execution);
      vi.mocked(fixture.execution.activate).mockRejectedValueOnce(new Error('DESTINATION_UNAVAILABLE'));

      // Act + Assert: no engine poll or source settlement is needed to attempt activation.
      await expect(useCase.execute(fixture.operation)).rejects.toThrow('DESTINATION_UNAVAILABLE');
      expect(fixture.record).toMatchObject({ state: PartyTransferState.TRANSFERRED, destinationGeneration: 2 });
      expect(fixture.execution.disconnectSource).not.toHaveBeenCalled();
      await expect(useCase.execute(fixture.operation)).resolves.toMatchObject({
        state: PartyTransferState.ACTIVE,
        destinationGeneration: 2,
        sourceSettled: false,
      });
      expect(fixture.execution.disconnectSource).toHaveBeenCalledTimes(kind === PartyTransferKind.HANDOVER ? 1 : 0);
      expect(
        kind === PartyTransferKind.RECOVERY ? fixture.persistence.recover : fixture.execution.cutover,
      ).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps an activated handover available for durable reconciliation when native source notification fails', async () => {
    // Arrange: the old room cannot acknowledge its optional prompt disconnect.
    const fixture = new PartyTransferExecutionFixture();
    const useCase = new AdvancePartyTransferUseCase(fixture.persistence, fixture.execution);
    vi.mocked(fixture.execution.disconnectSource).mockRejectedValueOnce(new Error('SOURCE_UNREACHABLE'));

    // Act + Assert: the successor stays active; only reconciliation can settle the source.
    await expect(useCase.execute(fixture.operation)).resolves.toMatchObject({
      state: PartyTransferState.ACTIVE,
      sourceSettled: false,
    });
    expect(fixture.execution.disconnectSource).toHaveBeenCalledTimes(1);
  });
});
