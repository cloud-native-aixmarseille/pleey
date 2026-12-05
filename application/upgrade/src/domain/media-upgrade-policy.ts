import { QuestionMediaPolicy } from '@pleey/backend-games/domain';
import { ThemeMediaPolicy } from '@pleey/backend-themes/domain';
import { LegacyMediaPurpose } from './legacy-media-purpose.js';
export class MediaUpgradePolicy {
  constructor(
    private readonly questions: QuestionMediaPolicy,
    private readonly themes: ThemeMediaPolicy,
  ) {}
  profile(purpose: LegacyMediaPurpose) {
    return purpose === LegacyMediaPurpose.QUESTION ? this.questions.profile : this.themes.profile;
  }
}
