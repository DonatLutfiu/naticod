import { basicSetup } from 'codemirror';
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab, undo, redo, indentMore } from '@codemirror/commands';
import { openSearchPanel } from '@codemirror/search';
import { HighlightStyle, syntaxHighlighting, indentUnit, syntaxTree } from '@codemirror/language';
import { linter, forEachDiagnostic } from '@codemirror/lint';
import { tags as t, highlightCode } from '@lezer/highlight';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { php } from '@codemirror/lang-php';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { createChat, EFFORTS } from './chat.js';
import { createSettings, SIZES } from './reglages.js';
import { LANG, setLang, tr, translatePage, trServer } from './langue.js';

translatePage();

// Écran d'ouverture : il part à la fin de son animation, ou dès qu'on le touche.
const intro = document.getElementById('intro');
intro.onclick = () => intro.remove();
Promise.allSettled(intro.getAnimations().map((a) => a.finished)).then(() => intro.remove());

const $ = (id) => document.getElementById(id);
const base = (p) => p.split('/').pop();
const parent = (p) => p.split('/').slice(0, -1).join('/');
const join = (a, b) => (a ? `${a}/${b}` : b);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}
const CROSS = '<svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19"/></svg>';

/* ---------- Échanges avec le serveur ---------- */

async function call(name, body = {}) {
  let res;
  try {
    res = await fetch(`/api/${name}`, { method: 'POST', body: JSON.stringify(body) });
  } catch {
    throw new Error(tr('Serveur injoignable. Vérifie que ta machine est allumée et connectée.'));
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 401 && name !== 'login') showLogin();
  throw Object.assign(new Error(trServer(data.error) || tr('Erreur du serveur')), data, { status: res.status });
}

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3200);
}
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };

// Renvoie la valeur du bouton choisi, ou le texte saisi, ou null si on annule.
function ask({ title, text = '', value, actions }) {
  const d = $('dialog');
  const input = d.querySelector('input');
  d.querySelector('h2').textContent = title;
  d.querySelector('p').textContent = text;
  input.hidden = value === undefined;
  input.value = value ?? '';
  // Premier bouton du formulaire = celui que déclenche la touche Entrée.
  const [main, ...rest] = actions.map(([label, val, cls = '']) => el('button', { textContent: label, value: val, className: cls }));
  const cancel = el('button', { textContent: tr('Annuler'), value: '', type: 'button', onclick: () => d.close('') });
  main.style.order = 9;
  d.querySelector('.actions').replaceChildren(main, cancel, ...rest);
  d.returnValue = '';
  d.showModal();
  if (!input.hidden) input.select();
  return new Promise((done) => {
    d.onclose = () => done(!d.returnValue ? null : input.hidden ? d.returnValue : input.value.trim() || null);
  });
}

/* ---------- Connexion ---------- */

function showLogin() {
  $('app').hidden = true;
  $('login').hidden = false;
}
$('login-lang').textContent = LANG === 'fr' ? 'English' : 'Français';
$('login-lang').onclick = () => setLang(LANG === 'fr' ? 'en' : 'fr');
$('login').onsubmit = async (e) => {
  e.preventDefault();
  $('login-error').textContent = '';
  try {
    await call('login', { password: $('password').value });
    $('password').value = '';
    await start();
  } catch (err) {
    $('login-error').textContent = err.message;
  }
};

/* ---------- Éditeur ---------- */

