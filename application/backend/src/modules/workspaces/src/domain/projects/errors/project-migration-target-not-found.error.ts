import { ProjectErrorCode } from '../enums/project-error-code.enum.js';
import { ProjectError } from './project.error.js';

export class ProjectMigrationTargetNotFoundError extends ProjectError {
  constructor(context?: Record<string, unknown>) {
    super(ProjectErrorCode.PROJECT_MIGRATION_TARGET_NOT_FOUND, context);
  }
}
