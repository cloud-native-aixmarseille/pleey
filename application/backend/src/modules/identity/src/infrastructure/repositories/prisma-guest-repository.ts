import { Injectable } from '@nestjs/common';
import { type Guest as PrismaGuest } from '@pleey/backend-database/client';
import { PrismaService } from '@pleey/backend-database/runtime';
import type { GuestId } from '@pleey/domain/identity';
import { GuestIdentifier } from '../../application/shared/services/identifiers/guest-identifier.js';
import { Guest } from '../../domain/entities/guest.js';
import type { GuestRepository } from '../../domain/ports/guest.repository.js';

@Injectable()
export class PrismaGuestRepository implements GuestRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly guestIdentifier: GuestIdentifier,
  ) {}

  async create(data: { id: GuestId; username: string; avatarSeed: string }): Promise<Guest> {
    const guest = await this.prisma.guest.create({
      data: {
        id: data.id,
        username: data.username,
        avatarSeed: data.avatarSeed,
      },
    });

    return this.toDomain(guest);
  }

  async findById(id: GuestId): Promise<Guest | null> {
    const guest = await this.prisma.guest.findUnique({ where: { id } });
    return guest ? this.toDomain(guest) : null;
  }

  async upsert(data: { id: GuestId; username: string; avatarSeed: string }): Promise<Guest> {
    const guest = await this.prisma.guest.upsert({
      where: { id: data.id },
      create: {
        id: data.id,
        username: data.username,
        avatarSeed: data.avatarSeed,
      },
      update: {
        username: data.username,
        avatarSeed: data.avatarSeed,
      },
    });

    return this.toDomain(guest);
  }

  private toDomain(guest: PrismaGuest): Guest {
    return Guest.create({
      id: this.guestIdentifier.parse(guest.id),
      username: guest.username,
      avatarSeed: guest.avatarSeed,
      createdAt: guest.createdAt,
    });
  }
}
