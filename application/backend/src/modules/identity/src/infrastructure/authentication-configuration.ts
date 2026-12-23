export interface AuthenticationConfiguration {
  readonly publicOrigin: string;
  readonly secret: string;
  readonly trustedOrigins: readonly string[];
  readonly resetTokenLifetimeSeconds: number;
}
export const NativeAuthenticationProvider = Symbol('NativeAuthentication');
