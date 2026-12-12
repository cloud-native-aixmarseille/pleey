import { AppConfigurationError } from './app-configuration-error.js';
import { AppEnvironment } from './app-environment.js';

export interface FleetControlConnectionConfiguration {
  readonly url: string;
  readonly token: string;
}

export class FleetControlConfiguration {
  constructor(private readonly environment: AppEnvironment) {}
  read(): FleetControlConnectionConfiguration {
    const url = new URL(this.environment.getRequiredString('FLEET_CONTROL_URL'));
    const token = this.environment.getRequiredString('FLEET_CONTROL_TOKEN');
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/' ||
      Buffer.byteLength(token, 'utf8') < 32
    )
      throw new AppConfigurationError('Fleet control requires an HTTP(S) origin and a secret of at least 32 bytes');
    return { url: url.origin, token };
  }
}
