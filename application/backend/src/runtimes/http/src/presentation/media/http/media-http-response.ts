import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { BadRequestException, Injectable } from '@nestjs/common';
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';
import type { FileRange } from '@pleey/backend-file-storage/contracts';
import type { MediaFileDelivery } from '@pleey/backend-media/application';
import { parse } from 'range-parser';

enum RangeResult {
  MALFORMED = 1,
}
@Injectable()
export class MediaHttpResponse {
  async send(
    assetId: string,
    file: MediaFileDelivery,
    request: NodeRequest,
    response: NodeResponse,
    signal: AbortSignal,
  ): Promise<void> {
    signal.throwIfAborted();
    const etag = `"${assetId}"`;
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Vary', 'Cookie');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Disposition', 'inline');
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('ETag', etag);
    // HEAD describes the complete representation and never reads file content.
    const range =
      request.method === 'HEAD' || (request.headers['if-range'] && request.headers['if-range'] !== etag)
        ? undefined
        : this.range(file.size, request.headers.range);
    if (range === null) {
      response.setHeader('Content-Range', `bytes */${file.size}`);
      response.status(416).end();
      return;
    }
    // Provider ETags differ from the stable application identity. Serve conditional ranges here.
    if (file.grant && !request.headers['if-range']) {
      response.statusCode = 307;
      response.setHeader('Location', file.grant.url);
      response.end();
      return;
    }
    response.setHeader('Content-Type', file.mimeType);
    response.setHeader('Content-Length', range?.length ?? file.size);
    if (range) {
      response.statusCode = 206;
      response.setHeader('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${file.size}`);
    }
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    await pipeline(Readable.from(file.read(range, signal), { objectMode: false, highWaterMark: 64 * 1024 }), response, {
      signal,
    });
  }
  private range(size: number, header: string | undefined): FileRange | undefined | null {
    if (!header) return undefined;
    if (header.length > 256) throw new BadRequestException('INVALID_MEDIA_RANGE');
    const parsed = parse(size, header);
    if (parsed.type !== 'bytes') throw new BadRequestException('INVALID_MEDIA_RANGE');
    if (parsed.code & RangeResult.MALFORMED) throw new BadRequestException('INVALID_MEDIA_RANGE');
    if (!parsed.ranges.length) return size === 0 ? undefined : null;
    const ranges = parsed.ranges;
    if (ranges.length !== 1) throw new BadRequestException('MULTIPLE_MEDIA_RANGES_UNSUPPORTED');
    return { offset: ranges[0].start, length: ranges[0].end - ranges[0].start + 1 };
  }
}
