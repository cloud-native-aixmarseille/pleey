import { Inject, Injectable } from '@nestjs/common';
import { type PasswordResetDelivery, PasswordResetDeliveryProvider } from '../ports/password-reset-delivery.js';
import { type RecoveryMail, RecoveryMailProvider } from '../ports/recovery-mail.js';

@Injectable()
export class SendPasswordResetUseCase {
  constructor(
    @Inject(PasswordResetDeliveryProvider) private readonly deliveries: PasswordResetDelivery,
    @Inject(RecoveryMailProvider) private readonly mail: RecoveryMail,
  ) {}

  async execute(deliveryId: string, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    const message = await this.deliveries.pending(deliveryId);
    if (!message) return;
    await this.mail.send(message, signal);
    // SMTP acceptance and this commit are separate. A retry may send the same link again.
    await this.deliveries.delivered(deliveryId);
  }
}
