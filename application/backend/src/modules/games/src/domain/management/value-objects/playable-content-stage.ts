export interface PlayableContentStage {
  readonly id: string;
  readonly text: string;
  readonly timeLimitSeconds: number | null;
  readonly points: number;
  readonly stagePosition: number;
  readonly preserveActionOrder?: boolean;
  readonly media?: { readonly id: string; readonly mimeType: string; readonly uri: string } | null;
  readonly actions: readonly {
    readonly id: string;
    readonly text: string;
    readonly isCorrect: boolean;
    readonly booleanValue?: boolean;
  }[];
}
