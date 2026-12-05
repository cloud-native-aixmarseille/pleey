import { Controller, Get, Head, Param, ParseUUIDPipe, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';
import { FileReadOperation } from '@pleey/backend-file-storage/contracts';
import { GetMediaDeliveryUseCase } from '@pleey/backend-media/application';
import type { UserId } from '@pleey/domain/identity';
import { MediaDeliveryQuery } from './media-delivery-query.js';
import { MediaHttpResponse } from './media-http-response.js';

type AuthenticatedRequest = NodeRequest & { user?: { id: UserId } };
@Controller('api/media')
export class MediaController {
  constructor(
    private readonly delivery: GetMediaDeliveryUseCase,
    private readonly responses: MediaHttpResponse,
  ) {}
  @Head(':assetId')
  head(
    @Param('assetId', new ParseUUIDPipe()) assetId: string,
    @Query() query: MediaDeliveryQuery,
    @Req() request: AuthenticatedRequest,
    @Res() response: NodeResponse,
  ) {
    return this.send(assetId, query, request, response, FileReadOperation.METADATA);
  }
  @Get(':assetId')
  get(
    @Param('assetId', new ParseUUIDPipe()) assetId: string,
    @Query() query: MediaDeliveryQuery,
    @Req() request: AuthenticatedRequest,
    @Res() response: NodeResponse,
  ) {
    return this.send(assetId, query, request, response, FileReadOperation.CONTENT);
  }
  private async send(
    assetId: string,
    query: MediaDeliveryQuery,
    request: AuthenticatedRequest,
    response: NodeResponse,
    operation: FileReadOperation,
  ): Promise<void> {
    if (!request.user) throw new UnauthorizedException();
    const controller = new AbortController();
    const disconnected = () => controller.abort();
    response.once('close', disconnected);
    try {
      const file = await this.delivery.execute(
        { assetId, userId: request.user.id, scope: query.scope, partyId: query.partyId },
        operation,
      );
      await this.responses.send(assetId, file, request, response, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted && !response.destroyed) throw error;
    } finally {
      response.off('close', disconnected);
    }
  }
}
