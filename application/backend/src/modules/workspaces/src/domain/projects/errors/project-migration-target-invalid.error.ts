import { ProjectErrorCode } from '../enums/project-error-code.enum.js';
import { ProjectError } from './project.error.js';

export class ProjectMigrationTargetInvalidError extends ProjectError {
  constructor(context?: Record<string, unknown>) {
    super(ProjectErrorCode.PROJECT_MIGRATION_TARGET_INVALID, context);
  }
}
