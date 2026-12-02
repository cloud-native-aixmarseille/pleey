import {
  type GetThemeAccessUseCase,
  type GetThemeUseCase,
  type ListThemesUseCase,
  type SaveThemeUseCase,
  ThemeIdentifier,
  type UploadThemeAssetUseCase,
} from '@pleey/backend-themes/application';
import { OrganizationIdentifier } from '@pleey/backend-workspaces/application';
import { vi } from 'vitest';
import { GraphqlUploadReader } from '../../presentation/shared/graphql/graphql-upload-reader.js';
import { ThemeAssetUploadReader } from '../../presentation/theme/graphql/theme-asset-upload-reader.js';
import { ThemeResolver } from '../../presentation/theme/graphql/theme-resolver.js';

export class ThemeResolverFixtureFactory {
  create() {
    const list = { execute: vi.fn<ListThemesUseCase['execute']>() };
    const save = { execute: vi.fn<SaveThemeUseCase['execute']>() };
    const upload = { execute: vi.fn<UploadThemeAssetUseCase['execute']>() };
    const access = { execute: vi.fn<GetThemeAccessUseCase['execute']>() };
    const get = { execute: vi.fn<GetThemeUseCase['execute']>() };
    const resolver = new ThemeResolver(
      list as unknown as ListThemesUseCase,
      save as unknown as SaveThemeUseCase,
      upload as unknown as UploadThemeAssetUseCase,
      new ThemeAssetUploadReader(new GraphqlUploadReader()),
      new OrganizationIdentifier(),
      new ThemeIdentifier(),
      access as unknown as GetThemeAccessUseCase,
      get as unknown as GetThemeUseCase,
    );
    return { resolver, list, save, upload, access, get };
  }
}
