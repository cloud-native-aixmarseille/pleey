export type IdleVariant = 'emote' | 'jetpack' | 'banana' | 'trumpet' | 'portal';

export interface IdleVariantConfig {
  readonly durationMs: number;
  readonly emotes: ReadonlyArray<string> | null;
  readonly jitterMs: number;
  readonly variant: IdleVariant;
}
