export enum Capability {
  EMAIL = "email",
  MEDIA = "media",
  IMPORTS = "imports",
  CAPTCHA = "captcha",
  DISTRIBUTED_PARTIES = "distributed-parties",
}
export const CAPABILITY_KEYS: readonly Capability[] = Object.values(Capability);
export type CapabilityValues = Readonly<Record<Capability, boolean>>;
export const CapabilityErrorCode = { DISABLED: "CAPABILITY_DISABLED" } as const;

export function isCapabilityValues(value: unknown): value is CapabilityValues {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === CAPABILITY_KEYS.length &&
    CAPABILITY_KEYS.every((key) => key in value && typeof Reflect.get(value, key) === "boolean")
  );
}
