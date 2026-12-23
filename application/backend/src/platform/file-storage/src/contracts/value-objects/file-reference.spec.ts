import { describe, expect, it } from 'vitest';
import { FileReference } from './file-reference.js';

describe('FileReference', () => {
  it.each([
    '../private',
    '/absolute',
    'files/../secret',
    'files//secret',
    'files/%2e%2e/secret',
    'files\\secret',
    'https://storage.example/file',
    '',
  ])('rejects unsafe reference %s', (value) => {
    expect(() => new FileReference(value)).toThrow('Invalid file reference');
  });
});
