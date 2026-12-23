import { createHash } from 'node:crypto';
import { StringIdentifierParser } from '../application/services/identifier-parser/string-identifier-parser.js';
import { UuidV7IdentifierParser } from '../application/services/identifier-parser/uuid-v7-identifier-parser.js';

class TestUuid<T> extends UuidV7IdentifierParser<T> {
  constructor() {
    super('TestIdentifier');
  }
}
class TestPartyPin extends StringIdentifierParser<PartyPin> {
  constructor() {
    super('PartyPin');
  }
  protected override normalize(value: string) {
    return value.trim().toUpperCase();
  }
}

import type { GameId } from '@pleey/domain/game';
import type { GuestId, UserId } from '@pleey/domain/identity';
import { type MediaId } from '@pleey/domain/media';
import type { OrganizationId, OrganizationMemberId } from '@pleey/domain/organization';
import type { PartyActionId, PartyId, PartyPin, PartyStageId } from '@pleey/domain/party';
import type { ProjectId } from '@pleey/domain/project';

class BackendTestIdentifiers {
  private toUuidV7(value: number | string): string {
    const seed = createHash('sha256').update(String(value)).digest('hex').slice(0, 32);

    return `${seed.slice(0, 8)}-${seed.slice(8, 12)}-7${seed.slice(13, 16)}-8${seed.slice(17, 20)}-${seed.slice(20, 32)}`;
  }

  game(value: number | string) {
    return new TestUuid<GameId>().parse(this.toUuidV7(value));
  }

  guest(value: number | string) {
    return new TestUuid<GuestId>().parse(this.toUuidV7(value));
  }

  media(value: number | string): MediaId {
    return this.toUuidV7(value) as MediaId;
  }

  organization(value: number | string) {
    return new TestUuid<OrganizationId>().parse(this.toUuidV7(value));
  }

  organizationMember(value: number | string) {
    return new TestUuid<OrganizationMemberId>().parse(this.toUuidV7(value));
  }

  partyAction(value: number | string) {
    return new TestUuid<PartyActionId>().parse(this.toUuidV7(value));
  }

  party(value: number | string) {
    return new TestUuid<PartyId>().parse(this.toUuidV7(value));
  }

  partyPin(value: string) {
    return new TestPartyPin().parse(value);
  }

  partyStage(value: number | string) {
    return new TestUuid<PartyStageId>().parse(this.toUuidV7(value));
  }

  project(value: number | string) {
    return new TestUuid<ProjectId>().parse(this.toUuidV7(value));
  }

  user(value: number | string) {
    return new TestUuid<UserId>().parse(this.toUuidV7(value));
  }
}

export const backendTestIdentifiers = new BackendTestIdentifiers();
