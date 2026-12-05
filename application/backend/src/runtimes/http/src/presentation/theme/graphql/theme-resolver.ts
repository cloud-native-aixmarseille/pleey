import { Inject, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Args, Context, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import {
  GetThemeAccessUseCase,
  GetThemeUseCase,
  ListThemesUseCase,
  SaveThemeUseCase,
  ThemeIdentifier,
  UploadThemeAssetUseCase,
} from '@pleey/backend-themes/application';
import { OrganizationIdentifier } from '@pleey/backend-workspaces/application';
import { IdentityErrorCode } from '@pleey/domain/errors';
import { type UserId } from '@pleey/domain/identity';
import { GraphQLUpload } from 'graphql-upload-minimal';
import { RegisteredAccountGuard } from '../../identity/shared/guards/registered-account-guard.js';
import type { GraphqlUploadFile } from '../../shared/graphql/graphql-upload-reader.js';
import { ThemeAssetUploadReader } from './theme-asset-upload-reader.js';
import { ThemePermissionsType } from './theme-permissions-type.js';
import { ListThemesInput, SaveThemeInput, ThemeAssetType, ThemeListType, ThemeType } from './theme-types.js';

type ThemeAuthContext = {
  readonly req?: { readonly user?: { readonly id: UserId } };
  readonly user?: { readonly id: UserId };
};
@Resolver()
@UseGuards(RegisteredAccountGuard)
export class ThemeResolver {
  constructor(
    @Inject(ListThemesUseCase) private readonly listThemesUseCase: ListThemesUseCase,
    @Inject(SaveThemeUseCase) private readonly saveThemeUseCase: SaveThemeUseCase,
    @Inject(UploadThemeAssetUseCase) private readonly uploadThemeAssetUseCase: UploadThemeAssetUseCase,
    @Inject(ThemeAssetUploadReader) private readonly uploads: ThemeAssetUploadReader,
    @Inject(OrganizationIdentifier) private readonly organizationIdentifier: OrganizationIdentifier,
    @Inject(ThemeIdentifier) private readonly themeIdentifier: ThemeIdentifier,
    @Inject(GetThemeAccessUseCase) private readonly getThemeAccessUseCase: GetThemeAccessUseCase,
    @Inject(GetThemeUseCase) private readonly getThemeUseCase: GetThemeUseCase,
  ) {}
  @Query(() => ThemePermissionsType)
  themePermissions(
    @Args('organizationId', { type: () => ID }) organizationId: string,
    @Context() context: ThemeAuthContext,
  ) {
    return this.getThemeAccessUseCase.execute(this.organizationIdentifier.parse(organizationId), this.user(context));
  }
  @Query(() => ThemeType)
  theme(
    @Args('organizationId', { type: () => ID }) organizationId: string,
    @Args('themeId', { type: () => ID }) themeId: string,
    @Context() context: ThemeAuthContext,
  ): ReturnType<GetThemeUseCase['execute']> {
    return this.getThemeUseCase.execute(
      this.organizationIdentifier.parse(organizationId),
      this.user(context),
      this.themeIdentifier.parse(themeId),
    );
  }
  @Query(() => ThemeListType)
  listThemes(
    @Args('organizationId', { type: () => ID }) organizationId: string,
    @Args('input', { nullable: true }) input: ListThemesInput,
    @Context() context: ThemeAuthContext,
  ): ReturnType<ListThemesUseCase['execute']> {
    return this.listThemesUseCase.execute(
      this.organizationIdentifier.parse(organizationId),
      this.user(context),
      input ?? {},
    );
  }
  @Mutation(() => ThemeType)
  saveTheme(
    @Args('organizationId', { type: () => ID }) organizationId: string,
    @Args('input') input: SaveThemeInput,
    @Context() context: ThemeAuthContext,
  ): ReturnType<SaveThemeUseCase['execute']> {
    return this.saveThemeUseCase.execute(
      this.organizationIdentifier.parse(organizationId),
      this.user(context),
      input.document,
      this.themeIdentifier.parse(input.themeId) ?? undefined,
      input.expectedRevision,
    );
  }
  @Mutation(() => ThemeAssetType)
  uploadThemeAsset(
    @Args('organizationId', { type: () => ID }) organizationId: string,
    // Upload scalars are validated by the reader; Object metadata prevents DTO transformation of a Promise.
    @Args('file', { type: () => GraphQLUpload }) file: Promise<GraphqlUploadFile> | GraphqlUploadFile,
    @Context() context: ThemeAuthContext,
  ) {
    return this.uploadThemeAssetUseCase.execute(
      this.organizationIdentifier.parse(organizationId),
      this.user(context),
      this.uploads.source(file),
    );
  }
  private user(context: ThemeAuthContext): UserId {
    const id = context.req?.user?.id ?? context.user?.id;
    if (!id) throw new UnauthorizedException(IdentityErrorCode.UNAUTHORIZED);
    return id;
  }
}
