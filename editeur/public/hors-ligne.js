// Page gardée sur l'appareil, montrée quand la machine ne répond pas. Elle doit marcher seule.
const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const FR = (read('lang') || (navigator.language || '').slice(0, 2).toLowerCase()) === 'fr';
const m = (fr, en) => (FR ? fr : en);
const $ = (id) => document.getElementById(id);
document.documentElement.lang = m('fr', 'en');
$('wait').textContent = m('Connexion à ta machine…', 'Connecting to your machine…');
$('retry').textContent = m('Réessayer', 'Try again');

// Les autres machines enregistrées dans les réglages, s'il y en a.
try {
  for (const { name, url } of JSON.parse(read('machines')) || []) {
    if (new URL(url).protocol !== 'https:') continue;
    const a = document.createElement('a');
    a.href = url;
    a.textContent = m(`Ouvrir ${name}`, `Open ${name}`);
    $('retry').after(a);
  }
} catch { /* liste illisible : on s'en passe */ }

function explain() {
  const online = navigator.onLine;
  document.querySelector('h1').textContent = online ? m('Ta machine est déconnectée', 'Your machine is disconnected') : m('Tu n’es pas connecté à Internet', 'You’re not connected to the internet');
  $('text').textContent = m('Naticod réessaie tout seul et s’ouvrira dès son retour.', 'Naticod keeps trying and will open as soon as it’s back.');
  $('look').textContent = online ? m('Vérifie que :', 'Check that:') : m('Vérifie :', 'Check:');
  const causes = online ? [
    m('ta machine est allumée et réveillée ;', 'your machine is on and awake;'),
    m('Tailscale est actif sur ta machine et sur cet appareil ;', 'Tailscale is active on your machine and on this device;'),
    m('ta machine est connectée à Internet.', 'your machine is connected to the internet.'),
  ] : [m('le Wi-Fi ou les données mobiles de cet appareil.', 'this device’s Wi-Fi or mobile data.')];
  document.querySelector('ul').replaceChildren(...causes.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  $('wait').hidden = true;
  $('off').hidden = false;
}

let timer;
let busy = false;
async function check() {
  if (busy) return;
  busy = true;
  clearTimeout(timer);
  const stop = new AbortController();
  const late = setTimeout(() => stop.abort(), 7000);
  try {
    const res = await fetch(`/icon.svg?${Date.now()}`, { cache: 'no-store', signal: stop.signal });
    if (res.ok) return location.reload();
  } catch { /* toujours pas là */ } finally { clearTimeout(late); busy = false; }
  explain();
  timer = setTimeout(check, 4000);
}
$('retry').onclick = async () => {
  $('retry').disabled = true;
  $('retry').textContent = m('Vérification…', 'Checking…');
  await Promise.all([check(), new Promise((done) => { setTimeout(done, 600); })]);
  $('retry').disabled = false;
  $('retry').textContent = m('Réessayer', 'Try again');
};
addEventListener('online', check);
document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
check();