const colors = HighlightStyle.define([
    { tag: [t.keyword, t.modifier, t.operatorKeyword, t.bool, t.null, t.atom], color: '#569cd6' },
    { tag: [t.controlKeyword, t.moduleKeyword], color: '#c586c0' },
    { tag: [t.string, t.special(t.string)], color: '#ce9178' },
    { tag: t.regexp, color: '#d16969' },
    { tag: t.number, color: '#b5cea8' },
    { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#dcdcaa' },
    { tag: t.tagName, color: '#569cd6' },
    { tag: [t.typeName, t.className], color: '#4ec9b0' },
    { tag: [t.variableName, t.attributeName, t.propertyName], color: '#9cdcfe' },
    { tag: [t.comment, t.meta], color: '#6a9955' },
    { tag: t.heading, color: '#569cd6', fontWeight: 'bold' },
    { tag: [t.link, t.url], color: '#f7a24b', textDecoration: 'underline' },
    { tag: t.strong, fontWeight: 'bold' }, { tag: t.emphasis, fontStyle: 'italic' },
    { tag: t.invalid, color: '#ff7070' },
]);

const theme = [
  EditorView.theme({
    '&': { backgroundColor: '#0e101c', color: '#cfd1dc', fontSize: 'var(--code-size)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace', lineHeight: '1.6' },
    '.cm-content': { caretColor: '#ed8211' },
    '.cm-cursor': { borderLeftColor: '#ed8211', borderLeftWidth: '2px' },
    '.cm-gutters': { backgroundColor: '#0e101c', color: '#5d6279', border: 'none' },
    '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: '#ffffff0a' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: '#ed821144' },
    '.cm-panels, .cm-tooltip': { backgroundColor: '#141726', color: '#cfd1dc', border: '1px solid #2e334a' },
    '.cm-panel.cm-search': { padding: '8px 34px 8px 8px' },
    '.cm-textfield': { fontSize: '16px', width: 'auto', minHeight: '34px' },
    '.cm-button': { backgroundImage: 'none', backgroundColor: '#2e334a', border: 'none', minHeight: '34px' },
    '.cm-tooltip-autocomplete > ul > li': { padding: '7px 10px' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#ed821144', color: '#ffffff' },
  }, { dark: true }),
  syntaxHighlighting(colors),
];
function language(name) {
  const ext = name.split('.').pop().toLowerCase();
  if (['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx'].includes(ext)) return javascript({ jsx: !['ts'].includes(ext), typescript: ext.startsWith('ts') });
  if (['html', 'htm', 'vue', 'svelte'].includes(ext)) return html();
  if (['css', 'scss', 'less'].includes(ext)) return css();
  if (['json', 'webmanifest'].includes(ext)) return json();
  if (['md', 'markdown'].includes(ext)) return markdown();
  if (ext === 'py') return python();
  if (ext === 'php') return php();
  return [];
}

let project = null;
let files = []; // { path, state, scroll, saved, mtime, dirty, conflict }
let current = null;
const lang = new Compartment();
const view = new EditorView({
  parent: $('editor'),
  dispatchTransactions(trs, v) {
    v.update(trs);
    if (current && trs.some((tr) => tr.docChanged)) {
      const dirty = !v.state.doc.eq(current.saved);
      if (dirty !== current.dirty) { current.dirty = dirty; drawTabs(); }
    }
    drawStatus();
  },
});

// Souligne les erreurs : syntaxe partout, types en plus si le projet utilise TypeScript.
const checkErrors = linter(async (v) => {
  const file = current;
  if (!file || file.kind || project === null) return [];
  const { doc } = v.state;
  if (/\.(py|php)$/i.test(file.path)) {
    const out = [];
    syntaxTree(v.state).iterate({ enter(n) { if (n.type.isError && out.length < 10) out.push({ from: n.from, to: Math.max(n.to, Math.min(n.from + 1, doc.length)), severity: 'error', message: tr('Erreur de syntaxe') }); } });
    return out;
  }
  if (!/\.([mc]?[jt]s|[jt]sx|css|json)$/i.test(file.path)) return [];
  const list = await call('lint', { project, path: file.path, text: v.state.sliceDoc() }).catch(() => []);
  if (current !== file || !v.state.doc.eq(doc)) return [];
  return list.filter((d) => d.line <= doc.lines).map((d) => {
    const from = Math.min(doc.line(d.line).from + d.col, doc.length);
    return { from, to: Math.min(from + d.length, doc.length), severity: d.error ? 'error' : 'warning', message: d.text };
  });
}, { delay: 800 });

function makeState(path, text) {
  // Conserve les fins de ligne Windows si le fichier en utilise.
  const crlf = text.includes('\r\n') && !/[^\r]\n/.test(text);
  const tab = /^\t/m.test(text);
  return EditorState.create({
    doc: text,
    extensions: [
      crlf ? EditorState.lineSeparator.of('\r\n') : [],
      indentUnit.of(tab ? '\t' : '  '),
      EditorState.tabSize.of(tab ? 4 : 2),
      keymap.of([{ key: 'Mod-s', run: () => (save(), true) }, indentWithTab]),
      basicSetup, checkErrors, theme, lang.of(language(base(path))),
      EditorView.contentAttributes.of({ autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' }),
    ],
  });
}

function stash() {
  if (current) { current.state = view.state; current.scroll = view.scrollDOM.scrollTop; }
}

function show(file) {
  $('app').classList.remove('on-shell');
  stash();
  current = file;
  if (file) {
    view.setState(file.state);
    requestAnimationFrame(() => { view.scrollDOM.scrollTop = file.scroll || 0; });
  }
  $('empty').hidden = Boolean(file);
  drawViewer();
  remember();
  drawTabs();
  drawNotice();
  markTree();
  drawStatus();
  drawKeys();
}

async function openFile(path) {
  let file = files.find((f) => f.path === path && f.kind !== 'diff');
  if (!file && IMAGE.test(path)) return openSpecial(path, 'image');
  if (!file) {
    const owner = project;
    const { text, mtime } = await call('read', { path });
    if (owner !== project) return;
    file = files.find((f) => f.path === path && f.kind !== 'diff');
    if (!file) {
      const state = makeState(path, text);
      file = { path, state, saved: state.doc, mtime, dirty: false };
      files.push(file);
    }
  }
  show(file);
  if (overlayTree()) toggleTree(true);
}

/* Onglets sans texte à modifier : images et changements Git. */

const IMAGE = /\.(png|jpe?g|gif|webp|avif|ico)$/i;
async function openSpecial(path, kind) {
  let file = files.find((f) => f.path === path && f.kind === kind);
  if (!file) {
    const owner = project;
    const [mtime] = await call('stat', { paths: [path] });
    if (owner !== project) return;
    const state = EditorState.create({ doc: '' });
    file = { path, kind, state, saved: state.doc, mtime, dirty: false };
    files.push(file);
  }
  show(file);
  if (overlayTree()) toggleTree(true);
}

function drawViewer() {
  const box = $('viewer');
  const file = current;
  $('view-image').hidden = !file || Boolean(file.kind) || !/\.svg$/i.test(file.path);
  box.hidden = !file?.kind;
  $('editor').hidden = Boolean(file?.kind);
  box.className = file?.kind ? `see-${file.kind}` : '';
  if (!file?.kind) return box.replaceChildren();
  if (file.kind === 'image') {
    const info = el('p');
    const img = el('img', { alt: base(file.path), src: `/raw?${new URLSearchParams({ path: file.path, t: file.mtime })}`, onload: () => { info.textContent = `${img.naturalWidth} × ${img.naturalHeight} pixels`; }, onerror: () => { info.textContent = tr('Image illisible.'); } });
    return box.replaceChildren(img, info);
  }
  drawDiff(file, box);
}
$('view-image').onclick = guard(() => openSpecial(current.path, 'image'));

async function drawDiff(file, box) {
  let r;
  try { r = await call('gitDiff', { project, file: file.path.slice(project.length + 1) }); } catch (e) { r = { diff: '', note: e.message }; }
  if (current !== file) return;
  const key = JSON.stringify(r);
  if (box.dataset.key === key && box.childElementCount) return;
  box.dataset.key = key;
  const gone = r.diff.includes('\n+++ /dev/null');
  const top = el('div', { className: 'diff-top' }, el('span', { textContent: file.path.slice(project.length + 1) }), ...(gone ? [] : [el('button', { textContent: tr('Ouvrir le fichier'), onclick: guard(() => openFile(file.path)) })]));
  if (!r.diff) return box.replaceChildren(top, el('p', { className: 'hint', textContent: trServer(r.note) || tr('Aucun changement dans ce fichier.') }));
  const rows = [];
  let a = 0;
  let b = 0;
  for (const line of r.diff.replace(/\n$/, '').split('\n')) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/.exec(line);
    if (h) { if (rows.length) rows.push(el('div', { className: 'gap', textContent: '⋯' })); a = Number(h[1]); b = Number(h[2]); continue; }
    if (!a && !b) { if (/^Binary/.test(line)) rows.push(el('p', { className: 'hint', textContent: tr('Ce fichier n’est pas du texte.') })); continue; }
    if (line[0] === '\\') continue;
    const kind = { '+': 'add', '-': 'del' }[line[0]] || '';
    rows.push(el('div', { className: kind }, el('i', { textContent: kind === 'del' ? a : b }), el('span', { textContent: line.slice(1) || ' ' })));
    if (kind !== 'add') a++;
    if (kind !== 'del') b++;
  }
  box.replaceChildren(top, el('div', { className: 'lines' }, ...rows));
}

async function closeFile(file) {
  if (file.dirty) {
    const r = await ask({
      title: tr('Enregistrer {0} ?', base(file.path)), text: tr('Tes modifications seront perdues sinon.'),
      actions: [[tr('Enregistrer'), 'save', 'primary'], [tr('Ne pas enregistrer'), 'drop', 'danger']],
    });
    if (!r || (r === 'save' && !(await save(file)))) return false;
  }
  const i = files.indexOf(file);
  files.splice(i, 1);
  if (file === current) { current = null; show(files[i] || files[i - 1] || null); } else { drawTabs(); remember(); }
  return true;
}

async function save(file = current, force = false) {
  if (!file || file.kind) return false;
  if (file === current) stash();
  const doc = file.state.doc;
  try {
    const { mtime } = await call('write', { path: file.path, text: file.state.sliceDoc(), mtime: file.mtime, force });
    Object.assign(file, { mtime, saved: doc, conflict: false });
    file.dirty = !(file === current ? view.state.doc : file.state.doc).eq(doc);
    drawTabs();
    drawNotice();
    if (panel === 'preview') refreshPreview();
    return true;
  } catch (e) {
    if (e.conflict) { file.conflict = true; show(file); } else toast(e.message);
    return false;
  }
}

async function reloadFile(file) {
  if (file.kind) {
    [file.mtime] = await call('stat', { paths: [file.path] });
    if (file === current) drawViewer();
    return;
  }
  const { text, mtime } = await call('read', { path: file.path });
  if (file === current) stash();
  const sel = Math.min(file.state.selection.main.head, text.length);
  let state = makeState(file.path, text);
  state = state.update({ selection: { anchor: Math.min(sel, state.doc.length) } }).state;
  Object.assign(file, { state, saved: state.doc, mtime, dirty: false, conflict: false });
  if (file === current) {
    const top = view.scrollDOM.scrollTop;
    view.setState(state);
    requestAnimationFrame(() => { view.scrollDOM.scrollTop = top; });
    if (panel === 'preview') refreshPreview();
  }
  drawTabs();
  drawNotice();
}

function drawNotice() {
  const n = $('notice');
  n.hidden = !current?.conflict;
  if (n.hidden) return;
  const file = current;
  n.replaceChildren(
    el('span', { textContent: tr('Ce fichier a été modifié ailleurs, peut-être par Claude.') }),
    el('button', { textContent: tr('Charger la nouvelle version'), onclick: guard(() => reloadFile(file)) }),
    el('button', { textContent: tr('Garder la mienne'), onclick: () => save(file, true) }),
  );
}

function drawTabs() {
  $('tabs').replaceChildren(...files.map((f) => {
    const x = el('button', { className: 'x', innerHTML: CROSS, onclick: () => closeFile(f) });
    x.setAttribute('aria-label', tr('Fermer {0}', base(f.path)));
    const name = el('button', { textContent: f.kind === 'diff' ? tr('{0} (changements)', base(f.path)) : base(f.path), title: f.path, onclick: () => show(f) });
    name.setAttribute('role', 'tab');
    name.setAttribute('aria-selected', f === current);
    return el('div', { className: `tab${f === current ? ' on' : ''}${f.dirty ? ' dirty' : ''}` }, name, x);
  }));
  $('tabs').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('save').hidden = !current?.dirty;
}

function remember() {
  if (project !== null) store.set(`tabs:${project}`, { open: files.filter((f) => f.kind !== 'diff').map((f) => f.path), current: current?.path });
}

$('save').onclick = () => save();
addEventListener('beforeunload', (e) => { if (files.some((f) => f.dirty)) e.preventDefault(); });
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (!view.hasFocus) save(); }
  if (e.metaKey && (e.key === 'p' || (e.shiftKey && e.key.toLowerCase() === 'f'))) { e.preventDefault(); setSide('files'); toggleTree(false); $('find').focus(); }
});

/* ---------- Arborescence ---------- */

const open = new Set();
let treeKey = '';

async function drawTree(force = false) {
  const owner = project;
  const rows = [];
  const walk = async (dir, depth) => {
    let items;
    try { items = await call('list', { path: dir }); } catch (e) { if (dir === owner) throw e; open.delete(dir); return; }
    for (const it of items) {
      const path = join(dir, it.name);
      rows.push({ path, depth, dir: it.dir, open: it.dir && open.has(path) });
      if (it.dir && open.has(path)) await walk(path, depth + 1);
    }
  };
  await walk(owner, 0);
  const key = JSON.stringify(rows);
  if (owner !== project || $('find').value || (!force && key === treeKey)) return;
  treeKey = key;
  $('tree').replaceChildren(...(rows.length ? rows.map(treeRow) : [el('p', { className: 'hint', textContent: tr('Dossier vide. Crée un fichier avec le bouton en haut.') })]));
  markTree();
}

function treeRow(r) {
  const name = el('button', { className: 'name', textContent: base(r.path) });
  name.style.paddingLeft = `${10 + r.depth * 14}px`;
  name.onclick = guard(async () => {
    if (!r.dir) return openFile(r.path);
    if (!open.delete(r.path)) open.add(r.path);
    await drawTree();
  });
  const more = el('button', { className: 'more', textContent: '···', onclick: guard(() => fileMenu(r)) });
  more.setAttribute('aria-label', tr('Actions sur {0}', base(r.path)));
  const row = el('div', { className: `row${r.dir ? ' dir' : ''}${r.open ? ' open' : ''}` }, name, more);
  row.dataset.path = r.path;
  return row;
}

function markTree() {
  for (const r of $('tree').children) r.classList.toggle('on', Boolean(current) && r.dataset.path === current.path);
}

