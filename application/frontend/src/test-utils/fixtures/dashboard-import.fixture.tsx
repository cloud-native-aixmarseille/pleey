import { renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import type { ImportSubmission } from '../../domains/game/imports/import-submission';
import type { AuthContextValue } from '../../presentation/identity/contexts/auth-context';
import { AuthProvider } from '../../presentation/identity/contexts/auth-context';
import { CapabilitiesProvider } from '../../presentation/shared/contexts/capabilities-context';
import { PresentationRoutingProvider } from '../../presentation/shared/routing/router';
import { useDashboardImport } from '../../presentation/workspace/dashboard/screens/home/use-dashboard-import';
import { AuthContextMockFactory } from '../mocks/auth-context-mock-factory';
import { DashboardHomeActionsFacadeMockFactory } from '../mocks/dashboard-home-actions-facade-mock-factory';
import { RoutingMockFactory } from '../mocks/routing-mock-factory';
import { ImportSubmissionFixtureFactory } from './import-submission-fixture-factory';
import { runtimeConfigurationFixture } from './runtime-configuration-fixture';

export class DashboardImportFixture {
  readonly imports = new ImportSubmissionFixtureFactory().create();
  auth: AuthContextValue = new AuthContextMockFactory().createAuthenticatedValue();
  capabilities = runtimeConfigurationFixture.capabilities;
  readonly routing = new RoutingMockFactory().createRoutingPort();
  readonly actions = new DashboardHomeActionsFacadeMockFactory().create({ imports: this.imports.recovery });
  readonly gameTypes = [
    {
      key: this.imports.pending.gameType,
      badge: 'QZ',
      iconKey: 'quiz',
      titleKey: 'quiz',
      descriptionKey: 'quiz',
      managementRoutePath: '/quizzes',
    },
  ];
  pendingLookup() {
    let resolve!: (receipt: ImportSubmission | null) => void;
    const promise = new Promise<ImportSubmission | null>((complete) => {
      resolve = complete;
    });
    return { promise, resolve };
  }
  remember() {
    if (!this.auth.identity) throw new Error('Authenticated fixture required');
    return this.imports.recovery.begin(this.auth.identity.userId, this.imports.pending.projectId, this.imports.pending);
  }
  render() {
    const Wrapper = ({ children }: PropsWithChildren) => (
      <AuthProvider value={this.auth}>
        <CapabilitiesProvider value={this.capabilities}>
          <PresentationRoutingProvider value={this.routing}>{children}</PresentationRoutingProvider>
        </CapabilitiesProvider>
      </AuthProvider>
    );
    return renderHook(() => useDashboardImport(this.actions, this.imports.pending.projectId, this.gameTypes), {
      wrapper: Wrapper,
    });
  }
}
