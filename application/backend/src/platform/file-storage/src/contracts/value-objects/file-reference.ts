/** A private, provider-independent object identifier. It never grants access. */
export class FileReference {
  constructor(readonly value: string) {
    if (
      value.length > 512 ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(value) ||
      value.split('/').some((part) => !part || part === '.' || part === '..')
    ) {
      throw new TypeError('Invalid file reference');
    }
    Object.freeze(this);
  }
}
