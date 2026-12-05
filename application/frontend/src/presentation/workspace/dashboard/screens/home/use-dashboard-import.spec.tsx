import { ProcessingStatus } from '@pleey/domain/processing';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ImportSubmission } from '../../../../../domains/game/imports/import-submission';
import { DashboardImportFixture } from '../../../../../test-utils/fixtures/dashboard-import.fixture';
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
    let resolve!: (value: ImportSubmission | null) => void;
    const response = new Promise<ImportSubmission | null>((complete) => {
      resolve = complete;
    });
    fixture.imports.submissions.find.mockReturnValue(response);
    const view = fixture.render();
    onTestFinished(() => view.unmount());
    await waitFor(() => expect(fixture.imports.submissions.find).toHaveBeenCalledTimes(1));
    const signal = fixture.imports.submissions.find.mock.calls[0]?.[1];
    // Act
    fixture.auth = new AuthContextMockFactory().createValue();
    view.rerender();
    await act(async () => resolve(fixture.imports.receipt));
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
});
