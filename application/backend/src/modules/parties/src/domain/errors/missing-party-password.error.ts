import { GameValidationFailedError } from '@pleey/backend-games/contracts';

export class MissingPartyPasswordError extends GameValidationFailedError {}
