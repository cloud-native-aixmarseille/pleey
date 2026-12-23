import { Inject, Injectable } from '@nestjs/common';
import { type PartyReceiptRetention, PartyReceiptRetentionProvider } from '../ports/party-receipt-retention.js';

@Injectable()
export class PurgePartyReceiptsUseCase {
  constructor(@Inject(PartyReceiptRetentionProvider) private readonly retention: PartyReceiptRetention) {}

  async execute(signal: AbortSignal): Promise<void> {
    for (let batch = 0; batch < 10; batch++) {
      signal.throwIfAborted();
      if ((await this.retention.removeSettled({ minimumAgeMs: 24 * 60 * 60 * 1000, limit: 1000 })) < 1000) break;
    }
  }
}
