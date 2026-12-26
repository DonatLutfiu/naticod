// Choix de la connexion et liste des machines. Rien ne quitte ce navigateur.
const $ = id => document.getElementById(id);
const CLE = 'naticod-machines';
// La page anglaise utilise le même script.
const EN = document.documentElement.lang === 'en';
const m = (fr, en) => (EN ? en : fr);
const ORDI = m('ordinateur', 'computer'), SERVEUR = m('serveur', 'server'); // aussi les # de la page
const NOMS = { [ORDI]: m('Mon ordinateur', 'My computer'), [SERVEUR]: m('Mon serveur', 'My server') };
const TYPES = { ordinateur: ORDI, computer: ORDI, serveur: SERVEUR, server: SERVEUR };
let courante = null; // machine affichée dans le résultat
let essai = 0;

// Une adresse valable est en https. Seul l'ordinateur lui-même peut être joint en http.
function lireAdresse(texte) {
  texte = texte.trim();
  if (!texte) return { erreur: m('Entre l’adresse de ton Naticod.', 'Enter your Naticod address.') };
  const local = /^(https?:\/\/)?(localhost|127\.0\.0\.1)(:|\/|$)/i.test(texte);
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(texte)) texte = (local ? 'http://' : 'https://') + texte;
  let url;
  try { url = new URL(texte); } catch { return { erreur: m('Cette adresse n’est pas valable. Elle ressemble à ma-machine.exemple.ts.net.', 'This address isn’t valid. It looks like my-machine.example.ts.net.') }; }
  if (url.username || url.password) return { erreur: m('Entre seulement l’adresse, sans identifiant ni mot de passe.', 'Enter only the address, without a user name or password.') };
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return { erreur: m('L’adresse doit commencer par https://. La commande « naticod adresse » donne la bonne.', 'The address must start with https://. Run “naticod address” to get the right one.') };
  if (!local && !url.hostname.includes('.')) return { erreur: m('Il manque la fin de l’adresse. Elle ressemble à ma-machine.exemple.ts.net.', 'The end of the address is missing. It looks like my-machine.example.ts.net.') };
  if (url.origin === location.origin) return { erreur: m('C’est l’adresse de ce site. Entre celle de ta machine.', 'That’s this website’s address. Enter your machine’s.') };
  return { adresse: url.origin };
}

function lireMachines() {
  try {
    const liste = JSON.parse(localStorage.getItem(CLE));
    return Array.isArray(liste) ? liste.filter(x => x && Object.hasOwn(TYPES, x.type) && typeof x.adresse === 'string' && lireAdresse(x.adresse).adresse === x.adresse).map(x => ({ ...x, type: TYPES[x.type] })) : [];
  } catch { return []; }
}
function garder(liste) {
  try { localStorage.setItem(CLE, JSON.stringify(liste)); } catch { /* navigation privée : on continue sans mémoire */ }
}

// Chrome protège le réseau privé, dont Tailscale : sans autorisation, un échec ne voudrait rien dire.
async function reseauFerme() {
  if (location.protocol !== 'https:') return false;
  for (const name of ['local-network', 'local-network-access']) {
    try { return (await navigator.permissions.query({ name })).state !== 'granted'; } catch { /* nom inconnu de ce navigateur */ }
  }
  return false;
}

