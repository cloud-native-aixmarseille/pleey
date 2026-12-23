import type {
  ApplicationShellConfig,
  ApplicationShellConfigPort,
} from '../../application/shared/ports/application-shell-config.port';

export class ApplicationShellConfigAdapter implements ApplicationShellConfigPort {
  constructor(private readonly configuration: ApplicationShellConfig) {}

  async loadApplicationShellConfig(): Promise<ApplicationShellConfig> {
    return this.configuration;
  }
}
