interface ImageEncodingProfile {
  readonly maximumPixels: number;
  readonly maximumBytes: number;
  readonly resize: { readonly width: number; readonly height: number } | null;
  readonly qualities: readonly number[];
}
interface AudioEncodingProfile {
  readonly maximumBytes: number;
  readonly bitRate: number;
  readonly maximumDurationSeconds: number;
}
interface VideoEncodingProfile {
  readonly maximumPixels: number;
  readonly maximumBytes: number;
  readonly width: number;
  readonly height: number;
  readonly frameRate: number;
  readonly audioBitRate: number;
  readonly maximumDurationSeconds: number;
}
/** Requirements supplied by the publishing owner, never selected by a consumer discriminator. */
export interface MediaEncodingProfile {
  readonly maximumInputBytes: number;
  readonly acceptedMimeTypes: readonly string[];
  readonly image: ImageEncodingProfile;
  readonly audio: AudioEncodingProfile | null;
  readonly video: VideoEncodingProfile | null;
}
