// Langue de l'interface. Le français est écrit dans le code, l'anglais est ici.
const LANGS = ['fr', 'en'];
const saved = (() => { try { return localStorage.getItem('lang'); } catch { return null; } })();
export const LANG = LANGS.includes(saved) ? saved : navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en';
export function setLang(lang) { localStorage.setItem('lang', lang); location.reload(); }

const EN = {
  // Écran et boutons
  'Mot de passe': 'Password', 'Se connecter': 'Sign in', 'C’est celui affiché à l’installation. Oublié ? Tape': 'It was shown when you installed Naticod. Forgot it? Run',
  'naticod mot-de-passe': 'naticod password', 'sur ta machine.': 'on your machine.',
  'Fichiers': 'Files', 'Aperçu': 'Preview', 'Agrandir': 'Expand', 'Réduire': 'Shrink', 'Arrêter': 'Stop', 'Claude est fermé.': 'Claude is closed.',
  'Claude travaille…': 'Claude is working…', 'Enregistrer': 'Save', 'Modèle': 'Model', 'Nouvel onglet': 'New tab',
  'Ouvre un fichier, ou demande à Claude.': 'Open a file, or ask Claude.', 'Ouvrir la page': 'Open the page', 'Que veux-tu construire ?': 'What do you want to build?',
  'Recharger': 'Reload', 'Redémarrer': 'Restart', 'Relancer Claude': 'Restart Claude', 'Voir l’image': 'View image', 'Panneaux': 'Panels',
  'Agrandir le texte': 'Larger text', 'Réduire le texte': 'Smaller text', 'Ajouter une photo ou un fichier': 'Add a photo or file', 'Ajouter': 'Add',
  'Chercher un fichier ou un mot dans le code': 'Search for a file or a word in the code', 'Fichier ou mot': 'File or word',
  'Choix précédent': 'Previous choice', 'Choix suivant': 'Next choice', 'Conversations passées': 'Past conversations', 'Envoyer ou valider': 'Send or confirm',
  'Fermer Claude': 'Close Claude', 'Fermer le terminal': 'Close terminal', 'Fermer l’aperçu': 'Close preview', 'Message à Claude': 'Message to Claude',
  'Nouveau dossier': 'New folder', 'Nouveau fichier': 'New file', 'Nouvelle conversation': 'New conversation', 'Redémarrer Claude': 'Restart Claude',
  'Touches de code': 'Code keys', 'Demande à Claude…': 'Ask Claude…', 'Changer de modèle': 'Change model', 'Changer de projet': 'Change project',
  'Changer les autorisations': 'Change permissions', 'Passer du chat au terminal': 'Switch between chat and terminal', 'Site du projet': 'Project site',
  // Messages courants
  'Serveur injoignable. Vérifie que ta machine est allumée et connectée.': 'Can’t reach the server. Check that your machine is on and connected.',
  'Erreur du serveur': 'Server error', 'Annuler': 'Cancel', 'Erreur de syntaxe': 'Syntax error', 'Image illisible.': 'Can’t read this image.',
  'Ouvrir le fichier': 'Open file', 'Aucun changement dans ce fichier.': 'No changes in this file.', 'Ce fichier n’est pas du texte.': 'This file isn’t text.',
  'Enregistrer {0} ?': 'Save {0}?', 'Tes modifications seront perdues sinon.': 'Otherwise your changes will be lost.', 'Ne pas enregistrer': 'Don’t save',
  'Ce fichier a été modifié ailleurs, peut-être par Claude.': 'This file was changed elsewhere, maybe by Claude.', 'Charger la nouvelle version': 'Load the new version', 'Garder la mienne': 'Keep mine',
  'Fermer {0}': 'Close {0}', '{0} (changements)': '{0} (changes)', 'Dossier vide. Crée un fichier avec le bouton en haut.': 'Empty folder. Create a file with the button above.',
  'Actions sur {0}': 'Actions for {0}', 'Renommer': 'Rename', 'Nouveau fichier ici': 'New file here', 'Supprimer': 'Delete', 'Supprimer {0} ?': 'Delete {0}?',
  'Il sera déplacé dans la corbeille de l’éditeur.': 'It will be moved to the editor’s trash.', 'Dans {0}': 'In {0}', 'la racine': 'the root folder', 'Créer': 'Create',
  'Deux lettres minimum pour chercher dans le code.': 'Type at least two letters to search the code.', 'Recherche dans le code…': 'Searching the code…',
  'Aucun nom de fichier.': 'No matching file names.', 'Dans le code': 'In the code', 'Aucun résultat dans le code.': 'No results in the code.', 'Il y en a d’autres : précise ta recherche.': 'There are more: narrow your search.',
  // Git
  'Nouveau': 'New', 'Modifié': 'Modified', 'Supprimé': 'Deleted', 'Renommé': 'Renamed', 'Changements': 'Changes', 'Changements ({0})': 'Changes ({0})',
  'Ce projet n’est pas encore suivi par Git.': 'This project isn’t tracked by Git yet.', 'Demander à Claude de le mettre sur GitHub': 'Ask Claude to put it on GitHub',
  'Mets ce projet sous Git et crée un dépôt privé sur GitHub. Vérifie d’abord qu’aucun fichier .env ou mot de passe ne sera envoyé.': 'Put this project under Git and create a private GitHub repository. First check that no .env file or password will be uploaded.',
  '{0} commit à envoyer': '{0} commit to push', '{0} commits à envoyer': '{0} commits to push', '{0} à récupérer': '{0} to pull', 'Branche {0}': 'Branch {0}',
  'Envoyer avec Claude': 'Push with Claude', 'Fais un commit de ces changements avec un message clair, puis pousse-le en ligne.': 'Commit these changes with a clear message, then push.',
  'Pousse les commits en attente en ligne.': 'Push the pending commits.', 'Aucun changement depuis le dernier commit.': 'No changes since the last commit.', 'Seuls les {0} premiers sont affichés.': 'Only the first {0} are shown.',
  // Projets, terminal
  'Ouvrir un projet': 'Open a project', 'Choisir un projet': 'Choose a project', 'Aucun dossier trouvé.': 'No folders found.', 'Nouveau projet': 'New project',
  '[Terminé. Touche « Redémarrer » pour relancer.]': '[Ended. Tap “Restart” to start again.]', 'Reconnexion en cours…': 'Reconnecting…',
  'Redémarrer Claude ?': 'Restart Claude?', 'Redémarrer le terminal ?': 'Restart the terminal?', 'Ce qui est en cours sera arrêté.': 'Anything running will be stopped.',
  // Chat
  'Ouvre d’abord un fichier.': 'Open a file first.', 'Cette image est illisible.': 'Can’t read this image.', 'Envoi du fichier impossible.': 'Couldn’t upload the file.',
  '10 fichiers maximum par message.': '10 files maximum per message.', 'Retirer': 'Remove', 'Retirer {0}': 'Remove {0}', 'Réponds d’abord à la question de Claude.': 'Answer Claude’s question first.',
  'Claude n’est pas encore prêt : regarde dans le terminal.': 'Claude isn’t ready yet: check the terminal.', 'Photo ou capture d’écran': 'Photo or screenshot',
  'Depuis la photothèque, l’appareil photo ou tes fichiers.': 'From your photo library, camera or files.', 'Fichier': 'File', 'PDF, texte, données…': 'PDF, text, data…',
  'La suite se passe dans le terminal.': 'Continue in the terminal.', 'Planifier': 'Plan', 'Modifier seul': 'Accept edits', 'Sans demander': 'Never ask', 'Demander avant': 'Ask first',
  'Le mode « {0} » n’est pas disponible ici.': 'The “{0}” mode isn’t available here.', 'Attends que Claude ait fini, ou arrête-le.': 'Wait for Claude to finish, or stop it.',
  'Changer de modèle ?': 'Change model?', 'Le nouveau modèle devra relire toute la conversation : la prochaine réponse sera plus lente et consommera plus.': 'The new model has to reread the whole conversation: the next reply will be slower and use more of your plan.',
  'Changer': 'Change', 'Effort de réflexion': 'Thinking effort', 'Ce choix devient aussi celui de tes prochaines conversations Claude Code.': 'This also becomes the default for your next Claude Code conversations.',
  'Arrêter Claude': 'Stop Claude', 'Envoyer': 'Send', 'Copier': 'Copy', 'Copié': 'Copied', 'Copie impossible': 'Couldn’t copy', 'Image envoyée': 'Sent image',
  '{0} action précédente': '{0} earlier action', '{0} actions précédentes': '{0} earlier actions', '{0} fichier modifié': '{0} file changed', '{0} fichiers modifiés': '{0} files changed',
  'Ce plan te convient ?': 'Does this plan work for you?', 'Autoriser : {0}': 'Allow: {0}', 'Oui, lancer': 'Yes, go ahead', 'Autoriser': 'Allow', 'Autoriser toutes les modifications': 'Allow all edits',
  'Autoriser ce dossier': 'Allow this folder', 'Toujours autoriser': 'Always allow', 'Continuer à planifier': 'Keep planning', 'Refuser': 'Deny', 'Autre réponse': 'Other answer', 'Répondre': 'Answer', 'Ignorer': 'Skip',
  'La personne ne souhaite pas répondre à cette question.': 'The user does not wish to answer this question.', 'La personne a refusé. Demande-lui comment continuer.': 'The user declined. Ask them how to proceed.',
  'Réponds à chaque question.': 'Answer every question.', 'En cours': 'Current', 'Aucune conversation dans ce projet.': 'No conversations in this project.',
  'Lecture': 'Read', 'Modification': 'Edit', 'Écriture': 'Write', 'Commande': 'Command', 'Recherche': 'Search', 'Page web': 'Web page', 'Recherche web': 'Web search', 'Tâches': 'Tasks', 'Compétence': 'Skill',
  'Léger': 'Low', 'Moyen': 'Medium', 'Élevé': 'High', 'Très élevé': 'Very high',
  'Annuler la modification': 'Undo', 'Indenter': 'Indent', 'Claude demande avant chaque modification.': 'Claude asks before each edit.', 'Il modifie les fichiers sans demander.': 'Edits files without asking.', 'Il propose un plan, sans rien toucher.': 'Suggests a plan without changing anything.', 'Il avance seul et vérifie ce qui est risqué.': 'Works on its own and checks risky actions.', 'Travail complexe et quotidien': 'Complex, everyday work', 'Efficace pour les tâches simples': 'Efficient for simple tasks', 'Pour les défis les plus durs': 'For the hardest challenges', 'Le plus rapide': 'The fastest', 'Version précédente': 'Previous version',
  'Mentionner le fichier ouvert': 'Mention the open file',
  // Compte
  'Connecte-toi sur la page de Claude, puis colle ici le code qu’elle affiche.': 'Sign in on Claude’s page, then paste the code it shows here.', 'Colle le code ici…': 'Paste the code here…',
  'Claude Code n’est pas installé sur cette machine. Relance l’installation de Naticod.': 'Claude Code isn’t installed on this machine. Run the Naticod installer again.', 'Claude Code n’est pas installé sur cette machine.': 'Claude Code isn’t installed on this machine.',
  'Aucun compte Claude n’est connecté sur cette machine.': 'No Claude account is signed in on this machine.', 'Choisis d’abord un projet.': 'Choose a project first.', 'Changer de compte Claude ?': 'Switch Claude account?',
  'Le nouveau compte servira à Claude Code sur toute cette machine, y compris dans VS Code. Les réponses en cours dans Naticod s’arrêtent.': 'Claude Code will use the new account everywhere on this machine, including in VS Code. Replies in progress in Naticod will stop.',
  'Le compte Claude n’a pas pu être lu.': 'Couldn’t read the Claude account.', 'Se connecter à Claude': 'Sign in to Claude',
  
  'Déconnecter Claude ?': 'Sign out of Claude?', 'Claude Code sera déconnecté sur toute cette machine, y compris dans VS Code. Tes projets et tes conversations restent.': 'Claude Code will be signed out everywhere on this machine, including in VS Code. Your projects and conversations stay.',
  'Déconnecter': 'Sign out', 'Enregistre d’abord tes fichiers modifiés.': 'Save your changed files first.',
  // Réglages
  'Réglages': 'Settings',
  'Fermer': 'Close',
  'Machines': 'Machines',
  'Affichage': 'Display',
  'Cet appareil': 'This device',
  'Compte Claude': 'Claude account',
  'C’est le compte de Claude Code sur cette machine. Il sert aussi dans VS Code et dans son terminal.': 'This is the Claude Code account on this machine. VS Code and the machine’s terminal use it too.',
  'Lecture du compte…': 'Reading the account…',
  'Relance l’installation de Naticod.': 'Run the Naticod installer again.',
  'Claude est connecté': 'Claude is signed in',
  'Aucun compte connecté': 'No account signed in',
  'Claude ne peut pas répondre sans compte.': 'Claude can’t reply without an account.',
  'Changer de compte': 'Switch account',
  'Mes machines': 'My machines',
  'Cette machine': 'This machine',
  'Ouverte': 'Open now',
  'Ouvrir': 'Open',
  'Retirer {0} ?': 'Remove {0}?',
  'Elle quitte seulement cette liste. La machine et ses projets ne changent pas.': 'It’s only removed from this list. The machine and its projects don’t change.',
  'Chaque machine garde ses propres projets, son mot de passe Naticod et son compte Claude.': 'Each machine keeps its own projects, Naticod password and Claude account.',
  'Passer sur un serveur (VPS)': 'Move to a server (VPS)',
  'Il reste disponible même quand ton ordinateur est éteint. C’est une location payante chez un hébergeur.': 'It stays available even when your computer is off. You rent it from a hosting provider.',
  'Voir les étapes': 'Show the steps',
  'Prépare le serveur': 'Get the server ready',
  'Loue un VPS sous Ubuntu ou Debian, avec au moins 4 Go de mémoire.': 'Rent a VPS running Ubuntu or Debian, with at least 4 GB of memory.',
  'Installe Naticod dessus': 'Install Naticod on it',
  'Connecte-toi au serveur avec un compte normal, pas « root ». Tu peux le faire depuis le Terminal de Naticod. Puis lance :': 'Sign in to the server with a normal account, not “root”. You can do it from Naticod’s Terminal. Then run:',
  'Accepte Tailscale': 'Accept Tailscale',
  'L’installation te le propose. Prends le même compte Tailscale que sur cet appareil.': 'The installer offers it. Use the same Tailscale account as on this device.',
  'Ajoute son adresse ici': 'Add its address here',
  'L’adresse et le mot de passe s’affichent à la fin de l’installation. Remplis le formulaire plus bas, puis touche Ouvrir.': 'The address and password are shown at the end of the installation. Fill in the form below, then tap Open.',
  'Récupère tes projets': 'Bring your projects over',
  'Envoie chaque projet sur GitHub depuis cette machine, puis demande à Claude de le récupérer sur le serveur. Les fichiers que Git ignore, comme .env, sont à recopier à la main.': 'Push each project to GitHub from this machine, then ask Claude to fetch it on the server. Copy the files Git ignores, such as .env, by hand.',
  'Ajouter une machine': 'Add a machine',
  'Nom': 'Name',
  'Adresse': 'Address',
  'Mon serveur': 'My server',
  'ma-machine.exemple.ts.net': 'my-machine.example.ts.net',
  'Entre l’adresse de ta machine.': 'Enter your machine’s address.',
  'Cette adresse n’est pas valable. Elle ressemble à ma-machine.exemple.ts.net.': 'This address isn’t valid. It looks like my-machine.example.ts.net.',
  'L’adresse doit commencer par https://.': 'The address must start with https://.',
  'C’est la machine que tu utilises déjà.': 'That’s the machine you’re already using.',
  'Langue': 'Language',
  'Taille du texte': 'Text size',
  'Chat avec Claude': 'Chat with Claude',
  'Terminal de Claude': 'Claude’s terminal',
  'Écran d’accueil': 'Home Screen',
  'Naticod s’ouvre en plein écran, avec sa propre icône.': 'Naticod opens full screen, with its own icon.',
  'Voir comment faire': 'Show me how',
  'Connexion à Naticod': 'Naticod sign-in',
  'Il faudra ton mot de passe Naticod pour revenir. Claude et tes projets ne changent pas.': 'You’ll need your Naticod password to come back. Claude and your projects don’t change.',
  'Quitter sur cet appareil': 'Sign out on this device',
  'Quitter sur tous mes appareils': 'Sign out on all my devices',
  'Mot de passe oublié ?': 'Forgot your password?',
  'Tape': 'Run',
  'sur ta machine pour en créer un nouveau.': 'on your machine to create a new one.',
  // Conversations
  'Conversations ouvertes': 'Open conversations', 'Fermer {0}': 'Close {0}', 'Cette conversation est déjà nouvelle.': 'This conversation is already new.', 'Ferme d’abord une conversation : {0} sont déjà ouvertes.': 'Close a conversation first: {0} are already open.', 'Fermer cette conversation ?': 'Close this conversation?', 'Claude y travaille encore : il s’arrêtera. Tu la retrouveras dans les conversations passées.': 'Claude is still working in it and will stop. You’ll find it in past conversations.',
  // Coupure
  'Ta machine est déconnectée.': 'Your machine is disconnected.', 'Vérifie qu’elle est allumée et que Tailscale est actif. Naticod réessaie tout seul.': 'Check that it’s on and that Tailscale is active. Naticod keeps trying.', 'Connexion rétablie': 'Back online',
  // Écran d'accueil
  'Mets Naticod sur ton écran d’accueil': 'Add Naticod to your Home Screen', 'Il s’ouvrira en plein écran, comme une application.': 'It will open full screen, like an app.',
  'Touche': 'Tap', 'Partager': 'Share', 'dans la barre du navigateur. Si tu ne le vois pas, regarde dans le menu': 'in the browser bar. If you don’t see it, look in the menu', 'Choisis': 'Choose', 'Sur l’écran d’accueil': 'Add to Home Screen',
  '. Fais défiler la liste si besoin.': '. Scroll the list if needed.', ', puis ouvre Naticod avec sa nouvelle icône.': ', then open Naticod with its new icon.', 'Ne plus afficher': 'Don’t show again', 'Compris': 'Got it',
  // Aperçu des sites
  'Port du site déjà lancé': 'Port of the running site', 'Le site démarre…': 'The site is starting…', 'Le site s’est arrêté.': 'The site stopped.', 'Ce projet est un site à lancer.': 'This project is a site you can run.',
  'Commande : {0}': 'Command: {0}', 'Il faut d’abord installer ses modules, puis lancer {0}.': 'Its packages must be installed first, then {0} will run.', 'Lancer le site': 'Run the site', 'Installer et lancer': 'Install and run',
  'Déjà lancé par Claude ? Son port :': 'Already started by Claude? Its port:', 'Afficher': 'Show',
  // Touches
  'Rétablir': 'Redo', 'Chercher': 'Find', 'Échap': 'Esc', 'Tabulation': 'Tab', 'Changer de mode': 'Change mode', 'Haut': 'Up', 'Bas': 'Down', 'Gauche': 'Left', 'Droite': 'Right', 'Entrée': 'Enter',
  // Venus du serveur
  'Chemin invalide': 'Invalid path', 'Chemin hors du dossier des projets': 'Path outside the projects folder', 'Lien symbolique cassé': 'Broken symbolic link', 'Ce n\'est pas un fichier': 'Not a file',
  'Fichier trop lourd (5 Mo maximum)': 'File too large (5 MB maximum)', 'Ce fichier n\'est pas du texte UTF-8': 'This file isn’t UTF-8 text', 'Liste invalide': 'Invalid list', 'Contenu invalide': 'Invalid content',
  'Le fichier a changé sur le disque': 'The file changed on disk', 'Ce nom existe déjà': 'This name already exists', 'Impossible de renommer la racine': 'Can’t rename the root folder', 'Impossible de supprimer la racine': 'Can’t delete the root folder',
  'Claude Code ne répond pas.': 'Claude Code isn’t responding.', 'Fichier vide': 'Empty file', 'Requête invalide': 'Invalid request', 'Introuvable': 'Not found', 'Trop d’essais. Réessaie dans 15 minutes.': 'Too many attempts. Try again in 15 minutes.',
  'Mot de passe incorrect': 'Wrong password', 'Connexion requise': 'Sign-in required', 'Origine refusée': 'Origin refused', 'Méthode refusée': 'Method not allowed', 'Accès refusé par le système': 'Access denied by the system',
  'Fichier trop lourd pour être affiché ici.': 'File too large to show here.', 'Ce numéro de port ne convient pas.': 'This port number can’t be used.',
  'Interrompu': 'Interrupted', 'Début de la conversation résumé pour gagner de la place.': 'Start of the conversation summarized to save space.',
};
// Phrases du serveur avec une valeur dedans.
const LEVELS = { léger: 'low', moyen: 'medium', élevé: 'high', 'très élevé': 'very high', maximum: 'maximum', automatique: 'automatic' };
const PARTS = [
  [/^Modèle : (.+)$/, (m) => `Model: ${m[1]}`], [/^Effort : (.+)$/, (m) => `Effort: ${LEVELS[m[1]] || m[1]}`],
  [/^Trop lourd \((\d+) Mo maximum\)$/, (m) => `Too large (${m[1]} MB maximum)`], [/^Rien ne répond sur le port (\d+)\.$/, (m) => `Nothing is responding on port ${m[1]}.`],
];

export function tr(text, ...values) {
  const out = LANG === 'fr' ? text : Object.hasOwn(EN, text) ? EN[text] : text;
  return values.length ? out.replace(/\{(\d)\}/g, (_, n) => values[n]) : out;
}
export function trServer(text) {
  if (LANG === 'fr' || typeof text !== 'string') return text;
  if (Object.hasOwn(EN, text)) return EN[text];
  for (const [re, make] of PARTS) { const m = re.exec(text); if (m) return make(m); }
  return text;
}

// Traduit la page de départ, avant qu'elle soit montrée.
export function translatePage() {
  document.documentElement.lang = LANG;
  if (LANG === 'fr') return;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const n = walk.currentNode, key = n.data.trim();
    if (key && Object.hasOwn(EN, key)) n.data = n.data.replace(key, () => EN[key]);
  }
  for (const n of document.body.querySelectorAll('[title],[aria-label],[placeholder]')) {
    for (const a of ['title', 'aria-label', 'placeholder']) if (n.hasAttribute(a)) n.setAttribute(a, tr(n.getAttribute(a)));
  }
}
