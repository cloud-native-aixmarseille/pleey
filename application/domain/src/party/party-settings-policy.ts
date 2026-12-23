export interface PartySettings {
  readonly questionReadingTimeSeconds: number;
  readonly allowJoiningAfterStart: boolean;
  readonly allowOptionChangeAfterVoting: boolean;
  readonly randomizeOptionOrder: boolean;
  readonly randomizeStageOrder: boolean;
}

export const DEFAULT_PARTY_SETTINGS = {
  questionReadingTimeSeconds: 3,
  allowJoiningAfterStart: false,
  allowOptionChangeAfterVoting: true,
  randomizeOptionOrder: false,
  randomizeStageOrder: false,
} as const satisfies PartySettings;

export const PARTY_READING_TIME_LIMITS = { min: 0, max: 30 } as const;

interface PersistedPartySettings {
  readonly questionReadingTimeSeconds?: unknown;
  readonly allowJoiningAfterStart?: unknown;
  readonly allowOptionChangeAfterVoting?: unknown;
  readonly randomizeOptionOrder?: unknown;
  readonly randomizeStageOrder?: unknown;
}

export class PartySettingsPolicy {
  readonly defaults = DEFAULT_PARTY_SETTINGS;
  static readonly readingTimes = Object.freeze(
    Array.from(
      { length: PARTY_READING_TIME_LIMITS.max - PARTY_READING_TIME_LIMITS.min + 1 },
      (_, index) => PARTY_READING_TIME_LIMITS.min + index,
    ),
  );

  isValidReadingTime(value: unknown): value is number {
    return (
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= PARTY_READING_TIME_LIMITS.min &&
      value <= PARTY_READING_TIME_LIMITS.max
    );
  }

  normalizeOptional(source: unknown): PartySettings | null {
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      return null;
    }

    const record = source as PersistedPartySettings;

    return {
      questionReadingTimeSeconds: this.isValidReadingTime(record.questionReadingTimeSeconds)
        ? record.questionReadingTimeSeconds
        : this.defaults.questionReadingTimeSeconds,
      allowJoiningAfterStart: Boolean(record.allowJoiningAfterStart),
      allowOptionChangeAfterVoting: Boolean(record.allowOptionChangeAfterVoting),
      randomizeOptionOrder: Boolean(record.randomizeOptionOrder),
      randomizeStageOrder: Boolean(record.randomizeStageOrder),
    };
  }

  normalize(source: unknown): PartySettings {
    return this.normalizeOptional(source) ?? this.defaults;
  }

  copy(settings: PartySettings): PartySettings {
    return {
      questionReadingTimeSeconds: settings.questionReadingTimeSeconds,
      allowJoiningAfterStart: settings.allowJoiningAfterStart,
      allowOptionChangeAfterVoting: settings.allowOptionChangeAfterVoting,
      randomizeOptionOrder: settings.randomizeOptionOrder,
      randomizeStageOrder: settings.randomizeStageOrder,
    } satisfies PartySettings;
  }
}
