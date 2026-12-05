export const PasswordResetDeliveryProvider = Symbol('PasswordResetDelivery');

export interface PasswordResetMessage {
  readonly deliveryId: string;
  readonly email: string;
  readonly token: string;
  readonly locale: string;
  readonly expiresAt: Date;
}

export interface PasswordResetDelivery {
  pending(deliveryId: string): Promise<PasswordResetMessage | null>;
  delivered(deliveryId: string): Promise<void>;
  removeExpired(): Promise<void>;
}

export interface PasswordResetDeliveryJob {
  readonly version: 1;
  readonly deliveryId: string;
}
