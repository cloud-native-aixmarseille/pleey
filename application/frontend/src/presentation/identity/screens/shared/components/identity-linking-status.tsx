import { IdentityTransferChoice, IdentityTransferConflictKind, IdentityTransferState } from '@pleey/domain/identity';
import { useState } from 'react';
import type { IdentityLinking, IdentityLinkingChoice } from '../../../../../domains/identity/entities/identity-linking';
import { usePresentationTranslation } from '../../../../shared/i18n/use-presentation-translation';
import { Button } from '../../../../shared/ui/actions/button';
import { StatusBanner } from '../../../../shared/ui/feedback/status-banner';
import { Checkbox } from '../../../../shared/ui/forms/checkbox';
import { ActionRow, ContentStack } from '../../../../shared/ui/layout/containers';
import { SupportingText } from '../../../../shared/ui/layout/typography';
import { InlineTextLink } from '../../../../shared/ui/navigation/links';
import { useAuth } from '../../../contexts/auth-context';
import { useAuthFormSubmit } from '../../../hooks/use-auth-form-submit';

export function IdentityLinkingStatus() {
  const { linking, hasLinkIntent, identityBusy, refreshLink, decideLink } = useAuth();
  const { t } = usePresentationTranslation();
  const { errorMessage, clearError, handleError } = useAuthFormSubmit();
  if (!hasLinkIntent) return null;

  async function perform(action: () => Promise<void>) {
    clearError();
    try {
      await action();
    } catch (error) {
      handleError(error);
    }
  }
  const pending =
    !linking ||
    [
      IdentityTransferState.PREPARED,
      IdentityTransferState.VERIFIED,
      IdentityTransferState.APPLYING,
      IdentityTransferState.NEEDS_DECISION,
    ].includes(linking.state);
  return (
    <ContentStack gap="sm">
      <StatusBanner>{t(`auth.linking.states.${linking?.state ?? 'UNKNOWN'}`)}</StatusBanner>
      {linking?.committedEffects.map((effect, index) => (
        <SupportingText key={`${effect.kind}-${effect.partyId}-${index}`}>
          {t(`auth.linking.effects.${effect.kind}`, { partyId: effect.partyId })}
        </SupportingText>
      ))}
      {linking?.state === IdentityTransferState.NEEDS_DECISION && linking.conflict && (
        <LinkConflict
          key={`${linking.id}-${linking.generation}`}
          conflict={linking.conflict}
          busy={identityBusy}
          onDecide={(choice) => perform(() => decideLink(choice))}
        />
      )}
      {linking?.state === IdentityTransferState.COMPLETED && (
        <InlineTextLink to="/identity/sign-in">{t('auth.linking.signIn')}</InlineTextLink>
      )}
      {pending && (
        <ActionRow>
          <Button intent="secondary" disabled={identityBusy} onClick={() => void perform(refreshLink)}>
            {t('auth.linking.check')}
          </Button>
          {linking && (
            <Button
              intent="ghost"
              disabled={identityBusy}
              onClick={() => void perform(() => decideLink(IdentityTransferChoice.CANCEL))}
            >
              {t('auth.linking.cancel')}
            </Button>
          )}
        </ActionRow>
      )}
      <StatusBanner tone="error">{errorMessage}</StatusBanner>
    </ContentStack>
  );
}

function LinkConflict({
  conflict,
  busy,
  onDecide,
}: {
  readonly conflict: NonNullable<IdentityLinking['conflict']>;
  readonly busy: boolean;
  readonly onDecide: (choice: IdentityLinkingChoice) => Promise<void>;
}) {
  const { t } = usePresentationTranslation();
  const [confirmed, setConfirmed] = useState(false);
  const otherParty = conflict.kind === IdentityTransferConflictKind.OTHER_ACTIVE_PARTY;
  return (
    <ContentStack gap="xs">
      <SupportingText>
        {t(otherParty ? 'auth.linking.otherParty' : 'auth.linking.sameParty', { partyId: conflict.partyId })}
      </SupportingText>
      <Checkbox
        checked={confirmed}
        onChange={(event) => setConfirmed(event.currentTarget.checked)}
        disabled={busy}
        label={t(otherParty ? 'auth.linking.confirmLeave' : 'auth.linking.confirmKeep', { partyId: conflict.partyId })}
      />
      <Button
        disabled={!confirmed || busy}
        onClick={() =>
          void onDecide(otherParty ? IdentityTransferChoice.LEAVE_OTHER_PARTY : IdentityTransferChoice.KEEP_ACCOUNT)
        }
      >
        {t('auth.linking.continue')}
      </Button>
    </ContentStack>
  );
}
