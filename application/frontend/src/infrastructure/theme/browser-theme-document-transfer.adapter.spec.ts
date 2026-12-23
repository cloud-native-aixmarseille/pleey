import { describe, expect, it, vi } from 'vitest';
import { ThemeErrorCode } from '../../domains/theme/errors/theme-error';
import { BrowserThemeDocumentTransferAdapter } from './browser-theme-document-transfer.adapter';

describe('BrowserThemeDocumentTransferAdapter', () => {
  it('cancels a remote asset exceeding the byte limit even without a content-length header', async ({
    onTestFinished,
  }) => {
    // Arrange - a bounded header check alone cannot protect a chunked response.
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
      cancel,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(body, {
          headers: { 'content-type': 'image/png' },
        }),
      ),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const adapter = new BrowserThemeDocumentTransferAdapter();
    // Act + Assert
    await expect(adapter.readAsset('https://assets.example.test/logo.png')).rejects.toMatchObject({
      code: ThemeErrorCode.INVALID_ASSET,
    });
    expect(cancel).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
  });

  it('keeps bounded downloaded bytes and MIME type for durable theme submission', async ({ onTestFinished }) => {
    // Arrange
    const bytes = new Uint8Array([137, 80, 78, 71]);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(bytes, {
          headers: { 'content-type': 'image/png; charset=binary' },
        }),
      ),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const adapter = new BrowserThemeDocumentTransferAdapter();
    // Act
    const file = await adapter.readAsset('https://assets.example.test/logo');
    // Assert
    expect(file).toMatchObject({ name: 'theme-asset.png', type: 'image/png', size: bytes.length });
  });
});
