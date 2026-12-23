import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { Project } from '../../../domain/projects/entities/project.js';

export function createProjectFixture(overrides: Partial<Project> = {}): Project {
  return new Project(
    overrides.id ?? backendTestIdentifiers.project(1),
    overrides.name ?? 'Project',
    overrides.description ?? null,
    overrides.organizationId ?? backendTestIdentifiers.organization(1),
    overrides.createdAt ?? new Date('2026-01-01T00:00:00Z'),
    overrides.defaultPartySettings ?? null,
    overrides.defaultThemeId ?? null,
  );
}