// Dit seulement si la machine répond : le navigateur ne laisse pas lire la réponse.
// Renvoie null si ce navigateur interdit de vérifier.
async function repond(adresse) {
  if (await reseauFerme()) return null;
  try {
    await fetch(adresse, { mode: 'no-cors', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    return true;
  } catch { return false; }
}

function montrerMachines(liste) {
  $('machines').replaceChildren(...liste.map(x => {
    const li = document.createElement('li'), infos = document.createElement('div');
    const nom = document.createElement('strong'), adresse = document.createElement('small');
    nom.textContent = NOMS[x.type];
    adresse.textContent = x.adresse.replace(/^https:\/\//, '');
    infos.append(nom, adresse);
    const ouvrir = document.createElement('a');
    ouvrir.className = 'bouton';
    ouvrir.href = x.adresse;
    ouvrir.textContent = m('Ouvrir', 'Open');
    ouvrir.setAttribute('aria-label', `${m('Ouvrir', 'Open')} ${x.adresse}`);
    const retirer = document.createElement('button');
    retirer.type = 'button';
    retirer.className = 'bouton second';
    retirer.textContent = m('Retirer', 'Remove');
    retirer.setAttribute('aria-label', `${m('Retirer', 'Remove')} ${x.adresse}`);
    retirer.addEventListener('click', () => {
      if (!confirm(m(`Retirer ${x.adresse} de cette liste ? Ta machine et tes projets ne changent pas.`, `Remove ${x.adresse} from this list? Your machine and projects don’t change.`))) return;
      garder(lireMachines().filter(y => y.adresse !== x.adresse));
      afficher();
    });
    li.append(infos, ouvrir, retirer);
    return li;
  }));
}

function vue(nom) {
  for (const s of document.querySelectorAll('[data-vue]')) s.hidden = s.dataset.vue !== nom;
  scrollTo(0, 0);
}

function afficher(evenement) {
  essai++; // une vérification en cours ne doit pas changer la page affichée ensuite
  $('connecter').disabled = false;
  $('connecter').textContent = m('Connecter', 'Connect');
  const machines = lireMachines();
  let page = location.hash.slice(1);
  if (page === 'resultat' && !courante) page = '';
  if (!['choix', ORDI, SERVEUR, 'resultat'].includes(page)) page = machines.length ? 'machines' : 'choix';
  if (NOMS[page]) {
    for (const e of document.querySelectorAll('[data-pour]')) e.hidden = e.dataset.pour !== page;
    $('titre-etapes').textContent = page === SERVEUR ? m('Connecter mon serveur', 'Connect my server') : m('Connecter mon ordinateur', 'Connect my computer');
    $('formulaire').dataset.type = page;
    $('erreur').hidden = true;
    vue('etapes');
  } else {
    if (page === 'machines') montrerMachines(machines);
    $('vers-machines').hidden = !machines.length;
    vue(page);
  }
  if (evenement) document.querySelector('[data-vue]:not([hidden]) h1').focus({ preventScroll: true });
}

function montrerResultat(reponse) {
  const ok = reponse !== false;
  $('titre-resultat').textContent = reponse === null ? m('Ton adresse est enregistrée', 'Your address is saved') : ok ? m('Ta machine répond', 'Your machine is responding') : m('Ta machine ne répond pas', 'Your machine isn’t responding');
  $('adresse-resultat').textContent = ok ? courante.adresse : m(`Aucune réponse de ${courante.adresse}. Vérifie ces trois points :`, `No response from ${courante.adresse}. Check these three things:`);
  $('causes').hidden = ok;
  $('astuce').hidden = !ok;
  $('reessayer').hidden = ok;
  $('ouvrir').href = courante.adresse;
  $('ouvrir').textContent = ok ? m('Ouvrir mon Naticod', 'Open my Naticod') : m('Ouvrir quand même', 'Open anyway');
  $('ouvrir').classList.toggle('second', !ok);
  $('corriger').href = '#' + courante.type;
  $('corriger').hidden = ok;
}

$('formulaire').addEventListener('submit', async e => {
  e.preventDefault();
  const { adresse, erreur } = lireAdresse($('adresse').value);
  $('erreur').textContent = erreur || '';
  $('erreur').hidden = !erreur;
  if (erreur) return $('adresse').focus();
  const n = ++essai, type = $('formulaire').dataset.type;
  $('connecter').disabled = true;
  $('connecter').textContent = m('Vérification…', 'Checking…');
  const ok = await repond(adresse);
  if (n !== essai) return;
  courante = { type, adresse };
  // Une adresse qui ne répond pas n'est gardée que si la personne l'ouvre quand même.
  if (ok !== false) garder([courante, ...lireMachines().filter(x => x.adresse !== adresse)]);
  montrerResultat(ok);
  location.hash = 'resultat';
});

$('reessayer').addEventListener('click', async () => {
  const n = ++essai, bouton = $('reessayer');
  bouton.disabled = true;
  bouton.textContent = m('Vérification…', 'Checking…');
  const ok = await repond(courante.adresse);
  bouton.disabled = false;
  bouton.textContent = m('Réessayer', 'Try again');
  if (n !== essai) return;
  if (ok !== false) garder([courante, ...lireMachines().filter(x => x.adresse !== courante.adresse)]);
  montrerResultat(ok);
});

$('ouvrir').addEventListener('click', () => garder([courante, ...lireMachines().filter(x => x.adresse !== courante.adresse)]));

addEventListener('hashchange', afficher);
afficher();
