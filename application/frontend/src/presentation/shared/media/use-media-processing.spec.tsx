import { ProcessingStatus } from '@pleey/domain/processing';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MediaSubmission } from '../../../domains/media/ports/media-submissions';
import { MediaProcessingFixture } from '../../../test-utils/fixtures/media-processing.fixture';
import { AuthContextMockFactory } from '../../../test-utils/mocks/auth-context-mock-factory';

describe('useMediaProcessing', () => {
  it('restores a completed submission after reload without another upload', async ({ onTestFinished }) => {
    // Arrange
    const fixture = new MediaProcessingFixture();
    fixture.remember();
    fixture.media.submissions.find.mockResolvedValue({ ...fixture.media.receipt, status: ProcessingStatus.SUCCEEDED });
    const view = fixture.render();
    onTestFinished(() => view.unmount());
    // Act + Assert
    await waitFor(() => expect(view.result.current.receipt?.status).toBe(ProcessingStatus.SUCCEEDED));
    expect(fixture.media.submissions.find).toHaveBeenCalledOnce();
    expect(fixture.media.submissions.submit).not.toHaveBeenCalled();
  });
  it('aborts old reads and ignores their result after an identity change', async ({ onTestFinished }) => {
    // Arrange
    const fixture = new MediaProcessingFixture();
    fixture.remember();
    let resolve!: (value: MediaSubmission | null) => void;
    fixture.media.submissions.find.mockReturnValue(
      new Promise((complete) => {
        resolve = complete;
      }),
    );
    const view = fixture.render();
    onTestFinished(() => view.unmount());
    await waitFor(() => expect(fixture.media.submissions.find).toHaveBeenCalledOnce());
    const signal = fixture.media.submissions.find.mock.calls[0][1];
    // Act
    fixture.auth = new AuthContextMockFactory().createValue();
    view.rerender();
    await act(async () => resolve(fixture.media.receipt));
    // Assert
    expect(signal?.aborted).toBe(true);
    expect(view.result.current.pending).toBeNull();
    expect(view.result.current.receipt).toBeNull();
  });
  it('reuses the persisted submission after losing the acceptance response', async ({ onTestFinished }) => {
    // Arrange
    const fixture = new MediaProcessingFixture();
    const saved = fixture.remember();
    fixture.media.submissions.find.mockResolvedValue(null);
    fixture.media.submissions.submit.mockRejectedValue(new Error('CONNECTION_LOST'));
    const view = fixture.render();
    onTestFinished(() => view.unmount());
    await waitFor(() => expect(view.result.current.paused).toBe(true));
    act(() => view.result.current.select(new File(['bytes'], saved.fileName, { type: 'image/png' })));
    // Act
    await act(() => view.result.current.submit());
    // Assert
    expect(fixture.media.submissions.submit.mock.calls[0]?.[0]).toEqual(saved);
    expect(fixture.media.submissions.createIdentifier).toHaveBeenCalledOnce();
    expect(view.result.current.pending).toEqual(saved);
  });
  it('stops automatic status requests after the bounded observation window', async ({ onTestFinished }) => {
    // Arrange
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const fixture = new MediaProcessingFixture();
    fixture.remember();
    const view = fixture.render();
    onTestFinished(() => view.unmount());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // Act
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300001);
    });
    const count = fixture.media.submissions.find.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
    });
    // Assert
    expect(view.result.current.paused).toBe(true);
    expect(fixture.media.submissions.find).toHaveBeenCalledTimes(count);
  });
});
