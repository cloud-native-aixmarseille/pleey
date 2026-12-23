import { Buffer } from 'node:buffer';

export interface ProcessedMedia {
  readonly content: Buffer;
  readonly mimeType: string;
  readonly extension: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationSeconds: number | null;
}
