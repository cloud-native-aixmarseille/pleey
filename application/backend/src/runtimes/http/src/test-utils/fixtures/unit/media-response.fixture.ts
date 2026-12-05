import { Writable } from 'node:stream';
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';
import type { MediaFileDelivery } from '@pleey/backend-media/application';

/** A native writable whose client deliberately stops accepting bytes. */
export class MediaResponseFixture extends Writable {
  private readonly firstWrite = Promise.withResolvers<void>();
  readonly started = this.firstWrite.promise;
  reads = 0;
  iteratorClosed = false;
  readonly request = { method: 'GET', headers: {} } as NodeRequest;
  readonly response = this as unknown as NodeResponse;
  readonly file: MediaFileDelivery = {
    size: 8 * 1024 * 1024,
    mimeType: 'video/mp4',
    grant: null,
    read: () => this.content(),
  };

  constructor() {
    super({ highWaterMark: 64 * 1024 });
  }

  setHeader(): this {
    return this;
  }
  override _write(_chunk: Buffer, _encoding: BufferEncoding, _callback: (error?: Error | null) => void): void {
    this.firstWrite.resolve();
  }

  private async *content(): AsyncIterable<Uint8Array> {
    const chunk = Buffer.alloc(1024 * 1024);
    try {
      for (let index = 0; index < 8; index++) {
        this.reads++;
        yield chunk;
      }
    } finally {
      this.iteratorClosed = true;
    }
  }
}
