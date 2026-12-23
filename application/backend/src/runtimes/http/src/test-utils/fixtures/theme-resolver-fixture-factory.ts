import {
  type GetThemeAccessUseCase,
  type GetThemeUseCase,
  type ListThemesUseCase,
  type SaveThemeUseCase,
  ThemeIdentifier,
} from '@pleey/backend-themes/application';
import { OrganizationIdentifier } from '@pleey/backend-workspaces/application';
import { vi } from 'vitest';
import { ThemeResolver } from '../../presentation/theme/graphql/theme-resolver.js';

export class ThemeResolverFixtureFactory {
  create() {
    const list = { execute: vi.fn<ListThemesUseCase['execute']>() };
    const save = { execute: vi.fn<SaveThemeUseCase['execute']>() };
    const access = { execute: vi.fn<GetThemeAccessUseCase['execute']>() };
    const get = { execute: vi.fn<GetThemeUseCase['execute']>() };
    const resolver = new ThemeResolver(
      list as unknown as ListThemesUseCase,
      save as unknown as SaveThemeUseCase,
      new OrganizationIdentifier(),
      new ThemeIdentifier(),
      access as unknown as GetThemeAccessUseCase,
      get as unknown as GetThemeUseCase,
    );
    return { resolver, list, save, access, get };
  }
}
