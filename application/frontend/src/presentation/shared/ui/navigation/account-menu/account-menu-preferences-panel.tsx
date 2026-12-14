import { usePresentationTranslation } from '../../../i18n/use-presentation-translation';
import { usePresentationNavigate } from '../../../routing/router';
import { ColorSchemeToggle } from '../../actions/color-scheme-toggle';
import { KeyboardShortcutsButton } from '../../actions/keyboard-shortcuts-button';
import { LanguageToggle } from '../../actions/language-toggle';
import { AppIcon } from '../../icons/app-icon';
import { ContentStack } from '../../layout/containers';
import { AccountMenuActionButton, AccountMenuActionRow } from './account-menu-primitives';

export function AccountMenuPreferencesPanel({ onNavigate }: { readonly onNavigate: () => void }) {
  const navigate = usePresentationNavigate();
  const { t } = usePresentationTranslation();
  return (
    <ContentStack gap="xs">
      <AccountMenuActionButton
        role="menuitem"
        onClick={() => {
          onNavigate();
          navigate('/install');
        }}
      >
        <AccountMenuActionRow>
          <AppIcon name="phone" size={16} />
          <span>{t('shared.installation.title')}</span>
        </AccountMenuActionRow>
      </AccountMenuActionButton>
      <KeyboardShortcutsButton />
      <LanguageToggle />
      <ColorSchemeToggle />
    </ContentStack>
  );
}
