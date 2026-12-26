# Naticod, l'éditeur pour iPad

Éditeur de code dans le navigateur, avec Claude Code et un terminal. Les projets et Claude restent sur la machine qui fait tourner le serveur (Mac ou VPS).

## Lancer

    npm install
    npm start        # accessible seulement depuis cette machine : http://localhost:4310
    npm run wifi     # accessible depuis l'iPad sur le même Wi-Fi (non chiffré)
    npm run password # génère un nouveau mot de passe (redémarrer ensuite le serveur)

Le mot de passe s'affiche au premier lancement. Dans Safari : Partager > Sur l'écran d'accueil.

## Hors de la maison

Installer Tailscale sur le Mac (ou le serveur) et sur l'iPad avec le même compte, lancer `npm start`, puis :

    tailscale serve --bg 4310

    tailscale serve --bg --https=4410 4410   # aperçu des sites React, Next.js…

Ne jamais ouvrir le port 4310 sur Internet : l'éditeur donne accès à un terminal complet.

## Claude

- **Bouton Claude** : Claude Code avec l'abonnement connecté sur cette machine. Aucune clé à fournir.
- **Chat / Terminal** : deux vues du même Claude. Le chat lit les « hooks » de Claude Code (direct, autorisations) et le fichier de conversation qu'il enregistre (`claude.js`). Si une mise à jour de Claude Code casse le chat, la vue Terminal continue de marcher.
- `curl` doit être installé (il l'est sur Mac et Ubuntu Server).

## Outils du projet

- **Git** : fichiers modifiés, changements en vert et rouge, et un bouton qui prépare le message pour que Claude fasse le commit et l'envoi.
- **Recherche** : le champ au-dessus des fichiers cherche dans les noms et dans le code.
- **Aperçu** : lance la commande `dev` (ou `start`) du projet et l'affiche avec mise à jour en direct. Le site passe par un port à part (celui de l'éditeur + 100), sans accès à l'éditeur.
- **Erreurs** : soulignées pour JavaScript, TypeScript, CSS, JSON, Python et PHP. Les types sont vérifiés avec le TypeScript 5 ou 6 installé dans le projet.

## Réglages

- `PROJECTS_DIR=/chemin npm start` change le dossier des projets (le Bureau par défaut), ou `"projectsDir"` dans `~/.naticod/config.json`.
- `PORT=5000 npm start` change le port, `SITE_PORT` celui de l'aperçu des sites.
- Les fichiers supprimés vont dans `~/.naticod/corbeille`.

## Compte

Le bouton **Compte** montre le compte Claude connecté sur la machine, permet d'en changer ou de le déconnecter, et de quitter Naticod sur un appareil ou sur tous. La connexion est faite par Claude Code lui-même (`claude auth login`) dans le terminal : Naticod n'enregistre ni identifiant ni code.
