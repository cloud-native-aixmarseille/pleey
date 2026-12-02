import { type UserId } from '@pleey/domain/identity';

export interface PartyHost {
  readonly avatarUri: string | null;
  readonly userId: UserId;
  readonly username: string;
}
