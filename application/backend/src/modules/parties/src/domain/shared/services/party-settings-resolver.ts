import { DEFAULT_PARTY_SETTINGS, type PartySettings, PartySettingsPolicy } from '@pleey/domain/party';
import { GameValidationFailedError } from '../../errors/index.js';

interface ResolvePartySettingsInput {
  readonly organizationDefaultSettings?: PartySettings | null;
  readonly projectDefaultSettings?: PartySettings | null;
  readonly settingsOverride?: Partial<PartySettings> | null;
}

export class PartySettingsResolver {
  private readonly policy = new PartySettingsPolicy();
  resolve({
    organizationDefaultSettings,
    projectDefaultSettings,
    settingsOverride,
  }: ResolvePartySettingsInput): PartySettings {
    const settings = {
      ...DEFAULT_PARTY_SETTINGS,
      ...(organizationDefaultSettings ?? {}),
      ...(projectDefaultSettings ?? {}),
      ...(settingsOverride ?? {}),
    };
    if (!this.policy.isValidReadingTime(settings.questionReadingTimeSeconds)) {
      throw new GameValidationFailedError({
        questionReadingTimeSeconds: settings.questionReadingTimeSeconds,
        reason: 'invalidQuestionReadingTime',
      });
    }
    return settings;
  }
}