async function fileMenu(r) {
  const act = await ask({
    title: base(r.path), text: r.path,
    actions: [[tr('Renommer'), 'rename', 'primary'], ...(r.dir ? [[tr('Nouveau fichier ici'), 'new']] : []), [tr('Supprimer'), 'remove', 'danger']],
  });
  if (act === 'new') { open.add(r.path); return create(false, r.path); }
  const touched = files.filter((f) => f.path === r.path || f.path.startsWith(`${r.path}/`));
  if (act === 'rename') {
    const name = await ask({ title: tr('Renommer'), value: base(r.path), actions: [[tr('Renommer'), 'ok', 'primary']] });
    if (!name || name === base(r.path)) return;
    const to = join(parent(r.path), name);
    await call('rename', { from: r.path, to });
    for (const f of touched) {
      f.path = to + f.path.slice(r.path.length);
      if (f === current) view.dispatch({ effects: lang.reconfigure(language(base(f.path))) });
      else f.state = f.state.update({ effects: lang.reconfigure(language(base(f.path))) }).state;
    }
    drawTabs();
    remember();
  }
  if (act === 'remove') {
    const ok = await ask({ title: tr('Supprimer {0} ?', base(r.path)), text: tr('Il sera déplacé dans la corbeille de l’éditeur.'), actions: [[tr('Supprimer'), 'ok', 'primary']] });
    if (!ok) return;
    await call('remove', { path: r.path });
    for (const f of touched) { f.dirty = false; await closeFile(f); }
  }
  await drawTree(true);
}

async function create(dir, where = project) {
  const name = await ask({
    title: dir ? tr('Nouveau dossier') : tr('Nouveau fichier'), text: tr('Dans {0}', where || tr('la racine')), value: '',
    actions: [[tr('Créer'), 'ok', 'primary']],
  });
  if (!name) return;
  const path = join(where, name);
  await call('create', { path, dir });
  if (dir) open.add(path);
  await drawTree(true);
  if (!dir) await openFile(path);
}
$('new-file').onclick = guard(() => create(false));
$('new-dir').onclick = guard(() => create(true));

let findTimer;
$('find').oninput = () => {
  clearTimeout(findTimer);
  findTimer = setTimeout(guard(async () => {
    const query = $('find').value.trim();
    if (!query) return drawTree(true);
    const owner = project;
    const stale = () => owner !== project || query !== $('find').value.trim();
    const names = await call('find', { path: owner, query });
    if (stale()) return;
    const title = (text) => el('p', { className: 'find-title', textContent: text });
    const named = names.map((p) => {
      const row = el('div', { className: 'row' }, el('button', { className: 'name', textContent: p, onclick: guard(() => openFile(join(owner, p))) }));
      row.dataset.path = join(owner, p);
      return row;
    });
    const wait = el('p', { className: 'hint', textContent: query.length < 2 ? tr('Deux lettres minimum pour chercher dans le code.') : tr('Recherche dans le code…') });
    const top = [title(tr('Fichiers')), ...(named.length ? named : [el('p', { className: 'hint', textContent: tr('Aucun nom de fichier.') })]), title(tr('Dans le code'))];
    $('tree').replaceChildren(...top, wait);
    markTree();
    if (query.length < 2) return;
    const { found, more } = await call('grep', { path: owner, query });
    if (stale()) return;
    const hits = [];
    let last = '';
    for (const h of found) {
      if (h.path !== last) { hits.push(el('p', { className: 'hit-file', textContent: h.path })); last = h.path; }
      hits.push(el('button', { className: 'hit', onclick: guard(() => openAt(join(owner, h.path), h.line, h.col, query.length)) },
        el('small', { textContent: h.line }), el('span', {}, h.text.slice(0, h.at).trimStart(), el('mark', { textContent: h.text.slice(h.at, h.at + query.length) }), h.text.slice(h.at + query.length))));
    }
    if (!hits.length) hits.push(el('p', { className: 'hint', textContent: tr('Aucun résultat dans le code.') }));
    if (more) hits.push(el('p', { className: 'hint', textContent: tr('Il y en a d’autres : précise ta recherche.') }));
    $('tree').replaceChildren(...top, ...hits);
    markTree();
  }), 250);
};

async function openAt(path, line, col, length) {
  await openFile(path);
  if (current?.path !== path || current.kind) return;
  const l = view.state.doc.line(Math.min(line, view.state.doc.lines));
  const anchor = Math.min(l.from + col, l.to);
  // Après la remise en place du défilement faite à l'ouverture.
  requestAnimationFrame(() => requestAnimationFrame(() => view.dispatch({ selection: { anchor, head: Math.min(anchor + length, l.to) }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) })));
}

/* ---------- Changements (Git) ---------- */

let sideView = 'files';
let gitKey = '';
const KINDS = { new: ['N', tr('Nouveau')], edit: ['M', tr('Modifié')], gone: ['S', tr('Supprimé')], moved: ['R', tr('Renommé')] };

function setSide(name) {
  sideView = name;
  $('files-view').hidden = name !== 'files';
  $('git-view').hidden = name !== 'git';
  drawSideButtons();
  if (name === 'git') { gitKey = ''; guard(drawGit)(); }
}
function drawSideButtons() {
  const shown = !$('app').classList.contains('no-tree');
  $('toggle-tree').classList.toggle('on', shown && sideView === 'files');
  $('toggle-git').classList.toggle('on', shown && sideView === 'git');
}
$('toggle-git').onclick = () => {
  const shown = !$('app').classList.contains('no-tree');
  if (shown && sideView === 'git') return toggleTree(true);
  setSide('git');
  toggleTree(false);
};

async function drawGit() {
  if (project === null) return;
  const owner = project;
  const g = await call('git', { project });
  if (owner !== project) return;
  const key = JSON.stringify([owner, g, current?.path, current?.kind]);
  if (key === gitKey) return;
  gitKey = key;
  const box = $('git-view');
  if (!g.repo) {
    return box.replaceChildren(el('div', { className: 'head' }, el('b', { textContent: tr('Changements') })),
      el('p', { className: 'hint', textContent: tr('Ce projet n’est pas encore suivi par Git.') }),
      el('button', { className: 'git-send', textContent: tr('Demander à Claude de le mettre sur GitHub'), onclick: () => tellClaude(tr('Mets ce projet sous Git et crée un dépôt privé sur GitHub. Vérifie d’abord qu’aucun fichier .env ou mot de passe ne sera envoyé.')) }));
  }
  const waiting = [g.ahead && tr(g.ahead > 1 ? '{0} commits à envoyer' : '{0} commit à envoyer', g.ahead), g.behind && tr('{0} à récupérer', g.behind)].filter(Boolean).join(', ');
  box.replaceChildren(
    el('div', { className: 'head' }, el('b', { textContent: g.total ? tr('Changements ({0})', g.total) : tr('Changements') })),
    el('p', { className: 'hint', textContent: `${tr('Branche {0}', g.branch)}${waiting ? ` · ${waiting}` : ''}` }),
    ...(g.total || g.ahead ? [el('button', { className: 'git-send primary', textContent: tr('Envoyer avec Claude'), onclick: () => tellClaude(g.total ? tr('Fais un commit de ces changements avec un message clair, puis pousse-le en ligne.') : tr('Pousse les commits en attente en ligne.')) })] : []),
    el('div', { className: 'git-list' }, ...(g.files.length ? g.files.map((f) => {
      const path = join(owner, f.path);
      const dir = parent(f.path);
      const [letter, title] = KINDS[f.kind];
      const row = el('button', { className: `git-row ${f.kind}${current?.kind === 'diff' && current.path === path ? ' on' : ''}`, title: `${title}: ${f.path}`, onclick: guard(() => (IMAGE.test(path) && f.kind !== 'gone' ? openSpecial(path, 'image') : openSpecial(path, 'diff'))) },
        el('i', { textContent: letter }), el('span', {}, base(f.path), ...(dir ? [el('small', { textContent: dir })] : [])),
        ...(f.counts ? [el('em', { textContent: `+${f.counts[0]} −${f.counts[1]}` })] : []));
      return row;
    }) : [el('p', { className: 'hint', textContent: tr('Aucun changement depuis le dernier commit.') })])),
    ...(g.total > g.files.length ? [el('p', { className: 'hint', textContent: tr('Seuls les {0} premiers sont affichés.', g.files.length) })] : []),
  );
}

// Prépare le message : tu le relis, puis tu l'envoies.
function tellClaude(text) {
  if (overlayTree()) toggleTree(true);
  openClaude();
  setView('chat');
  $('say').value = text;
  growSay();
  $('say').focus();
}

const overlayTree = () => matchMedia('(orientation:portrait), (max-width:900px)').matches;
function toggleTree(hide = !$('app').classList.contains('no-tree')) {
  $('app').classList.toggle('no-tree', hide);
  store.set('noTree', hide);
  drawSideButtons();
  fitTerms();
}
matchMedia('(orientation:portrait)').addEventListener('change', (e) => { if (e.matches) toggleTree(true); });
$('toggle-tree').onclick = () => {
  const shown = !$('app').classList.contains('no-tree');
  if (shown && sideView === 'files') return toggleTree(true);
  setSide('files');
  toggleTree(false);
};

/* ---------- Projets ---------- */

async function pickProject() {
  const items = (await call('list', { path: '' })).filter((i) => i.dir && !i.name.startsWith('.'));
  const d = $('dialog');
  const done = ask({ title: tr('Ouvrir un projet'), text: items.length ? '' : 'Aucun dossier trouvé.', actions: [['Nouveau projet', '\u0000new', 'primary'], ...items.map((i) => [i.name, i.name])] });
  d.querySelector('.actions').classList.add('list');
  let name = await done;
  d.querySelector('.actions').classList.remove('list');
  if (name === '\u0000new') {
    name = await ask({ title: tr('Nouveau projet'), value: '', actions: [['Créer', 'ok', 'primary']] });
    if (name) await call('create', { path: name, dir: true });
  }
  if (name) await openProject(name);
}

