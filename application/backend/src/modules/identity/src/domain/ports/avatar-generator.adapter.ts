import { type Media } from '@pleey/backend-media/contracts';

export const AvatarGeneratorAdapterProvider = Symbol('AvatarGeneratorAdapter');

export interface AvatarGeneratorAdapter {
  generateAvatar(seed: string): Media;
}
