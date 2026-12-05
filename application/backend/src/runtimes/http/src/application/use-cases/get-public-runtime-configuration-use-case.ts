import type { CapabilityValues } from '@pleey/domain/capabilities';

export interface PublicRuntimeConfiguration {
  readonly contractVersion: 1;
  readonly appVersion: string;
  readonly feedbackUrl: string;
  readonly capabilities: CapabilityValues;
}

export class GetPublicRuntimeConfigurationUseCase {
  constructor(private readonly configuration: PublicRuntimeConfiguration) {}

  execute(): PublicRuntimeConfiguration {
    return {
      contractVersion: 1,
      appVersion: this.configuration.appVersion,
      feedbackUrl: this.configuration.feedbackUrl,
      capabilities: this.configuration.capabilities,
    };
  }
}