async function openProject(name) {
  if (name === project) return;
  for (const f of files.filter((x) => x.dirty)) if (!(await closeFile(f))) return;
  await call('list', { path: name });
  remember();
  files = [];
  current = null;
  open.clear();
  project = null;
  show(null);
  for (const k of ['claude', 'shell']) dropTerm(k);
  $('preview').removeAttribute('src');
  previewUrl = null;
  project = name;
  store.set('project', name);
  $('project').textContent = name;
  await pickChat();
  $('find').value = '';
  gitKey = '';
  site = null;
  $('site').removeAttribute('src');
  if (sideView === 'git') guard(drawGit)();
  await drawTree(true);
  const tabs = store.get(`tabs:${name}`, { open: [] });
  for (const p of tabs.open) await openFile(p).catch(() => {});
  const last = files.find((f) => f.path === tabs.current);
  if (last) show(last);
  setPanel(panel);
  setTerm(termOpen);
}
$('project').onclick = guard(pickProject);

/* ---------- Terminal ---------- */

const terms = {};

function dropTerm(kind) {
  const s = terms[kind];
  if (!s) return;
  delete terms[kind];
  clearTimeout(s.retry);
  s.ws?.close();
  s.term.dispose();
  if (kind === 'claude') chat.clear();
  $(kind).replaceChildren();
}

