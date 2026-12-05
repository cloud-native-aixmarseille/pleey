import { Inject, Injectable } from '@nestjs/common';
import { PartyNotFoundError } from '../../../domain/errors/party-not-found.error.js';
import { PartyPinIdentifier } from '../../shared/services/identifiers/party-pin-identifier.js';
import type { PartyConnectionIdentity } from '../ports/party-admission.js';
import { type PartyEntry, type PartyEntryReader, PartyEntryReaderProvider } from '../ports/party-entry-reader.js';

@Injectable()
export class FindPartyEntryUseCase {
  constructor(
    @Inject(PartyEntryReaderProvider) private readonly reader: PartyEntryReader,
    private readonly pins: PartyPinIdentifier,
  ) {}

  async execute(input: { readonly pin: string; readonly identity: PartyConnectionIdentity }): Promise<PartyEntry> {
    const entry = await this.reader.find(this.pins.parse(input.pin), input.identity);
    if (!entry) throw new PartyNotFoundError({ reason: 'entryUnavailable' });
    return entry;
  }
}
