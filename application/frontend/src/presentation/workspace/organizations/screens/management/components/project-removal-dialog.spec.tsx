import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MediaSubmissionFixtureFactory } from '../../../../../../test-utils/fixtures/media-submission-fixture-factory';
import { ProjectFixtureFactory } from '../../../../../../test-utils/fixtures/project-fixture-factory';
import { coerceUuidV7TestValue } from '../../../../../../test-utils/fixtures/uuid-v7-test-value';
import { OrganizationIdentifierMockFactory } from '../../../../../../test-utils/mocks/organization-identifier-mock-factory';
import { ProjectIdentifierMockFactory } from '../../../../../../test-utils/mocks/project-identifier-mock-factory';
import { renderWithUiProvider } from '../../../../../../test-utils/render-with-ui-provider';
import { PlayableItemEditorValidator } from '../../../../../game/types/shared/management/playable-item-editor-validator';
import { provideWorkspaceDependencies } from '../../../../shared/contexts/workspace-dependencies-context';
import { ProjectRemovalDialog } from './project-removal-dialog';

const projectFixtureFactory = new ProjectFixtureFactory();
const gameTypeParser = {
  parseOrNull: () => null,
};
const organizationIdentifier = new OrganizationIdentifierMockFactory().create();
const projectIdentifier = new ProjectIdentifierMockFactory().create();
const organizationFormFacade = {} as never;
const playableItemEditorValidator = new PlayableItemEditorValidator(new PlayableContentValuePolicy());
const projectFormFacade = {} as never;

describe('ProjectRemovalDialog', () => {
  it('renders migration options and delegates selection and confirmation', async () => {
    // Arrange
    const user = userEvent.setup();
    const onMigrationProjectChange = vi.fn();
    const onConfirm = vi.fn();

    // Act
    renderWithUiProvider(
      provideWorkspaceDependencies(
        <ProjectRemovalDialog
          availableMigrationProjects={[
            projectFixtureFactory.createProject({
              id: projectIdentifier.parse(coerceUuidV7TestValue(21)),
              name: 'Target project',
              description: null,
              organizationId: organizationIdentifier.parse(coerceUuidV7TestValue(5)),
              createdAt: '2026-04-02T10:00:00.000Z',
            }),
          ]}
          cancelLabel="Cancel"
          confirmDisabled={false}
          confirmLabel="Remove project"
          description="Move the games before deleting."
          emptyLabel="No projects available"
          hasMoreMigrationProjects={false}
          isDeletingProject={false}
          isLoadingMigrationProjects={false}
          isLoadingMoreMigrationProjects={false}
          isOpen
          label="Migration target"
          loadingLabel="Loading projects"
          message="This action cannot be undone."
          migrationProjectId={null}
          onCancel={vi.fn()}
          onConfirm={onConfirm}
          onMigrationProjectChange={onMigrationProjectChange}
          onMigrationProjectLoadMore={vi.fn()}
          onMigrationProjectSearchChange={vi.fn()}
          noResultsLabel="No matching projects"
          placeholder="Select a project"
          searchLabel="Search projects"
          searchPlaceholder="Search projects"
          selectedMigrationProjectLabel={null}
          title="Remove project"
        />,
        {
          gameTypeParser,
          organizationFormFacade,
          themeManagementFacade: {} as never,
          mediaRecovery: new MediaSubmissionFixtureFactory().create().recovery,
          organizationIdentifier,
          playableItemEditorValidator,
          projectFormFacade,
          projectIdentifier,
        },
      ),
    );

    // Assert
    expect(screen.getByText('This action cannot be undone.')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Migration target'));
    await user.type(screen.getByLabelText('Search projects'), 'Target');
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('button', { name: 'Remove project' }));

    expect(onMigrationProjectChange).toHaveBeenCalledWith(projectIdentifier.parse(coerceUuidV7TestValue(21)));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders an empty migration selector when no migration targets are available', async () => {
    // Arrange
    const user = userEvent.setup();

    renderWithUiProvider(
      provideWorkspaceDependencies(
        <ProjectRemovalDialog
          availableMigrationProjects={[]}
          cancelLabel="Cancel"
          confirmDisabled
          confirmLabel="Remove project"
          description="Move the games before deleting."
          emptyLabel="No projects available"
          hasMoreMigrationProjects={false}
          isDeletingProject={false}
          isLoadingMigrationProjects={false}
          isLoadingMoreMigrationProjects={false}
          isOpen
          label="Migration target"
          loadingLabel="Loading projects"
          message="This action cannot be undone."
          migrationProjectId={null}
          onCancel={vi.fn()}
          onConfirm={vi.fn()}
          onMigrationProjectChange={vi.fn()}
          onMigrationProjectLoadMore={vi.fn()}
          onMigrationProjectSearchChange={vi.fn()}
          noResultsLabel="No matching projects"
          placeholder="Select a project"
          searchLabel="Search projects"
          searchPlaceholder="Search projects"
          selectedMigrationProjectLabel={null}
          title="Remove project"
        />,
        {
          gameTypeParser,
          organizationFormFacade,
          themeManagementFacade: {} as never,
          mediaRecovery: new MediaSubmissionFixtureFactory().create().recovery,
          organizationIdentifier,
          playableItemEditorValidator,
          projectFormFacade,
          projectIdentifier,
        },
      ),
    );

    // Act
    await user.click(screen.getByLabelText('Migration target'));

    // Assert
    expect(screen.getByLabelText('Migration target')).toBeInTheDocument();
    expect(screen.getByText('No projects available')).toBeInTheDocument();
  });
});
