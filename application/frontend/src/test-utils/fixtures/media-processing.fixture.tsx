import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { PlayableItemEditorValidator } from '../../presentation/game/types/shared/management/playable-item-editor-validator';
import { type AuthContextValue, AuthProvider } from '../../presentation/identity/contexts/auth-context';
import { CapabilitiesProvider } from '../../presentation/shared/contexts/capabilities-context';
import { useMediaProcessing } from '../../presentation/shared/media/use-media-processing';
import { provideWorkspaceDependencies } from '../../presentation/workspace/shared/contexts/workspace-dependencies-context';
import { AuthContextMockFactory } from '../mocks/auth-context-mock-factory';
import { MediaSubmissionFixtureFactory } from './media-submission-fixture-factory';
import { runtimeConfigurationFixture } from './runtime-configuration-fixture';
export class MediaProcessingFixture {
  readonly media = new MediaSubmissionFixtureFactory().create();
  auth: AuthContextValue = new AuthContextMockFactory().createAuthenticatedValue();
  readonly context = 'question:fixture';
  remember() {
    if (!this.auth.identity) throw new Error('Authenticated fixture required');
    return this.media.recovery.begin(
      this.auth.identity.userId,
      this.context,
      this.media.pending.target,
      this.media.pending.fileName,
    );
  }
  render() {
    const Wrapper = ({ children }: PropsWithChildren) => (
      <AuthProvider value={this.auth}>
        <CapabilitiesProvider value={runtimeConfigurationFixture.capabilities}>
          {provideWorkspaceDependencies(children, {
            mediaRecovery: this.media.recovery,
            themeManagementFacade: {} as never,
            organizationFormFacade: {} as never,
            projectFormFacade: {} as never,
            gameTypeParser: { parseOrNull: () => null },
            organizationIdentifier: { parseOrNull: () => null },
            projectIdentifier: { parseOrNull: () => null },
            playableItemEditorValidator: new PlayableItemEditorValidator(new PlayableContentValuePolicy()),
          })}
        </CapabilitiesProvider>
      </AuthProvider>
    );
    return renderHook(() => useMediaProcessing(this.context, this.media.pending.target), { wrapper: Wrapper });
  }
}
