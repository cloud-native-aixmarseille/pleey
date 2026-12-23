import { roundExecutions, scores } from '@pleey/backend-database/schema';
import { PartyRoundState } from '@pleey/domain/party';
import { and, eq, isNull, or } from 'drizzle-orm';

// SQL projection of the party scoring rule for both live totals and personal history.
// A retained aggregate has no native round. Rewound rounds can be closed but excluded.
export const countedScore = and(
  isNull(scores.deletedAt),
  or(
    isNull(scores.roundExecutionId),
    and(eq(roundExecutions.state, PartyRoundState.CLOSED), eq(roundExecutions.scoringExcluded, false)),
  ),
);
