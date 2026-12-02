import { ProjectErrorCode } from '../enums/project-error-code.enum.js';
import { ProjectError } from './project.error.js';

export class ProjectNotFoundError extends ProjectError {
  constructor(context?: Record<string, unknown>) {
    super(ProjectErrorCode.PROJECT_NOT_FOUND, context);
  }
}
