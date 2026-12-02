import { Inject, Injectable } from '@nestjs/common';
import type { GuestId } from '@pleey/domain/identity';
import { type GuestRepository, GuestRepositoryProvider } from '../../../domain/ports/guest.repository.js';

interface GuestProfile {
  readonly id: GuestId;
  readonly username: string;
  readonly avatarSeed: string;
}

@Injectable()
export class GuestProfiles {
  constructor(@Inject(GuestRepositoryProvider) private readonly guests: GuestRepository) {}

  async findById(id: GuestId): Promise<GuestProfile | null> {
    const guest = await this.guests.findById(id);
    return guest ? { id: guest.id, username: guest.username, avatarSeed: guest.avatarSeed } : null;
  }

  async create(profile: GuestProfile): Promise<void> {
    await this.guests.create(profile);
  }

  async upsert(profile: GuestProfile): Promise<void> {
    await this.guests.upsert(profile);
  }
}
