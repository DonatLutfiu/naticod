// Fenêtre « Réglages » : compte Claude, machines, affichage, connexion de l'appareil.
import { LANG, setLang, tr } from './langue.js';

const $ = (id) => document.getElementById(id);
const COMMAND = `curl -fsSL https://naticod.vercel.app/installer.sh | bash${LANG === 'en' ? ' -s en' : ''}`;
export const SIZES = {
  code: { key: 'codeSize', normal: 14.5 },
  chat: { key: 'chatSize', normal: 14 },
  term: { key: 'claudeSize', normal: 13 },
};

// Renvoie l'adresse complète d'une machine, ou l'erreur à afficher.
export function readAddress(text) {
  text = text.trim();
  if (!text) return { error: tr('Entre l’adresse de ta machine.') };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try { url = new URL(text); } catch { return { error: tr('Cette adresse n’est pas valable. Elle ressemble à ma-machine.exemple.ts.net.') }; }
  if (url.protocol !== 'https:') return { error: tr('L’adresse doit commencer par https://.') };
  if (url.username || url.password || !url.hostname.includes('.')) return { error: tr('Cette adresse n’est pas valable. Elle ressemble à ma-machine.exemple.ts.net.') };
  if (url.origin === location.origin) return { error: tr('C’est la machine que tu utilises déjà.') };
  return { url: url.origin };
}

