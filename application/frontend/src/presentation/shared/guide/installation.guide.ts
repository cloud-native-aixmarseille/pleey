import type { GuideManifest } from './guide-manifest';

export const installationGuide = {
  id: 'installation',
  titleKey: 'shared.installation.title',
  docPath: 'installation.md',
  steps: [
    {
      i18nKey: 'shared.installation.guide.install',
      titleKey: 'shared.installation.guide.chooseDevice',
      anchor: 'install',
      route: '/install',
      docAnchor: 'install',
    },
    {
      i18nKey: 'shared.installation.guide.launch',
      titleKey: 'shared.installation.launch',
      anchor: 'launch',
      route: '/install',
      docAnchor: 'launch',
    },
    {
      i18nKey: 'shared.installation.guide.remove',
      titleKey: 'shared.installation.remove',
      anchor: 'remove',
      route: '/install',
      docAnchor: 'remove',
    },
  ],
} as const satisfies GuideManifest;
