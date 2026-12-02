import { Injectable } from '@nestjs/common';
import { StringIdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { PartyPin } from '@pleey/domain/party';

@Injectable()
export class PartyPinIdentifier extends StringIdentifierParser<PartyPin> {
  constructor() {
    super('PartyPin');
  }

  protected override normalize(value: string): string {
    return value.trim().toUpperCase();
  }
}