export function createSettings({ store, el, ask, toast, guard, account, signIn, signOut, leave, unsaved, sizes, install }) {
  const d = $('settings');
  const panes = [...d.querySelectorAll('[data-pane]')];
  const tabs = [...d.querySelectorAll('[data-tab]')];

  function show(name) {
    for (const p of panes) p.hidden = p.dataset.pane !== name;
    for (const t of tabs) t.setAttribute('aria-selected', String(t.dataset.tab === name));
    $('settings-body').scrollTop = 0;
    if (name === 'machines') { drawMachines(); setGuide(false); }
  }
  tabs.forEach((t, i) => {
    t.onclick = () => show(t.dataset.tab);
    t.onkeydown = (e) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = tabs[(i + step + tabs.length) % tabs.length];
      next.focus();
      next.click();
    };
  });

  // Ferme d'abord : un message s'afficherait sous la fenêtre.
  const thenClose = (fn) => guard(async () => { d.close(); await fn(); });
  const ifSaved = (fn) => thenClose(() => (unsaved() ? toast(tr('Enregistre d’abord tes fichiers modifiés.')) : fn()));

  /* Claude */
  let reading = 0;
  async function drawAccount(known) {
    const n = ++reading;
    const [title, detail] = $('claude-card').querySelectorAll('strong,small');
    const fill = (state, a, b) => { $('claude-card').dataset.state = state; title.textContent = a; detail.textContent = b; };
    $('claude-login').hidden = $('claude-logout').hidden = true;
    fill('wait', tr('Lecture du compte…'), '');
    let a;
    try { a = known || await account(); } catch (e) { if (n === reading) fill('off', tr('Le compte Claude n’a pas pu être lu.'), e.message); return; }
    if (n !== reading) return;
    const plan = a.plan && a.plan[0].toUpperCase() + a.plan.slice(1);
    if (a.installed === false) fill('off', tr('Claude Code n’est pas installé sur cette machine.'), tr('Relance l’installation de Naticod.'));
    else if (a.unknown) fill('off', tr('Le compte Claude n’a pas pu être lu.'), '');
    else if (a.loggedIn) fill('on', a.email || tr('Claude est connecté'), [plan, a.org].filter(Boolean).join(', '));
    else fill('off', tr('Aucun compte connecté'), tr('Claude ne peut pas répondre sans compte.'));
    $('claude-login').hidden = a.installed === false;
    $('claude-login').textContent = a.loggedIn ? tr('Changer de compte') : tr('Se connecter à Claude');
    $('claude-login').classList.toggle('primary', !a.loggedIn);
    $('claude-logout').hidden = !a.loggedIn;
  }
  $('claude-login').onclick = thenClose(signIn);
  $('claude-logout').onclick = guard(async () => { const a = await signOut(); if (a) await drawAccount(a); });

  /* Machines */
  const machines = () => {
    const list = store.get('machines', []);
    return Array.isArray(list) ? list.filter((m) => m && typeof m.url === 'string' && typeof m.name === 'string' && readAddress(m.url).url === m.url) : [];
  };
  function drawMachines() {
    const line = (name, address, ...buttons) => el('li', {}, el('div', {}, el('strong', { textContent: name }), el('small', { textContent: address })), ...buttons);
    $('machine-list').replaceChildren(
      line(tr('Cette machine'), location.host, el('span', { className: 'badge', textContent: tr('Ouverte') })),
      ...machines().map((m) => {
        const address = m.url.replace('https://', '');
        const open = el('button', { textContent: tr('Ouvrir'), className: 'primary', onclick: () => (unsaved() ? ifSaved(() => {})() : location.assign(m.url)) });
        const remove = el('button', { textContent: tr('Retirer'), onclick: guard(async () => {
          if (!await ask({ title: tr('Retirer {0} ?', m.name), text: tr('Elle quitte seulement cette liste. La machine et ses projets ne changent pas.'), actions: [[tr('Retirer'), 'ok', 'primary']] })) return;
          store.set('machines', machines().filter((x) => x.url !== m.url));
          drawMachines();
        }) });
        open.setAttribute('aria-label', `${tr('Ouvrir')} ${m.name}`);
        remove.setAttribute('aria-label', `${tr('Retirer')} ${m.name}`);
        return line(m.name, address, remove, open);
      }),
    );
  }
  function setGuide(on) {
    $('vps-guide').hidden = !on;
    $('vps-show').setAttribute('aria-expanded', String(on));
  }
  $('vps-show').onclick = () => setGuide($('vps-guide').hidden);
  $('vps-command').textContent = COMMAND;
  $('vps-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(COMMAND);
      $('vps-copy').textContent = tr('Copié');
      setTimeout(() => { $('vps-copy').textContent = tr('Copier'); }, 2000);
    } catch { getSelection().selectAllChildren($('vps-command')); }
  };
  $('machine-form').onsubmit = (e) => {
    e.preventDefault();
    const { url, error } = readAddress($('machine-url').value);
    $('machine-error').textContent = error || '';
    if (error) return $('machine-url').focus();
    const name = $('machine-name').value.trim() || new URL(url).hostname.split('.')[0];
    store.set('machines', [...machines().filter((m) => m.url !== url), { name, url }]);
    $('machine-form').reset();
    drawMachines();
    $('machine-list').scrollIntoView({ block: 'nearest' });
  };

  /* Affichage */
  for (const b of d.querySelectorAll('[data-lang]')) {
    b.setAttribute('aria-pressed', String(b.dataset.lang === LANG));
    b.onclick = () => { if (b.dataset.lang !== LANG) ifSaved(() => setLang(b.dataset.lang))(); };
  }
  const drawSizes = () => {
    for (const row of d.querySelectorAll('[data-size]')) row.querySelector('output').textContent = sizes.get(row.dataset.size).toLocaleString(LANG);
  };
  for (const row of d.querySelectorAll('[data-size]')) {
    const [less, more] = row.querySelectorAll('button');
    less.onclick = () => { sizes.step(row.dataset.size, -1); drawSizes(); };
    more.onclick = () => { sizes.step(row.dataset.size, 1); drawSizes(); };
  }

  /* Cet appareil */
  $('device-install').hidden = !install;
  $('device-install').querySelector('button').onclick = thenClose(() => install());
  $('leave').onclick = ifSaved(() => leave(false));
  $('leave-all').onclick = ifSaved(() => leave(true));

  $('settings-close').onclick = () => d.close();
  d.addEventListener('click', (e) => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  });
  return function open(name = 'claude') {
    show(name);
    drawSizes();
    $('machine-error').textContent = '';
    d.showModal();
    drawAccount();
  };
}
