import { ProcessingStatus } from '@pleey/domain/processing';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DashboardImportFixture } from '../../../../../test-utils/fixtures/dashboard-import.fixture';
import { coerceUuidV7TestValue } from '../../../../../test-utils/fixtures/uuid-v7-test-value';
import { AuthContextMockFactory } from '../../../../../test-utils/mocks/auth-context-mock-factory';

describe('useDashboardImport', () => {
  it('restores a pending request, stops on completion and keeps terminal status after reopening', async ({
    onTestFinished,
  }) => {
    // Arrange
    const fixture = new DashboardImportFixture();
    fixture.remember();
    fixture.imports.submissions.find.mockResolvedValue({
      ...fixture.imports.receipt,
      status: ProcessingStatus.SUCCEEDED,
    });
    const view = fixture.render();
    onTestFinished(() => view.unmount());
    // Act + Assert
    await waitFor(() => expect(view.result.current.importProgress?.status).toBe(ProcessingStatus.SUCCEEDED));
    act(() => view.result.current.handleCloseImportGameDialog());
    act(() => view.result.current.handleOpenImportGameDialog());
    expect(view.result.current.importProgress?.status).toBe(ProcessingStatus.SUCCEEDED);
    expect(fixture.imports.submissions.find).toHaveBeenCalledTimes(1);
    expect(fixture.imports.submissions.submit).not.toHaveBeenCalled();
  });
  it('ignores a response from the previous identity and aborts its status request', async ({ onTestFinished }) => {
    // Arrange
    const fixture = new DashboardImportFixture();
    fixture.remember();
    const response = fixture.pendingLookup();
    fixture.imports.submissions.find.mockReturnValue(response.promise);
    const view = fixture.render();
    onTestFinished(() => view.unmount());
    await waitFor(() => expect(fixture.imports.submissions.find).toHaveBeenCalledTimes(1));
    const signal = fixture.imports.submissions.find.mock.calls[0]?.[1];
    // Act
    fixture.auth = new AuthContextMockFactory().createValue();
    view.rerender();
    await act(async () => response.resolve(fixture.imports.receipt));
    // Assert
    expect(signal?.aborted).toBe(true);
    expect(view.result.current.importProgress).toBeNull();
    expect(view.result.current.isImportGameDialogOpen).toBe(false);
  });
  it('keeps the original identity after an uncertain submission and allows reconciliation on reload', async ({
    onTestFinished,
  }) => {
    // Arrange
    const fixture = new DashboardImportFixture();
    const saved = fixture.remember();
    fixture.imports.submissions.find.mockResolvedValue(null);
    fixture.imports.submissions.submit.mockRejectedValue(new Error('CONNECTION_LOST'));
    const view = fixture.render();
    onTestFinished(() => view.unmount());
    await waitFor(() => expect(view.result.current.importProgress?.paused).toBe(true));
    act(() => view.result.current.handleImportGameFileChange(new File(['content'], saved.fileName)));
    // Act
    await act(() => view.result.current.handleImportGame());
    // Assert
    expect(fixture.imports.submissions.submit).toHaveBeenCalledWith(saved, expect.any(File));
    expect(fixture.imports.submissions.createIdentifier).toHaveBeenCalledTimes(1);
    expect(view.result.current.importProgress).not.toBeNull();
  });

  it('lets the user replace an unconfirmed draft without submitting or adopting a late receipt', async ({
    onTestFinished,
  }) => {
    // Arrange
    const fixture = new DashboardImportFixture();
    const original = fixture.remember();
    const late = fixture.pendingLookup();
    fixture.imports.submissions.find.mockResolvedValueOnce(null).mockReturnValueOnce(late.promise);
    const view = fixture.render();
    onTestFinished(() => view.unmount());
    await waitFor(() => expect(view.result.current.importProgress?.startNew).toBeTypeOf('function'));
    act(() => view.result.current.importProgress?.refresh());
    await waitFor(() => expect(fixture.imports.submissions.find).toHaveBeenCalledTimes(2));

    // Act
    act(() => view.result.current.importProgress?.startNew?.());
    act(() => view.result.current.handleImportGameFormChange({ title: 'Replacement' }));
    await act(async () => late.resolve(fixture.imports.receipt));

    // Assert
    expect(view.result.current.importProgress).toBeNull();
    expect(view.result.current.importGameFile).toBeNull();
    expect(fixture.imports.submissions.submit).not.toHaveBeenCalled();
    const nextId = coerceUuidV7TestValue(72);
    fixture.imports.submissions.createIdentifier.mockReturnValue(nextId);
    fixture.imports.submissions.submit.mockResolvedValue({ ...fixture.imports.receipt, id: nextId });
    act(() => view.result.current.handleImportGameFileChange(new File(['changed'], original.fileName)));
    await act(() => view.result.current.handleImportGame());
    expect(fixture.imports.submissions.submit).toHaveBeenCalledWith(
      expect.objectContaining({ id: nextId, title: 'Replacement' }),
      expect.any(File),
    );
    expect(view.result.current.importProgress?.startNew).toBeNull();
  });
});
