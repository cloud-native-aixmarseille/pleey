import { type Media } from '@pleey/backend-media/domain';
import { type UserId } from '@pleey/domain/identity';
import type { Request } from 'express';

export interface AuthenticatedRequest extends Request {
  user: {
    id: UserId;
    username: string;
    avatar: Media | null;
  };
}
