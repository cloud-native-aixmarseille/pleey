import type { PredictionPromptId } from '@pleey/domain/game';
import type { PlayableContentManagementGateway } from '../../../../../../application/game/types/shared/gateways/playable-management.gateway';
import { PresentationRedirect, usePresentationParams } from '../../../../../shared/routing/router';
import { PlayableContentManagementScreen } from '../../../shared/management/playable-content-management-screen';
import type { ManagementGameTypeIdParser } from '../../../shared/management/playable-content-management-types.js';

interface PredictionManagementScreenProps {
  readonly gateway: PlayableContentManagementGateway<PredictionPromptId>;
  readonly gameTypeIdentifier: ManagementGameTypeIdParser;
}

export function PredictionManagementScreen({ gameTypeIdentifier, gateway }: PredictionManagementScreenProps) {
  const params = usePresentationParams<'predictionId'>();
  const predictionId = gameTypeIdentifier.parseOrNull(params.predictionId);

  if (predictionId === null) {
    return <PresentationRedirect to="/workspace/dashboard" />;
  }

  return (
    <PlayableContentManagementScreen
      gameTypeId={predictionId}
      gateway={gateway}
      translationRoot="game.types.prediction.management"
    />
  );
}
