export interface MediaUploadRequirements {
  readonly maxFileSizeBytes: number;
  readonly acceptedMimeTypes: readonly string[];
}
export class MediaUploadPolicy {
  accepts(requirements: MediaUploadRequirements, file: { readonly type: string; readonly size: number }): boolean {
    return (
      file.size > 0 && file.size <= requirements.maxFileSizeBytes && requirements.acceptedMimeTypes.includes(file.type)
    );
  }
}
