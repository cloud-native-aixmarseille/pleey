export const sharedFr = {
  common: {
    permissions: { unavailable: 'Cette action est actuellement indisponible. Actualisez pour vérifier vos droits.' },
    loading: 'Chargement...',
    cancel: 'Annuler',
    close: 'Fermer',
    patience: {
      aria: "L'animation d'attente en arrière-plan est active.",
    },
  },
  shared: {
    installation: {
      title: 'Installer Pleey',
      intro:
        'Ouvrez Pleey depuis une icône sur votre appareil. Vous pouvez aussi continuer à jouer dans votre navigateur. Une connexion est nécessaire dans les deux cas.',
      prompt: 'Installer',
      accepted: "Vous avez accepté l'installation. Une fois terminée, retrouvez Pleey dans vos applications.",
      dismissed: 'Installation annulée. Vous pouvez continuer à jouer dans ce navigateur.',
      standalone: 'Pleey est déjà ouvert dans sa propre fenêtre.',
      iphone: {
        title: 'iPhone',
        instructions:
          "Dans Safari, touchez Partager, puis Sur l'écran d'accueil. Activez Ouvrir comme app web si proposé, puis touchez Ajouter.",
      },
      android: {
        title: 'Android',
        instructions:
          "Dans Chrome, ouvrez le menu et choisissez Ajouter à l'écran d'accueil, puis Installer si possible.",
      },
      desktop: {
        title: 'Ordinateur',
        instructions:
          "Dans Chrome ou Edge, cherchez l'icône d'installation dans la barre d'adresse. Dans Safari sur Mac, cliquez sur Fichier, puis Ajouter au Dock.",
      },
      launch: 'Rouvrir Pleey',
      sessions:
        "L'icône ouvre la page d'accueil. Votre appareil peut utiliser une session distincte. Vous devrez peut-être vous reconnecter ou rejoindre la partie en tant qu'invité. Changer d'application peut interrompre une partie.",
      updates:
        'Si Pleey demande une mise à jour, reconnectez-vous et vérifiez les réponses en attente. Attendez la fin du temps de réponse avant de choisir Recharger Pleey.',
      remove: "Supprimer l'application",
      removal:
        "Sur téléphone, appuyez longuement sur l'icône et choisissez Supprimer ou Désinstaller. Sur ordinateur, utilisez le menu de l'application ou placez l'app web Safari dans la corbeille. Conservez les données du site si le choix est proposé.",
      home: "Retour à l'accueil",
      guide: {
        chooseDevice: 'Choisir son appareil',
        install:
          "Ouvrez Installer Pleey dans les préférences ou le menu du compte. Utilisez le bouton d'installation ou suivez les étapes pour votre navigateur. Si aucune option ne s'affiche, jouez en ligne dans votre navigateur.",
        launch:
          "L'icône ouvre la page d'accueil. Gardez la même session pour reprendre une partie. Reconnectez-vous et vérifiez les réponses en attente avant de recharger Pleey pour une mise à jour.",
        remove:
          "Supprimez Pleey depuis le menu de l'appareil ou de l'application. Si un ancien raccourci ouvre une partie précise, remplacez-le depuis l'accueil une fois la partie terminée. Évitez d'effacer les données du site.",
      },
    },
    processing: {
      sending: 'Envoi de {{fileName}}...',
      unknown: 'Vérification de la réception de {{fileName}}...',
      queued: '{{fileName}} est en attente.',
      processing: 'Traitement de {{fileName}}...',
      succeeded: '{{fileName}} est prêt.',
      failed: 'Le traitement a échoué. Le média existant est conservé.',
      conflict: 'Cette demande correspond à un autre fichier. Sélectionnez le fichier original pour la reprendre.',
      invalid: 'Choisissez un fichier pris en charge qui respecte la taille maximale.',
      accessRevoked: 'Vos droits ont changé. Le fichier ne peut pas être publié.',
      superseded: 'Un nouvel envoi ou la suppression du média a remplacé cette demande.',
      storageUnavailable:
        'Le stockage du navigateur est indisponible. Activez-le avant un envoi pour pouvoir reprendre la demande.',
      notAccepted:
        'Aucune demande acceptée trouvée. Sélectionnez le fichier original pour réessayer avec la même demande.',
      disabled: 'Le traitement des médias est désactivé sur cette installation.',
      connectionInterrupted: 'Connexion interrompue. Vérifiez le statut avant de démarrer un nouvel envoi.',
      refresh: 'Vérifier le statut',
      newUpload: 'Démarrer un nouvel envoi',
      submit: 'Envoyer et traiter',
      refreshPreview: 'Afficher le média traité',
      applyAsset: "Utiliser l'image traitée",
      saveQuestionFirst: "Enregistrez la question avant d'ajouter un média.",
      mediaHelp:
        'Les fichiers sont traités en arrière-plan. Rouvrez cet éditeur pour suivre le traitement ou reprendre un envoi interrompu.',
    },
    bootstrap: {
      updateRequired:
        'Cette version de Pleey doit être mise à jour. Rechargez la page quand vous pouvez continuer sans risque.',
      waitBeforeReload: 'Terminez ou rejoignez votre partie et vérifiez toute réponse en attente avant de recharger.',
      reload: 'Recharger Pleey',
      pageUnavailable:
        'Impossible de charger cette page. Vérifiez votre connexion et réessayez. La connexion à votre partie est conservée.',
      loading: 'Connexion à Pleey...',
      unavailable: 'Impossible de charger Pleey. Vérifiez votre connexion et réessayez.',
      retry: 'Réessayer',
    },
    guide: {
      docs: {
        setting: 'Paramètre',
        default: 'Valeur par défaut',
        allowed: 'Valeurs autorisées',
        domain: 'Domaine',
        code: 'Code',
        source: 'Source',
        name: 'Nom',
        value: 'Valeur',
        action: 'Action',
        reason: 'Type de motif de refus',
        gameSettings: "Valeurs initiales de l'éditeur de quiz et de pronostics",
        minimum: 'Minimum (entier)',
        seconds: 'secondes',
        language: 'Français',

        index: 'Guides utilisateur',
        launchHelp:
          "Sur votre instance Pleey, ouvrez l'écran concerné puis utilisez le bouton avec un point d'interrogation dans son en-tête pour voir le guide. Les liens ci-dessous utilisent l'installation locale. Remplacez l'hôte et les :paramètres par votre adresse et vos identifiants. Le guide joueur est disponible dans le lobby, avant le jeu chronométré.",
        facts: 'Référence',
        settings: 'Paramètres de partie',
        permissions: 'Droits sur les ressources',
        errors: "Codes d'erreur",
        types: 'Types de jeu',
      },
      start: 'Voir le guide',
      replay: 'Revoir le guide',
      next: 'Suivant',
      previous: 'Précédent',
      done: 'Terminer',
      close: 'Fermer le guide',
      reference: 'Lire la documentation',
      progress: 'Étape {{current}} sur {{total}}',
      unavailable:
        "Ce guide nécessite que l'écran soit prêt. Fermez les fenêtres, sélectionnez l'onglet concerné et réessayez.",
    },
    branding: {
      logoAlt: 'Logo Pleey',
    },
    errors: {
      incompleteCollection: 'La collection a changé pendant le chargement. Veuillez recharger et réessayer.',
      identifier: {
        invalidValue: 'Valeur invalide.',
      },
    },
    nav: {
      dashboard: 'Dashboard',
    },
    keyboard: {
      dismiss: 'Fermer le menu ou la boite de dialogue active',
      close: 'Fermer',
      empty: "Aucun raccourci clavier n'est actif pour cet ecran.",
      helpButton: 'Raccourcis',
      globalGroup: 'Global',
      helpDescription: 'Utilisez ces raccourcis pour executer les actions courantes plus rapidement.',
      helpTitle: 'Raccourcis clavier',
      shortcutsHelp: "Ouvrir l'aide des raccourcis clavier",
      toggleAccountMenu: 'Afficher ou masquer le menu du compte',
    },
    shell: {
      kicker: 'Pleey',
      navLabel: 'Navigation principale',
      navToggle: 'Afficher la navigation',
      version: 'Version {{version}}',
      feedbackAction: 'Avis',
      preferencesMenu: 'Ouvrir le menu des preferences',
      languageToggle: 'Changer de langue',
      colorSchemeToggle: 'Changer le thème',
      colorSchemeLight: 'Clair',
      colorSchemeDark: 'Sombre',
      accountMenu: 'Menu du compte',
      profileLink: 'Profil',
      signOutAction: 'Se déconnecter',
      signInLink: 'Se connecter',
      feedbackLink: 'Signaler un bug ou suggérer une fonctionnalité',
    },
  },
};
