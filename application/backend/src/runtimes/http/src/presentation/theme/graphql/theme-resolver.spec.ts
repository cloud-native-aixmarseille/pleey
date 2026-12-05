import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { ThemeFixtureFactory } from '@pleey/backend-themes/testing';
import { IdentityErrorCode } from '@pleey/domain/errors';
import { describe, expect, it } from 'vitest';
import { ThemeResolverFixtureFactory } from '../../../test-utils/fixtures/theme-resolver-fixture-factory.js';
import type { ListThemesInput } from './theme-types.js';

const organizationId = backendTestIdentifiers.organization(1);
const userId = backendTestIdentifiers.user(1);
const fixtures = new ThemeResolverFixtureFactory();

describe('ThemeResolver', () => {
  it('delegates management access checks with the authenticated identity', async () => {
    // Arrange
    const { resolver, access } = fixtures.create();
    // Act
    await resolver.themePermissions(organizationId, { req: { user: { id: userId } } });
    // Assert
    expect(access.execute).toHaveBeenCalledWith(organizationId, userId);
  });

  it('loads a theme using its organization, id, and authenticated identity', async () => {
    // Arrange
    const { resolver, get } = fixtures.create();
    const theme = new ThemeFixtureFactory().createManagedTheme();
    get.execute.mockResolvedValue(theme);
    // Act
    const result = await resolver.theme(organizationId, theme.id, { user: { id: userId } });
    // Assert
    expect(get.execute).toHaveBeenCalledWith(organizationId, userId, theme.id);
    expect(result).toEqual(theme);
  });

  it.each([undefined, { page: 2, pageSize: 10, search: 'Meetup' }])(
    'passes list input %j and identity to its use case',
    async (input) => {
      // Arrange
      const { resolver, list } = fixtures.create();
      // Act
      await resolver.listThemes(organizationId, input as ListThemesInput, { req: { user: { id: userId } } });
      // Assert
      expect(list.execute).toHaveBeenCalledWith(organizationId, userId, input ?? {});
    },
  );

  it('passes the document, selected theme, and revision to the save use case', async () => {
    // Arrange
    const { resolver, save } = fixtures.create();
    const theme = new ThemeFixtureFactory().createManagedTheme();
    save.execute.mockResolvedValue(theme);
    // Act
    const result = await resolver.saveTheme(
      organizationId,
      { document: theme.document, themeId: theme.id, expectedRevision: theme.revision },
      { user: { id: userId } },
    );
    // Assert
    expect(save.execute).toHaveBeenCalledWith(organizationId, userId, theme.document, theme.id, theme.revision);
    expect(result).toEqual(theme);
  });

  it('rejects unauthenticated requests before invoking application behavior', () => {
    // Arrange
    const { resolver, save } = fixtures.create();
    const document = new ThemeFixtureFactory().createDocument();
    // Act + Assert
    expect(() => resolver.saveTheme(organizationId, { document }, {})).toThrow(IdentityErrorCode.UNAUTHORIZED);
    expect(save.execute).not.toHaveBeenCalled();
  });
});
