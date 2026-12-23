import {
  PARTY_RUNTIME_NOTICE_KINDS as PartyRuntimeNoticeKind,
  type PartyRuntimeNoticeKind as RuntimeNoticeKind,
} from '@pleey/domain/party';
import { injectable } from 'inversify';

@injectable()
export class PlayerRuntimeNoticeMessageResolver {
  resolve(kind: RuntimeNoticeKind): string {
    switch (kind) {
      case PartyRuntimeNoticeKind.RestartStage:
        return 'game.party.player.route.runtimeRestartStageToast';
      case PartyRuntimeNoticeKind.RewindParty:
        return 'game.party.player.route.runtimeRewindPartyToast';
      case PartyRuntimeNoticeKind.RewindStage:
        return 'game.party.player.route.runtimeRewindStageToast';
    }
  }
}
