export interface PartyObservationPlayer {
  readonly avatarUri: string | null;
  readonly correctStages: number;
  readonly participantId: string;
  readonly previousTotalScore: number;
  readonly previousCorrectStages: number;
  readonly isCurrentPlayer: boolean;
  readonly isLive: boolean;
  readonly totalScore: number;
  readonly username: string;
}
