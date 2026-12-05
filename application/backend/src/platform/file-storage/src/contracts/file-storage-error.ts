export enum FileStorageErrorCode {
  UNAVAILABLE = 'file-storage-unavailable',
  NOT_FOUND = 'file-storage-not-found',
  CONFLICT = 'file-storage-conflict',
  LIMIT_EXCEEDED = 'file-storage-limit-exceeded',
  ABORTED = 'file-storage-aborted',
  INTEGRITY = 'file-storage-integrity',
  UNSAFE_DELIVERY = 'file-storage-unsafe-delivery',
}

/** Deliberately excludes native errors, URLs, keys and credentials from its public message. */
export class FileStorageError extends Error {
  constructor(readonly code: FileStorageErrorCode) {
    super(code);
    this.name = 'FileStorageError';
  }
}
