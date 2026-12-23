import { type DomainErrorDefinition } from '../../shared/errors/domain-error';

export enum AuthErrorCode {
  INVALID_RESPONSE = 'auth.errors.invalidResponse',
  INVALID_CREDENTIALS = 'auth.errors.invalidCredentials',
  REGISTRATION_FAILED = 'auth.errors.registrationFailed',
  UNAUTHORIZED = 'auth.errors.unauthorized',
  SESSION_UNAVAILABLE = 'auth.errors.sessionUnavailable',
  WEB_LOCKS_REQUIRED = 'auth.errors.webLocksRequired',
  SESSION_CHANGED = 'auth.errors.sessionChanged',
  SIGN_OUT_REQUIRED = 'auth.errors.signOutRequired',
  RATE_LIMITED = 'auth.errors.rateLimited',
  INVALID_RESET_TOKEN = 'auth.errors.invalidResetToken',
  LINK_PENDING = 'auth.errors.linkPending',
  LINK_CHOICE_REQUIRED = 'auth.errors.linkChoiceRequired',
  GENERIC = 'auth.errors.generic',
}

export const AUTH_ERROR_DEFINITIONS: Readonly<Record<AuthErrorCode, DomainErrorDefinition<AuthErrorCode>>> = {
  [AuthErrorCode.INVALID_RESPONSE]: {
    code: AuthErrorCode.INVALID_RESPONSE,
    message: 'auth.errors.invalidResponse',
    messageKey: 'auth.errors.invalidResponse',
  },
  [AuthErrorCode.INVALID_CREDENTIALS]: {
    code: AuthErrorCode.INVALID_CREDENTIALS,
    message: 'auth.errors.invalidCredentials',
    messageKey: 'auth.errors.invalidCredentials',
  },
  [AuthErrorCode.REGISTRATION_FAILED]: {
    code: AuthErrorCode.REGISTRATION_FAILED,
    message: 'auth.errors.registrationFailed',
    messageKey: 'auth.errors.registrationFailed',
  },
  [AuthErrorCode.UNAUTHORIZED]: {
    code: AuthErrorCode.UNAUTHORIZED,
    message: 'auth.errors.unauthorized',
    messageKey: 'auth.errors.unauthorized',
  },
  [AuthErrorCode.SESSION_UNAVAILABLE]: {
    code: AuthErrorCode.SESSION_UNAVAILABLE,
    message: 'auth.errors.sessionUnavailable',
    messageKey: 'auth.errors.sessionUnavailable',
  },
  [AuthErrorCode.WEB_LOCKS_REQUIRED]: {
    code: AuthErrorCode.WEB_LOCKS_REQUIRED,
    message: 'auth.errors.webLocksRequired',
    messageKey: 'auth.errors.webLocksRequired',
  },
  [AuthErrorCode.SESSION_CHANGED]: {
    code: AuthErrorCode.SESSION_CHANGED,
    message: 'auth.errors.sessionChanged',
    messageKey: 'auth.errors.sessionChanged',
  },
  [AuthErrorCode.SIGN_OUT_REQUIRED]: {
    code: AuthErrorCode.SIGN_OUT_REQUIRED,
    message: 'auth.errors.signOutRequired',
    messageKey: 'auth.errors.signOutRequired',
  },
  [AuthErrorCode.RATE_LIMITED]: {
    code: AuthErrorCode.RATE_LIMITED,
    message: 'auth.errors.rateLimited',
    messageKey: 'auth.errors.rateLimited',
  },
  [AuthErrorCode.INVALID_RESET_TOKEN]: {
    code: AuthErrorCode.INVALID_RESET_TOKEN,
    message: 'auth.errors.invalidResetToken',
    messageKey: 'auth.errors.invalidResetToken',
  },
  [AuthErrorCode.LINK_PENDING]: {
    code: AuthErrorCode.LINK_PENDING,
    message: 'auth.errors.linkPending',
    messageKey: 'auth.errors.linkPending',
  },
  [AuthErrorCode.LINK_CHOICE_REQUIRED]: {
    code: AuthErrorCode.LINK_CHOICE_REQUIRED,
    message: 'auth.errors.linkChoiceRequired',
    messageKey: 'auth.errors.linkChoiceRequired',
  },
  [AuthErrorCode.GENERIC]: {
    code: AuthErrorCode.GENERIC,
    message: 'auth.errors.generic',
    messageKey: 'auth.errors.generic',
  },
};
