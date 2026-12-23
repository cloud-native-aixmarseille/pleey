import { Capability } from '@pleey/domain/capabilities';
import type { ApplicationRuntimeConfiguration } from '../../application/shared/ports/runtime-configuration';

export const runtimeConfigurationFixture: ApplicationRuntimeConfiguration = {
  appVersion: 'test',
  feedbackUrl: '',
  capabilities: {
    [Capability.EMAIL]: true,
    [Capability.MEDIA]: true,
    [Capability.IMPORTS]: true,
    [Capability.CAPTCHA]: true,
    [Capability.DISTRIBUTED_PARTIES]: false,
  },
};
