import { Controller, Get, Inject, Param, Res } from '@nestjs/common';
import type { NodeResponse } from '@nestjs/platform-node';
import { GetThemeAssetUseCase, ThemeAssetIdentifier } from '@pleey/backend-themes/application';
import { ThemeError } from '@pleey/backend-themes/domain';
import { ThemeErrorCode } from '@pleey/domain/theme';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
@AllowAnonymous()
@Controller('api/theme-assets')
export class ThemeAssetController {
  constructor(
    @Inject(GetThemeAssetUseCase) private readonly getThemeAssetUseCase: GetThemeAssetUseCase,
    @Inject(ThemeAssetIdentifier) private readonly identifier: ThemeAssetIdentifier,
  ) {}
  @Get(':assetId')
  async get(@Param('assetId') assetId: string, @Res() response: NodeResponse): Promise<void> {
    const id = this.identifier.parseOrNull(assetId);
    if (!id) throw new ThemeError(ThemeErrorCode.NOT_FOUND, { assetId });
    const asset = await this.getThemeAssetUseCase.execute(id);
    response.setHeader('Content-Type', asset.mimeType);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    response.send(Buffer.from(asset.content));
  }
}
