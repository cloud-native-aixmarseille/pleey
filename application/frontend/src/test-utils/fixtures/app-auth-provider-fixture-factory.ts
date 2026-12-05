import { cleanStores } from 'nanostores';
import { onTestFinished, vi } from 'vitest';
import { AppAuthProviderFactory } from '../../app/bootstrap/modules/identity/app-auth-provider-factory';
import { UserIdentifier } from '../../application/identity/shared/services/identifiers/user-identifier';
import { IdentityLinkingPolicy } from '../../domains/identity/services/identity-linking-policy';
import { GraphqlClient } from '../../infrastructure/graphql/client/graphql-client';
import { IdentityLinkingHint } from '../../infrastructure/identity/identity-linking-hint';
import { NativeAuthRepository } from '../../infrastructure/identity/native-auth.repository';
import {
  NativeAuthenticationClient,
  type NativeBrowserSession,
} from '../../infrastructure/identity/native-authentication-client';
import { StoragePortMockFactory } from '../mocks/storage-port-mock-factory';
import { WorkspaceSelectionPortMockFactory } from '../mocks/workspace-selection-port-mock-factory';
import { AuthFixtureFactory } from './auth-fixture-factory';

export class AppAuthProviderFixtureFactory {
  session(anonymous = false, number = 1): NativeBrowserSession {
    const user = new AuthFixtureFactory().createUser({ id: number });
    const createdAt = new Date('2026-01-01T00:00:00Z');
    return {
      user: {
        id: user.id,
        name: user.username,
        email: user.email,
        emailVerified: false,
        isAnonymous: anonymous,
        createdAt,
        updatedAt: createdAt,
        image: null,
        avatarMediaId: null,
      },
      session: {
        id: `session-${number}`,
        token: `native-private-token-${number}`,
        userId: user.id,
        createdAt,
        updatedAt: createdAt,
        expiresAt: new Date('2099-01-01T00:00:00Z'),
        ipAddress: null,
        userAgent: null,
      },
    };
  }

  create(initial: NativeBrowserSession | null = this.session()) {
    let current = initial;
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json(current)));
    vi.stubGlobal('fetch', fetch);
    const authentication = new NativeAuthenticationClient();
    onTestFinished(() => cleanStores(authentication.client.$store.atoms.session));
    const repository = new NativeAuthRepository(
      authentication,
      new GraphqlClient(authentication),
      new UserIdentifier(),
    );
    const workspace = new WorkspaceSelectionPortMockFactory().create();
    const storage = new StoragePortMockFactory().create();
    const hint = new IdentityLinkingHint();
    const factory = new AppAuthProviderFactory(
      authentication,
      repository,
      hint,
      workspace,
      storage,
      new IdentityLinkingPolicy(),
    );
    const publish = (next: NativeBrowserSession | null, unavailable = false) => {
      current = next;
      const atom = authentication.client.$store.atoms.session;
      atom.set({
        ...atom.get(),
        data: next,
        isPending: false,
        isRefetching: false,
        error: unavailable ? { status: 503, statusText: 'Unavailable', message: 'Unavailable' } : null,
      });
    };
    return { factory, authentication, repository, workspace, storage, hint, fetch, publish };
  }
}
