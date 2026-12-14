export const sharedEn = {
  common: {
    permissions: { unavailable: 'This action is currently unavailable. Refresh to check your access.' },
    loading: 'Loading...',
    cancel: 'Cancel',
    close: 'Close',
    patience: {
      aria: 'Background animation is active while waiting.',
    },
  },
  shared: {
    installation: {
      title: 'Install Pleey',
      intro:
        'Open Pleey from an icon on your device. You can also keep playing in your browser. Both need a network connection.',
      prompt: 'Install',
      accepted: 'You accepted the installation. Look for Pleey in your apps when it finishes.',
      dismissed: 'Installation dismissed. You can keep using this browser.',
      standalone: 'Pleey is already running in its own window.',
      iphone: {
        title: 'iPhone',
        instructions:
          'In Safari, tap Share, then Add to Home Screen. Turn on Open as Web App if offered, then tap Add.',
      },
      android: {
        title: 'Android',
        instructions: 'In Chrome, open the menu and choose Add to home screen, then Install if available.',
      },
      desktop: {
        title: 'Computer',
        instructions:
          'In Chrome or Edge, look for the install icon in the address bar. In Safari on Mac, choose File, then Add to Dock.',
      },
      launch: 'Opening Pleey again',
      sessions:
        'The icon opens the home page. Your device may use a separate session. You may need to sign in or rejoin as a guest. Switching apps can interrupt a game.',
      updates:
        'If Pleey asks you to update, reconnect and check pending answers first. Wait until timed play ends, then choose Reload Pleey.',
      remove: 'Removing the app',
      removal:
        'On a phone, press and hold the icon and choose Remove or Uninstall. On a computer, use the app menu to uninstall, or move the Safari web app to the Trash. Keep site data if prompted.',
      home: 'Back to the home page',
      guide: {
        chooseDevice: 'Choose your device',
        install:
          'Open Install Pleey in preferences or your account menu. Use the install button when available, or follow the steps for your browser. If no option appears, play online in your browser.',
        launch:
          'The icon opens the home page. Use the same session to resume a party. Reconnect and confirm pending answers before reloading for an update.',
        remove:
          'Use your device or app menu to remove Pleey. If an old shortcut opens a specific party, replace it from the home page after play. Avoid clearing site data.',
      },
    },
    processing: {
      sending: 'Uploading {{fileName}}...',
      unknown: 'Checking acceptance of {{fileName}}...',
      queued: '{{fileName}} is queued.',
      processing: 'Processing {{fileName}}...',
      succeeded: '{{fileName}} is ready.',
      failed: 'Processing failed. The existing media was kept.',
      conflict: 'This request belongs to a different file. Reselect the original file to recover it.',
      invalid: 'Choose a supported file within the size limit.',
      accessRevoked: 'Your access changed. The file could not be published.',
      superseded: 'A newer upload or media removal replaced this request.',
      storageUnavailable: 'Browser storage is unavailable. Enable it before uploading so the request can be recovered.',
      notAccepted: 'No accepted request was found. Reselect the original file and retry with the same request.',
      disabled: 'Media processing is disabled on this installation.',
      connectionInterrupted: 'Connection interrupted. Check the request status before starting another upload.',
      refresh: 'Check status',
      newUpload: 'Start a new upload',
      submit: 'Upload and process',
      refreshPreview: 'Show processed media',
      applyAsset: 'Use processed asset',
      saveQuestionFirst: 'Save the question before adding media.',
      mediaHelp:
        'Files are processed in the background. You can reopen this editor to check progress and recover an interrupted upload.',
    },
    bootstrap: {
      updateRequired: 'This version of Pleey needs an update. Reload when it is safe to continue.',
      waitBeforeReload: 'Finish or reconnect to your party and confirm any pending answer before reloading.',
      reload: 'Reload Pleey',
      pageUnavailable: 'This page could not load. Check your connection and try again. Your party connection is kept.',
      loading: 'Connecting to Pleey...',
      unavailable: 'Pleey could not load. Check your connection and try again.',
      retry: 'Try again',
    },
    guide: {
      docs: {
        setting: 'Setting',
        default: 'Default',
        allowed: 'Allowed values',
        domain: 'Domain',
        code: 'Code',
        source: 'Source',
        name: 'Name',
        value: 'Value',
        action: 'Action',
        reason: 'Disabled reason type',
        gameSettings: 'Quiz and prediction editor defaults',
        minimum: 'Minimum (integer)',
        seconds: 'seconds',
        language: 'English',

        index: 'User guides',
        launchHelp:
          'On your Pleey instance, open the relevant screen and select the question-mark button in its header to show the guide. The links below use the local installation; replace the host and any :parameter with your own address and resource identifier. Player guidance is available in the lobby before timed play.',
        facts: 'Reference',
        settings: 'Party settings',
        permissions: 'Resource permissions',
        errors: 'Error codes',
        types: 'Game types',
      },
      start: 'Show guide',
      replay: 'Replay guide',
      next: 'Next',
      previous: 'Previous',
      done: 'Finish',
      close: 'Close guide',
      reference: 'Read the reference',
      progress: 'Step {{current}} of {{total}}',
      unavailable:
        'This guide needs its screen to be ready. Close any dialog, select the relevant tab, then try again.',
    },
    branding: {
      logoAlt: 'Pleey logo',
    },
    errors: {
      incompleteCollection: 'The collection changed while loading. Please reload and try again.',
      identifier: {
        invalidValue: 'Invalid value.',
      },
    },
    nav: {
      dashboard: 'Dashboard',
    },
    keyboard: {
      dismiss: 'Dismiss the current menu or dialog',
      close: 'Close',
      empty: 'No keyboard shortcuts are active for this screen.',
      helpButton: 'Shortcuts',
      globalGroup: 'Global',
      helpDescription: 'Use these shortcuts to navigate common actions faster.',
      helpTitle: 'Keyboard shortcuts',
      shortcutsHelp: 'Open keyboard shortcuts help',
      toggleAccountMenu: 'Toggle account menu',
    },
    shell: {
      kicker: 'Pleey',
      navLabel: 'Main navigation',
      navToggle: 'Toggle navigation',
      version: 'Version {{version}}',
      feedbackAction: 'Feedback',
      preferencesMenu: 'Open preferences menu',
      languageToggle: 'Switch language',
      colorSchemeToggle: 'Toggle color scheme',
      colorSchemeLight: 'Light',
      colorSchemeDark: 'Dark',
      accountMenu: 'Account menu',
      profileLink: 'Profile',
      signOutAction: 'Sign out',
      signInLink: 'Sign in',
      feedbackLink: 'Report a bug or suggest a feature',
    },
  },
};