function ensureTerm(kind, login = false) {
  if (terms[kind]) return terms[kind];
  const term = new Terminal({
    fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace', fontSize: kind === 'claude' ? sizes.get('term') : 13, lineHeight: kind === 'claude' ? 1.2 : 1, cursorBlink: kind !== 'claude', scrollback: 5000, macOptionIsMeta: false,
    theme: { background: kind === 'claude' ? '#0e101c' : '#080a14', foreground: '#d6d8e2', cursor: '#ed8211', selectionBackground: '#ed821144' },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open($(kind));
  const s = { term, fit, kind, project, login, ...(kind === 'claude' && { slot, resume: resumeId }) };
  if (kind === 'claude') resumeId = null;
  terms[kind] = s;
  for (const [k, v] of Object.entries({ autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' })) term.textarea.setAttribute(k, v);
  if (kind === 'claude') {
    term.parser.registerOscHandler(777, (d) => { if (d === 'naticod-fin') { s.exited = true; claudeState(); } return true; });
    claudeState();
    term.onWriteParsed(() => { readMode(); if (s.login) drawAccountBar(); });
  }
  term.onData((d) => sendTerm(s, d));
  term.onResize(({ cols, rows }) => { if (!s.following && s.ws?.readyState === 1) s.ws.send(JSON.stringify({ cols, rows })); });
  touchScroll(s);
  fit.fit();
  connect(s);
  return s;
}

function connect(s) {
  if (terms[s.kind] !== s) return;
  clearTimeout(s.retry);
  const q = new URLSearchParams({ kind: s.kind, project: s.project, cols: s.term.cols, rows: s.term.rows, ...(s.login && { login: 1 }), ...(s.slot && { chat: s.slot }), ...(s.resume && { resume: s.resume }) });
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/term?${q}`);
  s.ws = ws;
  s.ended = false;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      // Les réponses automatiques d'xterm à l'historique rejoué ne doivent pas partir comme des frappes.
      s.id = m.id;
      s.login = Boolean(m.login);
      s.replaying = true;
      s.exited = false;
      if (s.kind === 'claude') claudeState();
      s.term.reset();
      s.term.write(m.data, () => { s.replaying = false; });
      ws.send(JSON.stringify({ cols: s.term.cols, rows: s.term.rows }));
    } else if (m.data) s.term.write(m.data);
    if (m.feed) chat.receive(m.feed);
    if (m.size) {
      // Un autre écran a pris la main : on suit sa taille jusqu'à ce qu'on revienne ici.
      s.following = true;
      s.term.resize(m.size.cols, m.size.rows);
      s.following = false;
    }
    if (m.exit) { s.ended = true; s.term.write(`\r\n${tr('[Terminé. Touche « Redémarrer » pour relancer.]')}\r\n`); if (s.kind === 'claude') { s.exited = true; claudeState(); } }
  };
  ws.onclose = () => { if (terms[s.kind] === s && s.ws === ws && !s.ended) s.retry = setTimeout(() => connect(s), 2000); };
}

function sendTerm(s, data) {
  if (s.replaying) return;
  if (s.ws?.readyState === 1) s.ws.send(JSON.stringify({ input: data }));
  else toast(tr('Reconnexion en cours…'));
}

// En plein écran (mode « alternate »), xterm ne traduit pas le glissement du doigt en molette.
function touchScroll(s) {
  let y = null;
  const box = $(s.kind);
  box.ontouchstart = (e) => { y = e.touches[0].clientY; };
  box.ontouchmove = (e) => {
    if (y === null || s.term.buffer.active.type !== 'alternate') return;
    const now = e.touches[0].clientY;
    if (Math.abs(now - y) < 14) return;
    s.term.element.querySelector('.xterm-screen').dispatchEvent(new WheelEvent('wheel', {
      deltaY: (y - now) * 2, bubbles: true, cancelable: true, clientX: e.touches[0].clientX, clientY: now,
    }));
    y = now;
  };
}

let fitFrame;
function fitTerms() {
  cancelAnimationFrame(fitFrame);
  fitFrame = requestAnimationFrame(() => {
    if (termOpen && terms.shell && $('shell').offsetHeight) terms.shell.fit.fit();
    if (panel === 'claude' && terms.claude) terms.claude.fit.fit();
  });
}
const termSize = new ResizeObserver(fitTerms);
termSize.observe($('claude'));
termSize.observe($('shell'));
addEventListener('focus', fitTerms);
document.addEventListener('pointerdown', fitTerms);

/* ---------- Panneaux ---------- */

let panel = null; // à droite : 'claude', 'preview' ou rien
let termOpen = false; // en bas
let previewUrl = null;

function setPanel(name) {
  panel = name;
  store.set('panel', name);
  $('right').hidden = $('sash-v').hidden = !name;
  $('claude-pane').hidden = name !== 'claude';
  $('preview-pane').hidden = name !== 'preview';
  $('toggle-chat').classList.toggle('on', name === 'claude');
  $('toggle-preview').classList.toggle('on', name === 'preview');
  if (name !== 'claude') { $('app').classList.remove('wide'); $('wide').textContent = tr('Agrandir'); if (inTerm === 'claude') { inTerm = null; drawKeys(); } }
  if (project !== null && name === 'claude') ensureTerm('claude');
  if (project !== null && name === 'preview') guard(openPreview)();
  fitTerms();
}
function setTerm(on, focus = false) {
  termOpen = on;
  store.set('term', on);
  $('bottom').hidden = $('sash-h').hidden = !on;
  $('toggle-term').classList.toggle('on', on);
  if (on && focus) $('app').classList.add('on-shell');
  if (on && project !== null) { ensureTerm('shell'); fitTerms(); if (focus) terms.shell.term.focus(); }
  if (!on) $('app').classList.remove('on-shell');
  if (!on) { terms.shell?.term.blur(); drawKeys(); }
}
$('toggle-chat').onclick = () => { if (panel === 'claude') setPanel(null); else openClaude(); };
$('toggle-preview').onclick = () => setPanel(panel === 'preview' ? null : 'preview');
$('toggle-term').onclick = () => {
  const covered = termOpen && $('app').classList.contains('short') && !$('app').classList.contains('on-shell');
  setTerm(covered || !termOpen, true);
};
$('close-term').onclick = () => setTerm(false);
$('close-claude').onclick = $('close-preview').onclick = () => setPanel(null);

async function restartTerm(kind) {
  const ok = await ask({ title: kind === 'claude' ? tr('Redémarrer Claude ?') : tr('Redémarrer le terminal ?'), text: tr('Ce qui est en cours sera arrêté.'), actions: [[tr('Redémarrer'), 'ok', 'primary']] });
  if (!ok) return;
  const id = terms[kind]?.id;
  dropTerm(kind);
  if (id) await call('killTerm', { id });
  if (kind === 'claude') openClaude(); else setTerm(true, true);
}
$('restart').onclick = guard(() => restartTerm('shell'));
$('restart-claude').onclick = guard(() => restartTerm('claude'));

function openClaude() {
  setPanel('claude');
  $('say').focus();
}
$('wide').onclick = () => {
  const wide = $('app').classList.toggle('wide');
  $('wide').textContent = wide ? tr('Réduire') : tr('Agrandir');
  fitTerms();
};

// Insère « @fichier#L3-8 » dans la conversation, comme l'extension VS Code.
const mentionFile = () => {
  if (!current) return toast(tr('Ouvre d’abord un fichier.'));
  const s = view.state.selection.main;
  const [a, b] = [s.from, s.to].map((p) => view.state.doc.lineAt(p).number);
  const lines = s.empty ? '' : a === b ? `#L${a}` : `#L${a}-${b}`;
  const box = $('say');
  box.setRangeText(`@${current.path.slice(project.length + 1)}${lines} `, box.selectionStart, box.selectionEnd, 'end');
  growSay();
  box.focus();
};

let talkView = 'chat'; // 'chat' ou 'term'

// Zone de message : elle écrit dans Claude Code à la place du clavier.
function growSay() {
  const box = $('say');
  box.style.height = 'auto';
  box.style.height = `${Math.min(box.scrollHeight, 170)}px`;
  sendButton();
}
function sayKeys(seq) { if (terms.claude && !terms.claude.exited) sendTerm(terms.claude, seq); }
function arrow(s, letter) { return (s.term.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b[') + letter; }
function say(text) {
  const s = terms.claude;
  if (!s || s.exited) return false;
  if (s.replaying || s.ws?.readyState !== 1) { toast(tr('Reconnexion en cours…')); return false; }
  // Collé d'un bloc : les retours à la ligne n'envoient pas le message en morceaux.
  const clean = text.replace(/\x1b/g, '');
  // La demande de code de connexion ne connaît pas le collage d'un bloc.
  sendTerm(s, signingIn() || clean.startsWith('/') && !clean.includes('\n') ? clean : `\x1b[200~${clean}\x1b[201~`);
  setTimeout(() => { if (!s.exited) sendTerm(s, '\r'); }, 180);
  s.term.scrollToBottom();
  return true;
}
$('say').oninput = growSay;
$('say').onkeydown = (e) => {
  if (e.isComposing) return;
  const empty = !$('say').value;
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('say-form').requestSubmit(); }
  else if (e.key === 'Escape') { e.preventDefault(); sayKeys('\x1b'); }
  else if (e.key === 'Tab' && e.shiftKey) { e.preventDefault(); sayKeys('\x1b[Z'); }
  // Champ vide : les flèches et les chiffres répondent aux questions de Claude.
  else if (talkView === 'term' && empty && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && terms.claude) { e.preventDefault(); sayKeys(arrow(terms.claude, e.key === 'ArrowUp' ? 'A' : 'B')); }
};
$('say-form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('say').value.trim();
  if (joined.length) return sendJoined(text);
  if (talkView === 'chat') return sayInChat(text);
  if (!text) return sayKeys('\r');
  if (say(text)) { $('say').value = ''; growSay(); }
};

/* ---------- Photos et fichiers joints ---------- */

const joined = []; // { name, image, preview, path, upload }
let sendingJoined = false;

// Claude lit png, jpeg, gif et webp. Le reste (photos HEIC) est converti, et les très grandes images réduites.
async function readImage(file) {
  const plain = /^image\/(png|jpeg|gif|webp)$/.test(file.type);
  const pic = await createImageBitmap(file).catch(() => { throw new Error(tr('Cette image est illisible.')); });
  const ratio = Math.min(1, 2000 / Math.max(pic.width, pic.height));
  const draw = (k, type) => {
    const c = el('canvas', { width: Math.max(1, Math.round(pic.width * k)), height: Math.max(1, Math.round(pic.height * k)) });
    c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height);
    return type === 'url' ? c.toDataURL('image/png') : new Promise((ok) => c.toBlob(ok, type, 0.88));
  };
  const preview = draw(Math.min(1, 480 / Math.max(pic.width, pic.height)), 'url');
  if (plain && ratio === 1 && file.size < 4e6) return { blob: file, preview, ext: { 'image/jpeg': 'jpg' }[file.type] || file.type.slice(6) };
  const type = file.type === 'image/png' && file.size < 4e6 ? 'image/png' : 'image/jpeg';
  return { blob: await draw(ratio, type), preview, ext: type === 'image/png' ? 'png' : 'jpg' };
}

function join1(file) {
  const item = { name: file.name || 'image', image: file.type.startsWith('image/') && file.type !== 'image/svg+xml' };
  joined.push(item);
  item.upload = (async () => {
    let body = file;
    let { name } = item;
    if (item.image) {
      const r = await readImage(file);
      item.preview = r.preview;
      body = r.blob;
      name = `${name.replace(/\.\w+$/, '')}.${r.ext}`;
      drawJoined();
    }
    let res;
    try { res = await fetch(`/api/upload?${new URLSearchParams({ name })}`, { method: 'POST', body }); } catch { throw new Error(tr('Envoi du fichier impossible.')); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(trServer(data.error) || tr('Envoi du fichier impossible.'));
    item.path = data.path;
    drawJoined();
  })();
  item.upload.catch((e) => { toast(e.message); unjoin(item); });
}
function attach(files) {
  for (const f of files) { if (joined.length >= 10) { toast(tr('10 fichiers maximum par message.')); break; } join1(f); }
  drawJoined();
  $('say').focus();
}
function unjoin(item) { const i = joined.indexOf(item); if (i >= 0) joined.splice(i, 1); drawJoined(); }
function drawJoined() {
  $('attached').hidden = !joined.length;
  $('attached').replaceChildren(...joined.map((item) => {
    const x = el('button', { type: 'button', title: tr('Retirer'), innerHTML: CROSS, onclick: () => unjoin(item) });
    x.setAttribute('aria-label', tr('Retirer {0}', item.name));
    return el('div', { className: item.path ? '' : 'wait' }, item.preview ? el('img', { src: item.preview, alt: item.name }) : el('span', { textContent: item.name }), x);
  }));
  sendButton();
}

async function sendJoined(text) {
  if (sendingJoined) return;
  if (chat.asking) return toast(tr('Réponds d’abord à la question de Claude.'));
  if (!chat.ready) { toast(tr('Claude n’est pas encore prêt : regarde dans le terminal.')); return setView('term'); }
  sendingJoined = true;
  try {
    const list = [...joined];
    await Promise.all(list.map((i) => i.upload));
    const s = terms.claude;
    if (s?.ws?.readyState !== 1 || s.replaying || s.exited) return toast(tr('Reconnexion en cours…'));
    // Un chemin d'image collé seul devient une vraie image dans Claude Code.
    for (const i of list.filter((x) => x.image)) {
      sendTerm(s, `\x1b[200~${i.path}\x1b[201~`);
      await pause(500);
      for (let k = 0; k < 20 && /Pasting…/.test(screenText(12)); k++) await pause(150);
    }
    const files = list.filter((x) => !x.image).map((x) => `@"${x.path}"`);
    // Une espace suffit à valider un message fait seulement d'images.
    sayInChat([...files, text].filter(Boolean).join(' ') || ' ', list.filter((x) => x.image).map((x) => x.preview));
    joined.length = 0;
    drawJoined();
  } catch { /* l'échec de l'envoi est déjà signalé */ } finally { sendingJoined = false; }
}

$('plus').onclick = () => openMenu('plus', [
  choice(tr('Photo ou capture d’écran'), tr('Depuis la photothèque, l’appareil photo ou tes fichiers.'), false, () => pickFiles('image/*')),
  choice(tr('Fichier'), tr('PDF, texte, données…'), false, () => pickFiles('')),
  choice(tr('Mentionner le fichier ouvert'), current ? current.path.slice(project.length + 1) : 'Aucun fichier ouvert', false, mentionFile),
]);
function pickFiles(accept) { $('pick').accept = accept; $('pick').value = ''; $('pick').click(); }
$('pick').onchange = () => attach([...$('pick').files]);
$('say').addEventListener('paste', (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); attach(f); } });
for (const t of ['dragover', 'drop']) {
  $('claude-pane').addEventListener(t, (e) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    if (t === 'drop') attach([...e.dataTransfer.files]);
  });
}

/* ---------- Chat ou terminal ---------- */

// Les deux montrent le même Claude. Le terminal reste dessous, à la bonne taille, toujours vivant.
function setView(name) {
  talkView = name;
  $('claude-pane').classList.toggle('chatting', name === 'chat');
  $('switch-view').textContent = name === 'chat' ? 'Terminal' : 'Chat';
  drawKeys();
  claudeState();
}
$('switch-view').onclick = () => { setView(talkView === 'chat' ? 'term' : 'chat'); store.set('claudeView', talkView); };

let sentTimer;
function sayInChat(text, images) {
  if (!text) { if (chat.busy) sayKeys('\x1b'); return; }
  if (chat.asking) return toast(tr('Réponds d’abord à la question de Claude.'));
  if (!chat.ready) { toast(tr('Claude n’est pas encore prêt : regarde dans le terminal.')); return setView('term'); }
  const command = /^\/[\w:-]+(\s|$)/.test(text);
  const wasBusy = chat.busy;
  if (!say(text)) return;
  $('say').value = '';
  growSay();
  if (!command) chat.sent(text.trim(), images);
  if (wasBusy || /^\/(clear|compact|resume \S+)/.test(text)) return;
  // Rien ne bouge ? Claude affiche sans doute un écran que le chat ne sait pas montrer.
  clearTimeout(sentTimer);
  sentTimer = setTimeout(() => {
    if (chat.busy || (!command && !chat.waiting)) return;
    chat.dropWaiting();
    setView('term');
    toast(tr('La suite se passe dans le terminal.'));
  }, command ? 1500 : 5000);
}

// Le mode n'est annoncé que sur l'écran de Claude Code : on le lit en bas du terminal.
function readMode() {
  const s = terms.claude;
  if (!s) return;
  const b = s.term.buffer.active;
  let text = '';
  const level = /[○◐●◈]\s*(low|medium|high|xhigh|max)\s*·/.exec(screenText(14))?.[1];
  if (level) chat.setEffort(level);
  for (let i = Math.max(0, b.length - 6); i < b.length; i++) text += `${b.getLine(i)?.translateToString(true) || ''}\n`;
  const found = [[/plan mode on/i, tr('Planifier')], [/accept edits on/i, tr('Modifier seul')], [/auto mode on/i, 'Auto'], [/bypass permissions on/i, tr('Sans demander')]].find(([re]) => re.test(text));
  $('say-mode').textContent = found ? found[1] : tr('Demander avant');
}
$('say-stop').onclick = () => sayKeys('\x1b');
$('say-mode').onclick = () => {
  const now = $('say-mode').textContent;
  openMenu('mode', MODES.map(([name, hint]) => choice(name, hint, name === now, () => setMode(name))));
};

/* ---------- Menus du chat ---------- */

const MODES = [[tr('Demander avant'), tr('Claude demande avant chaque modification.')], [tr('Modifier seul'), tr('Il modifie les fichiers sans demander.')],
  [tr('Planifier'), tr('Il propose un plan, sans rien toucher.')], ['Auto', tr('Il avance seul et vérifie ce qui est risqué.')]];
const MODELS = [['claude-opus-5-6', 'Opus 5.6', tr('Travail complexe et quotidien')], ['claude-sonnet-5-6', 'Sonnet 5.6', tr('Efficace pour les tâches simples')],
  ['claude-fable-5-2', 'Fable 5.2', tr('Pour les défis les plus durs')], ['claude-haiku-5-5', 'Haiku 5.5', tr('Le plus rapide')],
  ['claude-opus-5-5', 'Opus 5.5', tr('Version précédente')], ['claude-sonnet-5-5', 'Sonnet 5.5', tr('Version précédente')]];

function screenText(rows) {
  const b = terms.claude?.term.buffer.active;
  if (!b) return '';
  const lines = [];
  for (let i = Math.max(0, b.length - rows); i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) || '');
  return lines.join('\n');
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const choice = (name, hint, on, run) => el('button', { type: 'button', className: on ? 'on' : '', onclick: () => { closeMenu(); if (!on) run(); } }, el('b', { textContent: name }), el('small', { textContent: hint }));

let menuKind = null;
function closeMenu() { $('menu').hidden = true; menuKind = null; }
function openMenu(kind, nodes) {
  if (menuKind === kind) return closeMenu();
  menuKind = kind;
  $('menu').replaceChildren(...nodes);
  $('menu').hidden = false;
}
document.addEventListener('pointerdown', (e) => { if (menuKind && !e.target.closest('#menu, #say-tools')) closeMenu(); });

// Claude Code ne sait que passer au mode suivant : on avance jusqu'au bon.
async function setMode(name) {
  for (let i = 0; i < 6; i++) {
    if ($('say-mode').textContent === name) return;
    sayKeys('\x1b[Z');
    await pause(350);
  }
  if ($('say-mode').textContent !== name) toast(tr('Le mode « {0} » n’est pas disponible ici.', name));
}

// Lance une commande de réglage et attend sa réponse, sans quitter le chat.
async function setup(command) {
  if (chat.busy || chat.asking) return toast(tr('Attends que Claude ait fini, ou arrête-le.'));
  if (!chat.ready) return setView('term');
  const before = chat.notes;
  if (!say(command)) return;
  let asked = false;
  for (let i = 0; i < 16; i++) {
    await pause(250);
    if (chat.notes > before) return;
    if (!asked && /Switch model\?[\s\S]*enter to confirm/i.test(screenText(16))) {
      asked = true;
      const ok = await ask({ title: tr('Changer de modèle ?'), text: tr('Le nouveau modèle devra relire toute la conversation : la prochaine réponse sera plus lente et consommera plus.'), actions: [[tr('Changer'), 'ok', 'primary']] });
      sayKeys(ok ? '\r' : '\x1b');
      if (!ok) return;
      i = 0;
    }
  }
  setView('term');
  toast(tr('La suite se passe dans le terminal.'));
}
$('say-up').onclick = () => { if (terms.claude) sayKeys(arrow(terms.claude, 'A')); };
$('say-down').onclick = () => { if (terms.claude) sayKeys(arrow(terms.claude, 'B')); };
$('say-new').onclick = guard(newChat);
$('say-history').onclick = () => { if (talkView === 'chat' && chat.ready) chat.history(); else say('/resume'); };
$('say-model').onclick = () => {
  openMenu('model', [
    ...MODELS.map(([id, name, hint]) => choice(name, hint, chat.model === name, () => setup(`/model ${id}`))),
    el('p', { textContent: tr('Effort de réflexion') }),
    el('div', { className: 'efforts' }, ...Object.entries(EFFORTS).filter(([id]) => id !== 'auto').map(([id, name]) => el('button', { type: 'button', className: id === chat.effort ? 'on' : '', textContent: name, onclick: () => { closeMenu(); if (id !== chat.effort) setup(`/effort ${id}`); } }))),
    el('p', { textContent: tr('Ce choix devient aussi celui de tes prochaines conversations Claude Code.') }),
  ]);
};
$('say-tools').addEventListener('mousedown', (e) => e.preventDefault());

/* ---------- Conversations ouvertes ---------- */

// Chaque onglet est un Claude Code à part, qui continue même quand on en regarde un autre.
const MAX_CHATS = 6;
let chats = []; // { id, slot, title, session, busy, asking }
let slot = 'a'; // onglet affiché
let resumeId = null; // conversation passée à rouvrir au prochain démarrage
const drafts = new Map(); // message commencé, par onglet
const finished = new Set(); // onglets où Claude a fini sans qu'on l'ait vu

async function readChats() {
  const owner = project;
  const list = await call('chats', { project });
  if (owner !== project) return;
  for (const c of list) {
    if (chats.find((x) => x.slot === c.slot)?.busy && !c.busy && c.slot !== slot) finished.add(c.slot);
    if (c.busy) finished.delete(c.slot);
  }
  chats = list;
  drawChats();
}

// À l'ouverture d'un projet : l'onglet regardé la dernière fois, sinon un onglet déjà ouvert ailleurs.
async function pickChat() {
  chats = [];
  drafts.clear();
  finished.clear();
  await readChats();
  const last = store.get(`chat:${project}`, 'a');
  slot = chats.some((c) => c.slot === last) ? last : chats[0]?.slot || 'a';
  drawChats();
}

function drawChats() {
  const list = chats.some((c) => c.slot === slot) ? chats : [...chats, { slot }];
  const box = $('chats');
  box.hidden = list.length < 2;
  const key = JSON.stringify([slot, list, [...finished]]);
  if (box.dataset.key === key) return; // sans changement, on ne casse pas un défilement en cours
  box.dataset.key = key;
  box.replaceChildren(...list.map((c) => {
    const title = c.title || tr('Nouvelle conversation');
    const on = c.slot === slot;
    const tab = el('button', { className: 'chat-name', title, onclick: () => showChat(c.slot) }, el('i'), el('span', { textContent: title }));
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(on));
    const close = el('button', { className: 'x', innerHTML: CROSS, onclick: guard(() => closeChat(c)) });
    close.setAttribute('aria-label', tr('Fermer {0}', title));
    return el('div', { className: ['chat-tab', on && 'on', c.asking ? 'asking' : c.busy ? 'busy' : finished.has(c.slot) && 'finished'].filter(Boolean).join(' ') }, tab, close);
  }));
  box.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function showChat(next, resume = null) {
  if (next === slot && terms.claude) return;
  drafts.set(slot, $('say').value);
  slot = next;
  resumeId = resume;
  finished.delete(next);
  store.set(`chat:${project}`, slot);
  dropTerm('claude');
  $('say').value = drafts.get(next) || '';
  growSay();
  ensureTerm('claude');
  drawChats();
}

function addChat(resume) {
  if (chats.length >= MAX_CHATS) return toast(tr('Ferme d’abord une conversation : {0} sont déjà ouvertes.', chats.length));
  showChat(Math.random().toString(36).slice(2, 10) || 'b', resume);
}

async function newChat() {
  if (project === null) return;
  await readChats();
  if (terms.claude && !terms.claude.exited && chat.empty) toast(tr('Cette conversation est déjà nouvelle.')); else addChat();
  $('say').focus();
}

async function resumeChat(id) {
  await readChats();
  const open = chats.find((c) => c.session === id);
  if (open) return showChat(open.slot);
  if (chat.empty && chat.ready) say(`/resume ${id}`); else addChat(id);
}

async function closeChat(c) {
  if (c.busy || c.asking) {
    const ok = await ask({ title: tr('Fermer cette conversation ?'), text: tr('Claude y travaille encore : il s’arrêtera. Tu la retrouveras dans les conversations passées.'), actions: [[tr('Fermer'), 'ok', 'primary']] });
    if (!ok) return;
  }
  const at = chats.findIndex((x) => x.slot === c.slot);
  chats = chats.filter((x) => x.slot !== c.slot);
  drafts.delete(c.slot);
  if (c.slot === slot) showChat((chats[at] || chats[at - 1] || { slot: 'a' }).slot);
  drafts.delete(c.slot);
  if (c.id) await call('killTerm', { id: c.id });
  await readChats();
}

/* ---------- Compte ---------- */

let account = null; // compte Claude Code de la machine
const signingIn = () => Boolean(terms.claude?.login && !chat.ready && !terms.claude.exited);

async function readAccount() {
  account = await call('account');
  drawAccountBar();
  return account;
}

// Au-dessus de Claude : ce qu'il reste à faire pour se connecter.
function drawAccountBar() {
  const bar = $('account-bar');
  const [text, link, button] = bar.children;
  const url = signingIn() && signInUrl();
  const missing = account && !account.unknown && !account.loggedIn;
  bar.hidden = !signingIn() && !missing;
  text.textContent = signingIn() ? tr('Connecte-toi sur la page de Claude, puis colle ici le code qu’elle affiche.')
    : account?.installed === false ? tr('Claude Code n’est pas installé sur cette machine. Relance l’installation de Naticod.') : tr('Aucun compte Claude n’est connecté sur cette machine.');
  link.hidden = !url;
  if (url) link.href = url;
  button.hidden = signingIn() || account?.installed === false;
  $('say').placeholder = signingIn() ? tr('Colle le code ici…') : tr('Demande à Claude…');
}

function signInUrl() {
  const b = terms.claude.term.buffer.active;
  let all = '';
  for (let i = 0; i < b.length; i++) { const l = b.getLine(i); all += `${l.isWrapped ? '' : '\n'}${l.translateToString(true)}`; }
  return /https:\/\/(?:claude\.ai|claude\.com|(?:[\w-]+\.)?anthropic\.com|platform\.claude\.com)\/\S+/.exec(all)?.[0];
}

async function signIn() {
  if (project === null) return toast(tr('Choisis d’abord un projet.'));
  if (account?.loggedIn) {
    const ok = await ask({ title: tr('Changer de compte Claude ?'), text: tr('Le nouveau compte servira à Claude Code sur toute cette machine, y compris dans VS Code. Les réponses en cours dans Naticod s’arrêtent.'), actions: [[tr('Changer'), 'ok', 'primary']] });
    if (!ok) return;
  }
  await call('claudeLogin');
  dropTerm('claude');
  account = null;
  forced = true; // retour au chat dès que Claude est prêt
  ensurePanelLogin();
  setView('term');
  $('say').focus();
}

function ensurePanelLogin() {
  $('right').hidden = $('claude-pane').hidden = false; // xterm mesure son panneau
  ensureTerm('claude', true);
  setPanel('claude');
}

async function signOut() {
  const ok = await ask({ title: tr('Déconnecter Claude ?'), text: tr('Claude Code sera déconnecté sur toute cette machine, y compris dans VS Code. Tes projets et tes conversations restent.'), actions: [[tr('Déconnecter'), 'ok', 'primary']] });
  if (!ok) return null;
  account = await call('claudeLogout');
  dropTerm('claude');
  drawAccountBar();
  if (panel === 'claude') setPanel('claude');
  return account;
}
$('account-bar').querySelector('button').onclick = guard(signIn);

function claudeState() {
  if (chat.ready && terms.claude?.login) { terms.claude.login = false; account = null; }
  if (chat.ready && !account) { account = { unknown: true }; readAccount().catch(() => {}); }
  drawAccountBar();
  const off = Boolean(terms.claude?.exited);
  $('say-form').hidden = off;
  $('claude-off').hidden = !off;
  sendButton();
  // Au démarrage, Claude peut demander une confirmation que seul le terminal affiche.
  clearTimeout(startTimer);
  if (chat.ready) { if (forced) { forced = false; setView('chat'); } }
  else if (talkView === 'chat' && terms.claude && !off && !signingIn()) startTimer = setTimeout(() => { if (!chat.ready && talkView === 'chat') { forced = true; setView('term'); } }, 6000);
}
let startTimer;
let forced = false;
function sendButton() {
  const stop = talkView === 'chat' && chat.busy && !$('say').value.trim() && !joined.length;
  $('say-send').classList.toggle('stop', stop);
  $('say-send').setAttribute('aria-label', stop ? tr('Arrêter Claude') : tr('Envoyer'));
}
$('relaunch').onclick = guard(async () => {
  const id = terms.claude?.id;
  dropTerm('claude');
  if (id) await call('killTerm', { id });
  openClaude();
});

const sizes = {
  get: (kind) => store.get(SIZES[kind].key, SIZES[kind].normal),
  step(kind, by) {
    store.set(SIZES[kind].key, Math.min(22, Math.max(10, sizes.get(kind) + by)));
    sizes.apply();
  },
  apply() {
    document.body.style.setProperty('--code-size', `${sizes.get('code')}px`);
    document.body.style.setProperty('--chat-size', `${sizes.get('chat')}px`);
    view.requestMeasure();
    const term = terms.claude?.term;
    if (term && term.options.fontSize !== sizes.get('term')) { term.options.fontSize = sizes.get('term'); fitTerms(); }
  },
};
sizes.apply();
$('smaller').onclick = () => sizes.step('term', -1);
$('bigger').onclick = () => sizes.step('term', 1);

const chat = createChat({
  toast,
  open: guard(openFile),
  highlight(code, name) {
    const support = language(`x.${name}`);
    const out = document.createDocumentFragment();
    if (!support.language) { out.append(code); return out; }
    highlightCode(code, support.language.parser.parse(code), colors,
      (text, cls) => out.append(cls ? el('span', { className: cls, textContent: text }) : text), () => out.append('\n'));
    return out;
  },
  send(feed) {
    const ws = terms.claude?.ws;
    if (ws?.readyState === 1) ws.send(JSON.stringify({ feed })); else toast(tr('Reconnexion en cours…'));
  },
  resume: guard(resumeChat),
  onState: () => claudeState(),
});

/* ---------- Aperçu ---------- */

let site = null; // site de développement du projet (Next.js, Vite…)
let siteTimer;
let siteShown = '';
const htmlOpen = () => Boolean(current && !current.kind && /\.html?$/i.test(current.path));

async function openPreview() {
  const owner = project;
  const s = await call('site', { project });
  if (owner !== project) return;
  // Un vrai site a sa commande de lancement ; sinon on montre la page HTML telle quelle.
  if (s.possible || s.state !== 'off') return drawSite(s);
  drawSite(null);
  if (htmlOpen() || !previewUrl) {
    const { token } = await call('preview', { project });
    const page = htmlOpen() ? current.path.slice(project.length + 1) : 'index.html';
    previewUrl = `/preview/${token}/${page.split('/').map(encodeURIComponent).join('/')}`;
  }
  refreshPreview();
}

function drawSite(s) {
  clearTimeout(siteTimer);
  const before = site?.state;
  site = s;
  const ready = s?.state === 'ready';
  $('preview').hidden = Boolean(s);
  $('site').hidden = !ready;
  $('site-box').hidden = !s || ready;
  $('stop-site').hidden = !s || s.state === 'off';
  $('open-site').hidden = !ready;
  if (!s) return;
  if (ready) {
    const url = `${location.protocol}//${location.hostname}:${s.sitePort}/`;
    const key = `${project}:${s.port}`;
    if (before !== 'ready' || siteShown !== key || !$('site').getAttribute('src')) { $('site').src = url; siteShown = key; }
    $('open-site').onclick = () => window.open(url, '_blank', 'noopener');
    return;
  }
  siteShown = '';
  $('site').removeAttribute('src');
  const port = el('input', { type: 'number', inputMode: 'numeric', placeholder: '3000', min: 1024, max: 65535 });
  port.setAttribute('aria-label', tr('Port du site déjà lancé'));
  const act = (action, extra) => guard(async () => drawSite(await call('site', { project, action, ...extra?.() })));
  const failed = s.state === 'off' && s.log;
  $('site-box').replaceChildren(
    ...(s.state === 'starting'
      ? [el('b', { textContent: tr('Le site démarre…') })]
      : [el('b', { textContent: failed ? tr('Le site s’est arrêté.') : tr('Ce projet est un site à lancer.') }),
        el('p', { textContent: s.installed ? tr('Commande : {0}', s.command) : tr('Il faut d’abord installer ses modules, puis lancer {0}.', s.command) }),
        el('button', { className: 'primary', textContent: s.installed ? tr('Lancer le site') : tr('Installer et lancer'), onclick: act('start') }),
        el('form', { onsubmit: (e) => { e.preventDefault(); act('attach', () => ({ port: port.value }))(); } }, el('label', {}, tr('Déjà lancé par Claude ? Son port :'), port), el('button', { textContent: tr('Afficher') }))]),
    ...(s.log ? [el('pre', { textContent: s.log })] : []),
  );
  $('site-box').scrollTop = $('site-box').scrollHeight;
  if (s.state === 'starting') siteTimer = setTimeout(async () => {
    const owner = project;
    const next = await call('site', { project }).catch(() => null);
    if (next && owner === project && panel === 'preview') drawSite(next);
  }, 900);
}

// Appelé après chaque enregistrement. Un site lancé se met à jour tout seul.
function refreshPreview() {
  if (!site && previewUrl) $('preview').src = `${previewUrl}?t=${Date.now()}`;
}
$('reload').onclick = guard(async () => {
  if (site?.state === 'ready') $('site').src = `${location.protocol}//${location.hostname}:${site.sitePort}/`;
  await openPreview();
});
$('stop-site').onclick = guard(async () => drawSite(await call('site', { project, action: 'stop' })));

function sash(id, measure) {
  const bar = $(id);
  const apply = (v) => $('app').style.setProperty(`--${id}`, v);
  apply(store.get(id, id === 'sash-v' ? '38%' : '34%'));
  bar.onpointerdown = (e) => {
    bar.setPointerCapture(e.pointerId);
    bar.onpointermove = (m) => {
      const v = `${Math.round(Math.min(0.8, Math.max(0.18, measure(m))) * 100)}%`;
      apply(v);
      store.set(id, v);
    };
  };
  bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; };
}
sash('sash-v', (m) => { const r = $('main').getBoundingClientRect(); return (r.right - m.clientX) / r.width; });
sash('sash-h', (m) => { const r = $('center').getBoundingClientRect(); return (r.bottom - m.clientY) / r.height; });

function drawStatus() {
  const pos = view.state.selection.main.head;
  const line = view.state.doc.lineAt(pos);
  $('status-file').textContent = current ? current.path : '';
  let error = '';
  if (current && !current.kind) forEachDiagnostic(view.state, (d, from, to) => { if (!error && from <= line.to && to >= line.from) error = d.message.split('\n')[0]; });
  $('status-file').classList.toggle('bad', Boolean(error));
  if (error) $('status-file').textContent = error;
  $('status-pos').textContent = current?.kind ? '' : current ? `Ln ${line.number}, Col ${pos - line.from + 1}` : '';
}

/* ---------- Barre de touches ---------- */

let inCode = false; // on écrit dans le code
let inTerm = null; // terminal qui a le clavier : 'claude', 'shell' ou aucun
const EDIT_KEYS = [
  ['⇥', () => indentMore(view), tr('Indenter')], ...['{}', '()', '[]', '<>', '""', "''", '``'].map((p) => [p, () => pair(p)]),
  ...[';', ':', '=', '=>', '/', '$', '!', '&', '|', '#'].map((c) => [c, () => type(c)]),
  ['↶', () => undo(view), tr('Annuler la modification')], ['↷', () => redo(view), tr('Rétablir')], [tr('Chercher'), () => openSearchPanel(view)],
];
const TERM_KEYS = [
  [tr('Échap'), '\x1b'], ['⇥', '\t', tr('Tabulation')], ['⇧⇥', '\x1b[Z', tr('Changer de mode')], ['Ctrl C', '\x03'],
  ['↑', 'A', tr('Haut')], ['↓', 'B', tr('Bas')], ['←', 'D', tr('Gauche')], ['→', 'C', tr('Droite')], ['/', '/'], ['@', '@'], [tr('Entrée'), '\r'],
];

function type(s) {
  view.dispatch(view.state.replaceSelection(s), { scrollIntoView: true, userEvent: 'input.type' });
}
function pair(p) {
  const { from, to } = view.state.selection.main;
  view.dispatch({
    changes: [{ from, insert: p[0] }, { from: to, insert: p[1] }],
    selection: { anchor: from + 1, head: to + 1 }, scrollIntoView: true, userEvent: 'input.type',
  });
}

function drawKeys() {
  // Un panneau fermé ne garde jamais ses touches, même si l'iPad lui laisse le clavier.
  if ((inTerm === 'shell' && !termOpen) || (inTerm === 'claude' && panel !== 'claude')) inTerm = null;
  const s = inTerm && terms[inTerm];
  // Dans le chat, ces touches partiraient dans le terminal caché.
  $('keys').hidden = inTerm === 'claude' && talkView === 'chat' ? true : !s && (!inCode || !current || Boolean(current.kind));
  const keys = s
    ? TERM_KEYS.map(([label, seq, title]) => [label, () => {
      const arrow = /^[ABCD]$/.test(seq);
      sendTerm(s, arrow ? (s.term.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b[') + seq : seq);
    }, title])
    : EDIT_KEYS.map(([label, run, title]) => [label, () => { if (current) { run(); if (label !== tr('Chercher')) view.focus(); } }, title]);
  $('keys').replaceChildren(...keys.map(([label, run, title]) => {
    const b = el('button', { textContent: label, onclick: run });
    if (title) b.setAttribute('aria-label', title);
    return b;
  }));
}
// Garde le clavier de l'iPad ouvert quand on touche la barre.
$('keys').addEventListener('mousedown', (e) => e.preventDefault());
document.addEventListener('focusin', (e) => {
  const now = $('claude-pane').contains(e.target) ? 'claude' : $('shell').contains(e.target) ? 'shell' : $('editor-zone').contains(e.target) ? null : inTerm;
  // La sortie du code est traitée plus bas, avec un délai.
  const code = inCode || $('editor-zone').contains(e.target);
  if (now !== inTerm || code !== inCode) { inTerm = now; inCode = code; drawKeys(); }
});
$('editor-zone').addEventListener('focusout', (e) => {
  if ($('editor-zone').contains(e.relatedTarget)) return;
  // Un peu plus tard : retirer la barre tout de suite décalerait le bouton qu'on est en train de toucher.
  setTimeout(() => {
    if (!inCode || $('editor-zone').contains(document.activeElement)) return;
    inCode = false;
    drawKeys();
  }, 300);
});

/* ---------- Clavier virtuel et synchronisation ---------- */

// Ouvert depuis l'écran d'accueil de l'iPad (voir la marge du haut dans style.css).
if (navigator.standalone && navigator.maxTouchPoints) document.documentElement.classList.add('accueil-ipad');
function fitViewport() {
  const v = window.visualViewport;
  $('app').style.height = `${v.height}px`;
  $('app').style.transform = `translateY(${v.offsetTop}px)`;
  // Clavier ouvert : la place manque, l'interface se resserre (voir « .short » dans style.css).
  $('app').classList.toggle('short', v.height < 480);
  document.documentElement.style.setProperty('--vh', `${v.height}px`);
  document.documentElement.style.setProperty('--vtop', `${v.offsetTop}px`);
}
visualViewport.addEventListener('resize', () => {
  fitViewport();
  const field = document.activeElement;
  if (field?.matches('dialog input')) field.scrollIntoView({ block: 'nearest' });
});
// Quand la place manque, on ne garde que ce qu'on utilise : le code ou le terminal.
$('center').addEventListener('focusin', (e) => $('app').classList.toggle('on-shell', $('bottom').contains(e.target)));
visualViewport.addEventListener('scroll', fitViewport);

let syncing = false;
async function sync() {
  if (syncing || document.hidden || project === null || $('app').hidden) return;
  syncing = true;
  try {
    const list = files.filter((f) => f.kind !== 'diff');
    const times = list.length ? await call('stat', { paths: list.map((f) => f.path) }) : [];
    for (const [i, f] of list.entries()) {
      const known = f.mtime;
      if (times[i] === null || times[i] === known || !files.includes(f) || f.conflict) continue;
      // Une sauvegarde peut avoir abouti entre-temps : on ne juge que si la version connue n'a pas bougé.
      const [again] = await call('stat', { paths: [f.path] });
      if (f.mtime !== known || again === null || again === known) continue;
      if (f.dirty) { f.conflict = true; drawNotice(); } else await reloadFile(f);
    }
    await drawTree();
    await readChats();
    if (sideView === 'git' && !$('app').classList.contains('no-tree')) await drawGit();
    if (current?.kind === 'diff') await drawDiff(current, $('viewer'));
  } catch { /* coupure passagère : on réessaie au prochain tour */ } finally { syncing = false; }
}
setInterval(sync, 2500);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  sync();
  for (const s of Object.values(terms)) if (!s.ended && s.ws?.readyState !== 1) connect(s);
});

/* ---------- Coupure ---------- */

// Garde de quoi afficher un message à l'ouverture, même machine éteinte.
navigator.serviceWorker?.register('/sw.js').catch(() => {});

let misses = 0;
async function pulse() {
  if (document.hidden || $('app').hidden) { misses = 0; return; }
  const stop = new AbortController();
  const late = setTimeout(() => stop.abort(), 4000);
  try {
    const res = await fetch('/icon.svg', { cache: 'no-store', signal: stop.signal });
    misses = res.ok ? 0 : misses + 1;
  } catch { misses++; } finally { clearTimeout(late); }
  // Un seul raté peut venir du réveil de l'iPad : on attend le deuxième.
  const lost = misses > 1;
  if (misses === 1 || lost === !$('lost').hidden) return;
  $('lost').hidden = !lost;
  if (lost) return;
  toast(tr('Connexion rétablie'));
  for (const s of Object.values(terms)) if (!s.ended && s.ws?.readyState !== 1) connect(s);
}
(async () => { for (;;) { await pulse(); await new Promise((done) => { setTimeout(done, misses ? 1000 : 3000); }); } })();

/* ---------- Écran d'accueil ---------- */

// « standalone » n'existe que sur iPad et iPhone : vrai depuis l'icône, faux dans le navigateur.
const canInstall = navigator.standalone === false && navigator.maxTouchPoints > 0;
const showInstall = () => $('install').showModal();
// « Compris » laisse un jour pour le faire, puis le guide revient tant que Naticod est ouvert dans le navigateur.
function offerInstall() {
  const seen = store.get('installSeen', 0);
  if (canInstall && seen !== 'never' && Date.now() - seen > 24 * 3600 * 1000 && !document.querySelector('dialog[open]')) showInstall();
}
$('install').onclose = () => { if (store.get('installSeen', 0) !== 'never') store.set('installSeen', Date.now()); };
$('install-ok').onclick = () => $('install').close();
$('install-never').onclick = () => { store.set('installSeen', 'never'); $('install').close(); };

/* ---------- Réglages ---------- */

const openSettings = createSettings({
  store, el, ask, toast, guard, account: readAccount, signIn, signOut, sizes,
  unsaved: () => files.some((f) => f.dirty),
  install: canInstall && showInstall,
  async leave(all) { await call('logout', { all }); location.reload(); },
});
$('account').onclick = () => openSettings();

/* ---------- Démarrage ---------- */

async function start() {
  await call('me');
  $('login').hidden = true;
  $('app').hidden = false;
  fitViewport();
  if (project !== null) { for (const s of Object.values(terms)) connect(s); return; }
  toggleTree(store.get('noTree', overlayTree()));
  setView(store.get('claudeView', 'chat'));
  setPanel(store.get('panel', 'claude') === 'preview' ? 'preview' : store.get('panel', 'claude') && 'claude');
  setTerm(store.get('term', false));
  readAccount().catch(() => {});
  const last = store.get('project', null);
  try {
    if (!last) throw 0;
    await openProject(last);
  } catch {
    $('project').textContent = tr('Choisir un projet');
    await guard(pickProject)();
  }
  offerInstall();
}
start().catch((e) => { showLogin(); if (e.status !== 401) $('login-error').textContent = e.message; });
