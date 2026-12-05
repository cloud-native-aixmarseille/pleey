import { PartyCommandKind } from '@pleey/domain/party';
import { useEffect, useEffectEvent, useState } from 'react';
import { PartyJourneyStatus } from '../../../../../../application/game/party/shared/ports/party-journey';
import { IdentitySessionStatus } from '../../../../../../domains/identity/entities/identity-session-status';
import { useAuth } from '../../../../../identity/contexts/auth-context';
import { usePresentationTranslation } from '../../../../../shared/i18n/use-presentation-translation';
import { usePresentationReload } from '../../../../../shared/routing/router';
import { Button } from '../../../../../shared/ui/actions/button';
import { usePresentationToast } from '../../../../../shared/ui/feedback/presentation-toast';
import { StatusBanner } from '../../../../../shared/ui/feedback/status-banner';
import { usePresentationFeedbackChannel } from '../../../../../shared/ui/feedback/use-presentation-feedback-channel';
import { Input } from '../../../../../shared/ui/forms/input';
import { ContentStack } from '../../../../../shared/ui/layout/containers';
import { SecondaryActionLink } from '../../../../../shared/ui/navigation/links';
import { useParty } from '../../contexts/party-context';
import { usePartyDependencies } from '../../contexts/party-dependencies-context';

export function PartyConnectionControls() {
  const journey = useParty();
  const reload = usePresentationReload();
  const { sessionStatus, checkSession } = useAuth();
  const { t } = usePresentationTranslation();
  const feedback = usePresentationFeedbackChannel();
  const toast = usePresentationToast();
  const { playerRuntimeNoticeMessageResolver } = usePartyDependencies();
  const showNotice = useEffectEvent(() => {
    if (!journey.notice) return;
    if (journey.party && !journey.party.isObserverHost)
      toast.warning({
        durationMs: 4000,
        id: 'party-runtime-notice',
        message: t(playerRuntimeNoticeMessageResolver.resolve(journey.notice.kind)),
      });
    journey.consumeNotice(journey.notice.id);
  });
  useEffect(() => {
    showNotice();
  }, [journey.notice?.id]);
  const [password, setPassword] = useState('');
  const available =
    sessionStatus === IdentitySessionStatus.AVAILABLE && journey.status === PartyJourneyStatus.OBSERVING;
  const busy = journey.pendingCommand !== null;
  async function perform(action: () => Promise<unknown>) {
    feedback.clearError();
    try {
      await action();
    } catch (error) {
      feedback.handleError(error, { fallbackMessage: t('game.party.connection.failed') });
    }
  }
  return (
    <ContentStack gap="sm">
      {sessionStatus === IdentitySessionStatus.UNAVAILABLE && (
        <StatusBanner tone="warning">
          {t('game.party.connection.identityUnavailable')}
          <Button
            intent="secondary"
            onClick={() =>
              void perform(async () => {
                await checkSession();
                journey.retryConnection();
              })
            }
          >
            {t('game.party.connection.retry')}
          </Button>
        </StatusBanner>
      )}
      {journey.status === PartyJourneyStatus.UPDATE_REQUIRED && (
        <StatusBanner tone="warning">
          {t('shared.bootstrap.updateRequired')}
          {!journey.canReload && <p>{t('shared.bootstrap.waitBeforeReload')}</p>}
          <Button
            disabled={!journey.canReload}
            onClick={() => {
              if (journey.canReload) reload();
            }}
          >
            {t('shared.bootstrap.reload')}
          </Button>
        </StatusBanner>
      )}
      {journey.status === PartyJourneyStatus.RECONNECTING && (
        <StatusBanner>{t('game.party.connection.reconnecting')}</StatusBanner>
      )}
      {journey.status === PartyJourneyStatus.UNAVAILABLE && sessionStatus !== IdentitySessionStatus.UNAVAILABLE && (
        <StatusBanner tone="warning">
          {t(
            sessionStatus === IdentitySessionStatus.ABSENT
              ? 'game.party.connection.identityEnded'
              : 'game.party.connection.failed',
          )}
          {sessionStatus !== IdentitySessionStatus.ABSENT && (
            <Button intent="secondary" onClick={journey.retryConnection}>
              {t('game.party.connection.retry')}
            </Button>
          )}
          <SecondaryActionLink to="/">{t('game.party.connection.returnHome')}</SecondaryActionLink>
        </StatusBanner>
      )}
      {journey.uncertain && (
        <StatusBanner tone="warning">
          {t('game.party.connection.uncertain')}
          <Button intent="secondary" disabled={!available} onClick={journey.retryCommand}>
            {t('game.party.connection.checkCommand')}
          </Button>
        </StatusBanner>
      )}
      {journey.party && available && !journey.party.canControl && (
        <StatusBanner>
          {t('game.party.connection.readOnly')}
          <Button
            disabled={busy}
            onClick={() =>
              void perform(() =>
                journey.send({ kind: PartyCommandKind.CONTROL, expectedGeneration: journey.controllerGeneration }),
              )
            }
          >
            {t('game.party.connection.takeControl')}
          </Button>
        </StatusBanner>
      )}
      {journey.party?.scoringExcluded && (
        <StatusBanner tone="warning">{t('game.party.connection.interrupted')}</StatusBanner>
      )}
      {journey.party?.mediaUnavailable && (
        <StatusBanner tone="warning">{t('game.party.connection.mediaUnavailable')}</StatusBanner>
      )}
      {journey.party?.isObserverHost && journey.party.passwordResetRequired && (
        <ContentStack gap="xs">
          <StatusBanner tone="warning">{t('game.party.connection.passwordResetRequired')}</StatusBanner>
          <Input
            type="password"
            autoComplete="new-password"
            minLength={6}
            maxLength={72}
            label={t('game.party.connection.newPassword')}
            value={password}
            disabled={busy || !journey.party.canControl}
            onChange={(event) => setPassword(event.currentTarget.value)}
          />
          <Button
            disabled={busy || !journey.party.canControl || password.length < 6}
            onClick={() =>
              void perform(async () => {
                await journey.send({ kind: PartyCommandKind.PASSWORD, password });
                setPassword('');
              })
            }
          >
            {t('game.party.connection.setPassword')}
          </Button>
        </ContentStack>
      )}
      <StatusBanner tone="error">{feedback.errorMessage}</StatusBanner>
    </ContentStack>
  );
}
