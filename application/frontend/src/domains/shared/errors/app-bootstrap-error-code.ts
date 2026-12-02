import type { DomainErrorDefinition } from './domain-error';

export enum AppBootstrapErrorCode {
  RUNTIME_CONFIGURATION_UNAVAILABLE = 'RUNTIME_CONFIGURATION_UNAVAILABLE',
  ROOT_ELEMENT_NOT_FOUND = 'ROOT_ELEMENT_NOT_FOUND',
}

export const APP_BOOTSTRAP_ERROR_DEFINITIONS: Readonly<
  Record<AppBootstrapErrorCode, DomainErrorDefinition<AppBootstrapErrorCode>>
> = {
  [AppBootstrapErrorCode.RUNTIME_CONFIGURATION_UNAVAILABLE]: {
    code: AppBootstrapErrorCode.RUNTIME_CONFIGURATION_UNAVAILABLE,
    message: 'RUNTIME_CONFIGURATION_UNAVAILABLE',
    messageKey: 'shared.bootstrap.unavailable',
  },
  [AppBootstrapErrorCode.ROOT_ELEMENT_NOT_FOUND]: {
    code: AppBootstrapErrorCode.ROOT_ELEMENT_NOT_FOUND,
    message: 'ROOT_ELEMENT_NOT_FOUND',
    messageKey: 'ROOT_ELEMENT_NOT_FOUND',
  },
};
