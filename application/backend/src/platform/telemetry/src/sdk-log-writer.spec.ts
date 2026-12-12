import { describe, expect, it, vi } from 'vitest';
import { SdkLogWriter } from './sdk-log-writer.js';

describe('SdkLogWriter', () => {
  it('retains operational correlation without serializing native task tokens, errors or payloads', () => {
    // Arrange: native Rust logs can include secrets in text as well as structured metadata.
    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const writer = new SdkLogWriter(logger);
    // Act
    writer.write({
      level: 'WARN',
      message: 'Activity completion failed task_token: synthetic-secret',
      meta: {
        workflowId: 'pleey-operation-123',
        taskQueue: 'pleey-coordination-v1',
        taskToken: 'synthetic-secret',
        error: new Error('postgresql://credentials'),
        payload: { password: 'synthetic-secret' },
      },
    });
    // Assert
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify({ event: 'SDK_EVENT', taskQueue: 'pleey-coordination-v1', workflowId: 'pleey-operation-123' }),
    );
  });
});
