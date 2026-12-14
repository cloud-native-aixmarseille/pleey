import { useEffect, useRef, useSyncExternalStore } from 'react';
import { type InstallationPort, InstallationStatus } from '../../../application/shared/ports/installation.port';
import { GuideLaunch } from '../guide/guide-launch';
import { installationGuide } from '../guide/installation.guide';
import { usePresentationTranslation } from '../i18n/use-presentation-translation';
import { Button } from '../ui/actions/button';
import { StatusBanner } from '../ui/feedback/status-banner';
import { uiTypeScale } from '../ui/foundation/ui-typography';
import { AppIcon } from '../ui/icons/app-icon';
import { ContentStack, ResponsiveGrid, SectionContainer, SplitWrapRow, WrapRow } from '../ui/layout/containers';
import { ElevatedPanel, HeroPanel } from '../ui/layout/panels';
import { SupportingText } from '../ui/layout/typography';
import { SecondaryActionLink } from '../ui/navigation/links';

const platforms = ['iphone', 'android', 'desktop'] as const;
const sectionTitle = { ...uiTypeScale.sectionTitle, margin: 0 };

export function InstallationScreen({ installation }: { readonly installation: InstallationPort }) {
  const { t } = usePresentationTranslation();
  const status = useSyncExternalStore(installation.subscribe, installation.getStatus);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <SectionContainer maxWidth="54rem" paddingX="none" gap="lg">
      <section data-tour="install">
        <HeroPanel>
          <ContentStack>
            <SplitWrapRow gap="xs">
              <h1 ref={heading} tabIndex={-1} style={{ ...uiTypeScale.pageTitle, margin: 0 }}>
                {t('shared.installation.title')}
              </h1>
              <GuideLaunch guideId={installationGuide.id} />
            </SplitWrapRow>
            <SupportingText size="md">{t('shared.installation.intro')}</SupportingText>
            {status === InstallationStatus.AVAILABLE || status === InstallationStatus.PROMPTING ? (
              <Button
                intent="secondary"
                disabled={status === InstallationStatus.PROMPTING}
                onClick={() => void installation.requestInstallation()}
              >
                {t('shared.installation.prompt')}
              </Button>
            ) : null}
            {status === InstallationStatus.STANDALONE ? (
              <StatusBanner>{t('shared.installation.standalone')}</StatusBanner>
            ) : status === InstallationStatus.ACCEPTED ? (
              <StatusBanner>{t('shared.installation.accepted')}</StatusBanner>
            ) : (
              <>
                {status === InstallationStatus.DISMISSED && (
                  <StatusBanner>{t('shared.installation.dismissed')}</StatusBanner>
                )}
                <ResponsiveGrid columns={{ base: 1, sm: 3 }}>
                  {platforms.map((platform) => (
                    <ContentStack key={platform} gap="xs">
                      <WrapRow gap="xs">
                        <AppIcon name={platform === 'desktop' ? 'desktop' : 'phone'} size={18} />
                        <h2 style={sectionTitle}>{t(`shared.installation.${platform}.title`)}</h2>
                      </WrapRow>
                      <SupportingText>{t(`shared.installation.${platform}.instructions`)}</SupportingText>
                    </ContentStack>
                  ))}
                </ResponsiveGrid>
              </>
            )}
          </ContentStack>
        </HeroPanel>
      </section>
      <section data-tour="launch">
        <ElevatedPanel>
          <ContentStack gap="sm">
            <h2 style={sectionTitle}>{t('shared.installation.launch')}</h2>
            <SupportingText>{t('shared.installation.sessions')}</SupportingText>
            <SupportingText>{t('shared.installation.updates')}</SupportingText>
          </ContentStack>
        </ElevatedPanel>
      </section>
      <section data-tour="remove">
        <ElevatedPanel>
          <ContentStack gap="sm">
            <h2 style={sectionTitle}>{t('shared.installation.remove')}</h2>
            <SupportingText>{t('shared.installation.removal')}</SupportingText>
          </ContentStack>
        </ElevatedPanel>
      </section>
      <SecondaryActionLink to="/">{t('shared.installation.home')}</SecondaryActionLink>
    </SectionContainer>
  );
}
