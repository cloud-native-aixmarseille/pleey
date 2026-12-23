import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '@pleey/domain/identity';
import { type UserRepository, UserRepositoryProvider } from '../../../domain/ports/user.repository.js';

interface UserDirectoryEntry {
  readonly id: UserId;
}

@Injectable()
export class UserDirectory {
  constructor(@Inject(UserRepositoryProvider) private readonly users: UserRepository) {}

  async findByEmail(email: string): Promise<UserDirectoryEntry | null> {
    const user = await this.users.findByEmail(email);
    return user === null ? null : { id: user.id };
  }

  async findByUsername(username: string): Promise<UserDirectoryEntry | null> {
    const user = await this.users.findByUsername(username);
    return user === null ? null : { id: user.id };
  }
}
