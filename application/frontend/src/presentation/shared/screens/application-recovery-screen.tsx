import { useParty } from '../../game/party/shared/contexts/party-context';
import { usePresentationTranslation } from '../i18n/use-presentation-translation';
import { usePresentationReload } from '../routing/router';
import { Button } from '../ui/actions/button';
import { StatusBanner } from '../ui/feedback/status-banner';
import { ContentStack } from '../ui/layout/containers';
import { SecondaryActionLink } from '../ui/navigation/links';

/** A page failure leaves the identity and native room owners mounted above this route. */
export function ApplicationRecoveryScreen() {
  const journey = useParty();
  const reload = usePresentationReload();
  const { t } = usePresentationTranslation();
  return (
    <main>
      <ContentStack gap="sm">
        <StatusBanner tone="warning">{t('shared.bootstrap.pageUnavailable')}</StatusBanner>
        {!journey.canReload && <p>{t('shared.bootstrap.waitBeforeReload')}</p>}
        <Button
          disabled={!journey.canReload}
          onClick={() => {
            if (journey.canReload) reload();
          }}
        >
          {t('shared.bootstrap.reload')}
        </Button>
        {journey.party && (
          <SecondaryActionLink to={`/party/${journey.party.partyId}`}>
            {t('game.party.connection.returnParty')}
          </SecondaryActionLink>
        )}
        <SecondaryActionLink to="/">{t('game.party.connection.returnHome')}</SecondaryActionLink>
      </ContentStack>
    </main>
  );
}
