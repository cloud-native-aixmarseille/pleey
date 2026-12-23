import type { GameType } from '@pleey/domain/game';
import { createContext, createElement, type ReactElement, type ReactNode, useContext } from 'react';
import { MediaProcessingFacade } from '../../../../application/media/facades/media-processing.facade';
import { OrganizationFormFacade } from '../../../../application/workspace/organizations/facades/organization-form.facade';
import { ProjectFormFacade } from '../../../../application/workspace/projects/facades/project-form.facade';
import { ThemeManagementFacade } from '../../../../application/workspace/themes/facades/theme-management.facade';
import type { OrganizationId } from '../../../../domains/organization/entities/organization';
import type { ProjectId } from '../../../../domains/project/entities/project';
import { PresentationRuntimeDependencyProviderRequiredError } from '../../../../domains/shared/errors/presentation-runtime-dependency-provider-required-error.js';
import { PlayableItemEditorValidator } from '../../../game/types/shared/management/playable-item-editor-validator';

interface OrganizationIdentifierParser {
  parseOrNull(value: unknown): OrganizationId | null;
}

interface ProjectIdentifierParser {
  parseOrNull(value: unknown): ProjectId | null;
}

interface GameTypeParser {
  parseOrNull(value: unknown): GameType | null;
}

export interface WorkspaceDependencies {
  readonly mediaRecovery: MediaProcessingFacade;
  readonly themeManagementFacade: ThemeManagementFacade;
  readonly gameTypeParser: GameTypeParser;
  readonly organizationFormFacade: OrganizationFormFacade;
  readonly organizationIdentifier: OrganizationIdentifierParser;
  readonly playableItemEditorValidator: PlayableItemEditorValidator;
  readonly projectFormFacade: ProjectFormFacade;
  readonly projectIdentifier: ProjectIdentifierParser;
}

const WorkspaceDependenciesContext = createContext<WorkspaceDependencies | null>(null);

export function provideWorkspaceDependencies(children: ReactNode, value: WorkspaceDependencies): ReactElement {
  return createElement(WorkspaceDependenciesContext.Provider, { value }, children);
}

export function useWorkspaceDependencies(): WorkspaceDependencies {
  const dependencies = useContext(WorkspaceDependenciesContext);

  if (!dependencies) {
    throw new PresentationRuntimeDependencyProviderRequiredError({
      consumer: 'useWorkspaceDependencies',
      contextName: 'WorkspaceDependenciesContext',
    });
  }

  return dependencies;
}
