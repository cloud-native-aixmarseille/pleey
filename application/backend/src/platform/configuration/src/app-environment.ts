import { readFileSync } from 'node:fs';
import process from 'node:process';
import { AppConfigurationError } from './app-configuration-error.js';

type EnvironmentSource = NodeJS.ProcessEnv;

export class AppEnvironment {
  constructor(private readonly values: EnvironmentSource = process.env) {}

  has(name: string): boolean {
    return this.values[name] !== undefined || this.values[`${name}_FILE`] !== undefined;
  }

  getBooleanOrDefault(name: string, defaultValue: boolean): boolean {
    return this.has(name) ? this.getBoolean(name) : defaultValue;
  }

  /** Preserve explicit empty/malformed values so configuration validators can reject them. */
  getNamespace(prefix: string): Readonly<Record<string, string | undefined>> {
    return Object.freeze(Object.fromEntries(Object.entries(this.values).filter(([key]) => key.startsWith(prefix))));
  }

  getOptionalString(name: string): string | undefined {
    const direct = this.normalizeValue(this.values[name]);
    if (direct) {
      return direct;
    }

    const filePath = this.normalizeValue(this.values[`${name}_FILE`]);
    if (!filePath) {
      return undefined;
    }

    return this.readSecretFile(name, filePath);
  }

  getRequiredString(name: string): string {
    const value = this.getOptionalString(name);
    if (!value) {
      throw new AppConfigurationError(`${name} environment variable is not defined`);
    }

    return value;
  }

  getRequiredStringAllowEmpty(name: string): string {
    const direct = this.values[name];
    if (direct !== undefined) return direct.trim();
    const filePath = this.normalizeValue(this.values[`${name}_FILE`]);
    if (filePath) return this.readSecretFile(name, filePath, true);
    throw new AppConfigurationError(`${name} environment variable is not defined`);
  }

  private normalizeValue(value: string | undefined): string | undefined {
    if (value === undefined) {
      return undefined;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  private readSecretFile(name: string, filePath: string, allowEmpty = false): string {
    let contents: string;
    try {
      contents = readFileSync(filePath, { encoding: 'utf8' });
    } catch {
      throw new AppConfigurationError(`${name}_FILE could not be read`);
    }
    const trimmed = contents.trim();
    if (!allowEmpty && trimmed.length === 0) {
      throw new AppConfigurationError(`${name}_FILE is empty`);
    }

    return trimmed;
  }

  getBoolean(name: string): boolean {
    const raw = this.getRequiredString(name);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    throw new AppConfigurationError(`${name} must be 'true' or 'false'`);
  }

  getPositiveInteger(name: string): number {
    const raw = this.getRequiredString(name);
    const parsed = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(parsed) || parsed <= 0)
      throw new AppConfigurationError(`${name} must be a positive safe integer`);
    return parsed;
  }

  getBoundedInteger(name: string, minimum: number, maximum: number): number {
    const value = this.getPositiveInteger(name);
    if (value < minimum || value > maximum)
      throw new AppConfigurationError(`${name} must be between ${minimum} and ${maximum}`);
    return value;
  }

  getPort(name: string): number {
    const port = this.getPositiveInteger(name);
    if (port > 65535) throw new AppConfigurationError(`${name} must be between 1 and 65535`);
    return port;
  }
}
