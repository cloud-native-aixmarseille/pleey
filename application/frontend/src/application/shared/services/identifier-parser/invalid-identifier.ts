import type { InvalidIdentifierHandler } from '@pleey/domain/identifier';
import { InvalidIdentifierValueError } from '../../../../domains/shared/errors/invalid-identifier-value-error.js';

export const invalidIdentifier: InvalidIdentifierHandler = {
  invalid(context): never {
    throw new InvalidIdentifierValueError({ ...context });
  },
};
