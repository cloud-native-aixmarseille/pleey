import { type Media } from '@pleey/backend-media/domain';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { User, type UserId } from '../../../domain/entities/user.js';

export type UserFixtureParams = {
  id?: UserId;
  username?: string;
  email?: string;
  avatar?: Media | null;
  createdAt?: Date;
};

export const createUserFixture = (params: UserFixtureParams = {}): User => {
  return new User(
    params.id ?? backendTestIdentifiers.user(1),
    params.username ?? 'alice',
    params.email ?? 'alice@example.com',
    params.avatar ?? null,
    params.createdAt ?? new Date(Date.UTC(2025, 0, 1)),
  );
};
