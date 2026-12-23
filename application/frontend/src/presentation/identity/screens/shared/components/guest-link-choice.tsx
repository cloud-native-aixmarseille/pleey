import { IdentityTransferState } from '@pleey/domain/identity';
import { useId } from 'react';
import { usePresentationTranslation } from '../../../../shared/i18n/use-presentation-translation';
import { Select } from '../../../../shared/ui/forms/select';
import { ContentStack } from '../../../../shared/ui/layout/containers';
import { SupportingText } from '../../../../shared/ui/layout/typography';
import { useAuth } from '../../../contexts/auth-context';

export function GuestLinkChoice({
  value,
  onChange,
}: {
  readonly value: boolean | undefined;
  readonly onChange: (value: boolean | undefined) => void;
}) {
  const { identity, identityBusy, hasLinkIntent, linking } = useAuth();
  const { t } = usePresentationTranslation();
  const id = useId();
  const terminal =
    linking &&
    ![
      IdentityTransferState.PREPARED,
      IdentityTransferState.VERIFIED,
      IdentityTransferState.APPLYING,
      IdentityTransferState.NEEDS_DECISION,
      IdentityTransferState.COMPLETED,
    ].includes(linking.state);
  if (!identity?.anonymous || (hasLinkIntent && !terminal)) return null;
  return (
    <ContentStack gap="xs">
      <label htmlFor={id}>{t('auth.linking.choiceLabel')}</label>
      <Select
        id={id}
        aria-describedby={`${id}-help`}
        required
        disabled={identityBusy}
        value={value === undefined ? '' : value ? 'link' : 'discard'}
        onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value === 'link')}
      >
        <option value="">{t('auth.linking.choose')}</option>
        <option value="link">{t('auth.linking.linkGuest')}</option>
        <option value="discard">{t('auth.linking.discardGuest')}</option>
      </Select>
      <SupportingText id={`${id}-help`}>{t('auth.linking.choiceHelp')}</SupportingText>
    </ContentStack>
  );
}
