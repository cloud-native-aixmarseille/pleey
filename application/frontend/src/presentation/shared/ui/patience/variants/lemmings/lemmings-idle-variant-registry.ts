import { bananaIdleConfig } from './animations/lemming-banana';
import { emoteIdleConfig } from './animations/lemming-emote-config';
import { jetpackIdleConfig } from './animations/lemming-jetpack';
import { portalIdleConfig } from './animations/lemming-portal';
import { trumpetIdleConfig } from './animations/lemming-trumpet';
import type { IdleVariantConfig } from './idle-variant-config';

export const IDLE_VARIANT_REGISTRY: ReadonlyArray<IdleVariantConfig> = [
  emoteIdleConfig,
  jetpackIdleConfig,
  bananaIdleConfig,
  trumpetIdleConfig,
  portalIdleConfig,
];
