<picture><source media="(prefers-color-scheme: dark)" srcset="logo/logo-fond-sombre.svg"><img src="logo/logo-fond-clair.svg" alt="naticod" width="260"></picture>

[English](README.en.md)

**Site : [naticod.vercel.app](https://naticod.vercel.app)**

Un éditeur de code pour iPad, avec Claude Code. Il s'ouvre dans le navigateur, et tes projets restent sur ta machine : ton ordinateur ou un serveur (VPS).

![Naticod : les fichiers, le code et la conversation avec Claude](site/img/editeur.webp)

## Ce qu'il fait

- **Chat** avec Claude Code : réponses en direct, autorisations, choix du modèle, images, historique
- **Éditeur** avec recherche dans le projet et erreurs soulignées
- **Git** : les changements ligne par ligne, puis l'envoi avec Claude
- **Aperçu** du site en direct, y compris Next.js et React
- **Terminal** complet

## Ce qu'il faut

- Un Mac (macOS 13 ou plus récent) ou un Linux Ubuntu ou Debian, avec 4 Go de mémoire
- Un abonnement Claude qui donne accès à Claude Code
- [Tailscale](https://tailscale.com/download) sur la machine et sur l'iPad, pour les relier en privé

Pas de version Windows. L'installation dans WSL n'a pas été testée, et celle sur un vrai VPS n'a pas encore été essayée.

## Installer

    curl -fsSL https://naticod.vercel.app/installer.sh | bash

Ne lance pas cette commande en root. À la fin, `naticod adresse` donne l'adresse à ouvrir sur l'iPad. Les autres commandes :

    naticod etat | demarrer | arreter | redemarrer | mot-de-passe | journal | desinstaller

## Sécurité

Naticod donne accès à un terminal complet sur ta machine. Garde-le derrière Tailscale et n'ouvre jamais son port sur Internet (n'active pas « Funnel »).

Tu te connectes à Claude Code sur ta machine. Naticod lance ce programme sans le modifier et n'enregistre pas tes identifiants. Ce que Claude lit pour te répondre est envoyé à Anthropic, comme avec Claude Code seul.

## Développer

- `editeur/` : l'application. Voir [son README](editeur/README.md).
- `site/` : le site vitrine et la page de connexion, en fichiers statiques. Sur Vercel, choisir `site` comme dossier racine, sans étape de construction.
- `logo/` : le logo.

## Licence

[MIT](LICENSE). La police Figtree du site a [sa propre licence](site/police/LICENCE-figtree.txt).

Naticod est un projet indépendant. Il n'est ni édité ni approuvé par Anthropic, Apple ou Tailscale.
