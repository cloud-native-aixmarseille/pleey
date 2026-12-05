import { PartyRuntimePhase } from '@pleey/domain/party';
import type { PartyObservation } from '../../../../../domains/game/party/shared/entities/party-observation';

export function usePartyStageScoreboardSnapshot(party: PartyObservation) {
  return {
    players: party.players,
    previousPlayers:
      party.context?.lifecycle.phase === PartyRuntimePhase.RESULT
        ? party.players.map((player) => ({
            ...player,
            totalScore: player.previousTotalScore,
            correctStages: player.previousCorrectStages,
          }))
        : undefined,
  };
}
