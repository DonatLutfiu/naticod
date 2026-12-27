import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { LANG, tr, trServer } from './langue.js';

const $ = (id) => document.getElementById(id);
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(Boolean));
  return n;
}
const LABELS = {
  Read: tr('Lecture'), Edit: tr('Modification'), MultiEdit: tr('Modification'), Write: tr('Écriture'), NotebookEdit: tr('Modification'), Bash: tr('Commande'),
  Grep: tr('Recherche'), Glob: tr('Recherche'), WebFetch: tr('Page web'), WebSearch: tr('Recherche web'), Task: 'Agent', Agent: 'Agent',
  TodoWrite: tr('Tâches'), ExitPlanMode: 'Plan', AskUserQuestion: 'Question', Skill: tr('Compétence'),
};
const label = (name) => LABELS[name] || name.replace(/^mcp__/, '').replace(/__/g, ' : ');
const target = (i) => i.input.file_path || i.input.command || i.input.pattern || i.input.url || i.input.query || i.input.description || '';

export const EFFORTS = { low: tr('Léger'), medium: tr('Moyen'), high: tr('Élevé'), xhigh: tr('Très élevé'), max: 'Maximum', auto: 'Auto' };
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

// Affiche la conversation de Claude Code. L'envoi des messages reste dans main.js : il passe par le terminal.
export function createChat({ toast, open, highlight, send, resume, onState }) {
  const list = $('messages');
  const body = $('chat-body');
  let liveText = ''; // réponse en cours d'écriture
  let liveFrame = 0;
  let busy = false;
  let ready = false;
  let tools = new Map();
  let changed = new Map(); // fichiers modifiés depuis le dernier message
  let card = null;
  let model = '';
  let effort = '';
  let notes = 0; // réponses reçues aux commandes
  let waiting = []; // messages envoyés, pas encore enregistrés par Claude
  const asks = new Map();

  /* ---------- Affichage ---------- */

  function md(text) {
    const box = el('div', { className: 'md' });
    box.append(DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: true }), {
      RETURN_DOM_FRAGMENT: true, FORBID_TAGS: ['img', 'style', 'form', 'input', 'button', 'svg', 'video', 'audio', 'iframe'], FORBID_ATTR: ['style', 'id'],
    }));
    for (const a of box.querySelectorAll('a')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    for (const code of box.querySelectorAll('pre > code')) {
      const lang = /language-([\w+-]+)/.exec(code.className)?.[1] || '';
      const raw = code.textContent.replace(/\n$/, '');
      code.replaceChildren(highlight(raw, { javascript: 'js', typescript: 'ts', python: 'py' }[lang] || lang));
      code.parentElement.prepend(el('button', { className: 'copy', textContent: tr('Copier'), onclick: (e) => copy(raw, e.target) }));
    }
    for (const t of box.querySelectorAll('table')) { const w = el('div', { className: 'scroll' }); t.replaceWith(w); w.append(t); }
    return box;
  }

  async function copy(text, button) {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(text);
      else {
        // Le presse-papiers moderne exige HTTPS ; en Wi-Fi local on passe par l'ancienne méthode.
        const t = el('textarea', { value: text });
        document.body.append(t);
        t.select();
        const ok = document.execCommand('copy');
        t.remove();
        if (!ok) throw 0;
      }
      button.textContent = tr('Copié');
      setTimeout(() => { button.textContent = tr('Copier'); }, 1500);
    } catch { toast(tr('Copie impossible')); }
  }

  function diff(before, after) {
    const cutLines = (x) => (x ? x.replace(/\n$/, '').split('\n') : []);
    const a = cutLines(before);
    const b = cutLines(after);
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let e = 0;
    while (e < a.length - s && e < b.length - s && a.at(-1 - e) === b.at(-1 - e)) e++;
    const row = (cls) => (x) => el('div', { className: cls, textContent: x || ' ' });
    const box = el('div', { className: 'diff' },
      ...a.slice(Math.max(0, s - 2), s).map(row('')), ...a.slice(s, a.length - e).map(row('del')),
      ...b.slice(s, b.length - e).map(row('add')), ...a.slice(a.length - e, a.length - e + 2).map(row('')));
    box.counts = [b.length - e - s, a.length - e - s];
    return box;
  }

  function details({ name, input: i }) {
    if (name === 'Edit') return diff(i.old_string, i.new_string);
    if (name === 'MultiEdit' && Array.isArray(i.edits)) return el('div', {}, ...i.edits.map((x) => diff(x.old_string, x.new_string)));
    if (name === 'Write') return diff('', i.content);
    if (name === 'Bash') return el('pre', { textContent: i.command });
    if (name === 'ExitPlanMode' && i.plan) return md(i.plan);
    if (name === 'TodoWrite' && Array.isArray(i.todos)) {
      return el('ul', { className: 'todos' }, ...i.todos.map((x) => el('li', { className: x.status, textContent: x.content })));
    }
    return null;
  }

  const counts = (plus, minus) => el('span', { className: 'counts' }, plus && el('i', { className: 'plus', textContent: `+${plus}` }), minus && el('i', { className: 'minus', textContent: `−${minus}` }));
  const sumCounts = (node) => [...(node?.classList?.contains('diff') ? [node] : node?.querySelectorAll?.('.diff') || [])].reduce(([p, m], d) => [p + d.counts[0], m + d.counts[1]], [0, 0]);
  const fileLink = (file) => el('button', { className: 'link', textContent: file.split('/').pop(), title: file, onclick: (e) => { e.preventDefault(); open(file); } });

  function toolRow(item) {
    const what = item.name === 'Bash' ? item.input.description || item.input.command : target(item);
    const inside = details(item);
    const [plus, minus] = sumCounts(inside);
    const node = el('details', { className: 'tool running' },
      el('summary', {}, el('b', { textContent: label(item.name) }), item.file ? fileLink(item.file) : el('span', { className: 'what', textContent: what || '' }), counts(plus, minus)),
      el('div', { className: 'tool-body' }, inside));
    tools.set(item.id, { node, name: item.name, file: item.file, plus, minus });
    // Les actions qui se suivent forment un seul bloc, dont on ne montre que la fin.
    let work = list.lastElementChild;
    if (!work?.classList.contains('work')) {
      const box = el('div', { className: 'work' });
      box.append(el('button', { className: 'more-steps', hidden: true, onclick: () => box.classList.add('all') }));
      list.append(box);
      work = box;
    }
    work.append(node);
    const hidden = work.children.length - 1 - 4;
    work.firstChild.hidden = hidden < 1;
    work.firstChild.textContent = tr(hidden > 1 ? '{0} actions précédentes' : '{0} action précédente', hidden);
  }

  // Les fichiers joints sont envoyés sous forme de chemin : on n'en montre que le nom.
  const SENT = /@"[^"\n]*\/envois\/\d+-[0-9a-f]{6}-([^"\n]+)"\s*/g;
  const bare = (s) => s.replace(SENT, '').replace(/\s+/g, '');

  function bubble({ text: full, images = [] }) {
    const names = [...full.matchAll(SENT)].map((m) => m[1]);
    const text = full.replace(SENT, '').trim();
    const pics = images.map((src) => el('img', { src, alt: tr('Image envoyée'), onclick: (e) => e.target.classList.toggle('big'), onload: () => { if (near()) bottom(); }, onerror: (e) => e.target.remove() }));
    return el('div', { className: 'user' }, pics.length > 0 && el('div', { className: 'pics' }, ...pics), ...names.map((n) => el('span', { className: 'sent-file', textContent: n })), text && el('span', { textContent: text }));
  }

  function drawCard() {
    if (!changed.size) return;
    card?.remove();
    card = el('div', { className: 'changed' }, el('p', { textContent: tr(changed.size > 1 ? '{0} fichiers modifiés' : '{0} fichier modifié', changed.size) }),
      ...[...changed].map(([file, [p, m]]) => el('div', {}, fileLink(file), counts(p, m))));
    list.append(card);
  }

  function add(item) {
    if (item.t === 'user') {
      // Un message arrivé remplace sa copie en attente (à défaut d'être reconnu, la plus ancienne).
      const n = waiting.findIndex((w) => bare(w.text) === bare(item.text));
      waiting.splice(0, Math.max(1, n + 1));
      changed = new Map();
      card = null;
      list.append(bubble(item));
    } else if (item.t === 'text') list.append(md(item.text));
    else if (item.t === 'info' || item.t === 'error') list.append(el('p', { className: item.t, textContent: trServer(item.text) }));
    else if (item.t === 'tool') { card?.remove(); toolRow(item); }
    else if (item.t === 'result') {
      const tool = tools.get(item.id);
      if (!tool) return;
      tool.node.classList.replace('running', item.error ? 'failed' : 'done');
      if (item.text && (item.error || !(EDITS.has(tool.name) || ['TodoWrite', 'ExitPlanMode'].includes(tool.name)))) {
        tool.node.lastChild.append(el('pre', { textContent: item.text }));
      }
      if (!item.error && tool.file && EDITS.has(tool.name)) {
        const [p, m] = changed.get(tool.file) || [0, 0];
        changed.set(tool.file, [p + tool.plus, m + tool.minus]);
      }
    }
    drawCard();
  }

  const near = () => body.scrollHeight - body.scrollTop - body.clientHeight < 120;
  const bottom = () => { body.scrollTop = body.scrollHeight; };

  function stream(text) {
    liveText = text;
    if (liveFrame) return;
    liveFrame = requestAnimationFrame(() => {
      liveFrame = 0;
      const stick = near();
      $('live').replaceChildren(...(liveText ? [md(liveText)] : []));
      if (stick) bottom();
    });
  }

  function drawWaiting() {
    $('waiting').replaceChildren(...waiting.map(bubble));
    $('hello').hidden = Boolean(list.children.length || waiting.length || liveText);
  }

  function setBusy(v) {
    busy = v;
    $('working').hidden = !v || asks.size > 0;
    body.classList.toggle('busy', v);
    onState();
  }

  /* ---------- Autorisations et questions ---------- */

  function drawAsks() {
    const first = asks.values().next().value;
    const box = $('ask');
    box.hidden = !first;
    setBusy(busy);
    if (!first) return;
    const reply = (m) => send({ t: 'answer', id: first.id, ...m });
    if (first.tool === 'AskUserQuestion' && Array.isArray(first.input.questions)) return box.replaceChildren(questions(first, reply));
    const plan = first.tool === 'ExitPlanMode';
    const body = details({ name: first.tool, input: first.input }) || el('pre', { textContent: JSON.stringify(first.input, null, 2) });
    box.replaceChildren(
      el('b', { textContent: plan ? tr('Ce plan te convient ?') : tr('Autoriser : {0}', `${label(first.tool)} ${first.file || ''}`) }),
      el('div', { className: 'ask-body' }, body),
      el('div', { className: 'ask-actions' },
        el('button', { className: 'primary', textContent: plan ? tr('Oui, lancer') : tr('Autoriser'), onclick: () => reply({ allow: true }) }),
        !plan && first.always && el('button', { textContent: { edits: tr('Autoriser toutes les modifications'), folder: tr('Autoriser ce dossier') }[first.always] || tr('Toujours autoriser'), onclick: () => reply({ allow: true, always: true }) }),
        el('button', { textContent: plan ? tr('Continuer à planifier') : tr('Refuser'), onclick: () => reply({ allow: false, message: tr('La personne a refusé. Demande-lui comment continuer.') }) })),
    );
  }

  function questions(ask, reply) {
    const form = el('form');
    ask.input.questions.forEach((q, n) => {
      const set = el('fieldset', {}, el('legend', { textContent: q.question }));
      for (const o of q.options || []) {
        set.append(el('label', {}, el('input', { type: q.multiSelect ? 'checkbox' : 'radio', name: `q${n}`, value: o.label }),
          el('span', {}, el('b', { textContent: o.label }), o.description && el('small', { textContent: o.description }))));
      }
      set.append(el('input', { type: 'text', name: `other${n}`, placeholder: tr('Autre réponse') }));
      form.append(set);
    });
    form.append(el('div', { className: 'ask-actions' }, el('button', { className: 'primary', textContent: tr('Répondre') }),
      el('button', { type: 'button', textContent: tr('Ignorer'), onclick: () => reply({ allow: false, message: tr('La personne ne souhaite pas répondre à cette question.') }) })));
    form.onsubmit = (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const answers = {};
      for (const [n, q] of ask.input.questions.entries()) {
        const all = [...data.getAll(`q${n}`), data.get(`other${n}`).trim()].filter(Boolean);
        if (!all.length) return toast(tr('Réponds à chaque question.'));
        answers[q.question] = q.multiSelect ? all.join(', ') : all.at(-1);
      }
      reply({ allow: true, answers });
    };
    return form;
  }

  /* ---------- Messages du serveur ---------- */

  function reset() {
    list.replaceChildren();
    tools = new Map();
    changed = new Map();
    card = null;
    waiting = [];
    asks.clear();
    $('history').hidden = true;
  }

  function receive(m) {
    const stick = near();
    if (m.t === 'init') {
      notes += m.items.filter((i) => i.t === 'info').length;
      const kept = m.items.length ? [] : waiting;
      reset();
      waiting = kept;
      ready = m.ready;
      for (const a of m.asks) asks.set(a.id, a);
      for (const i of m.items) add(i);
      setModel(m.model, m.effort);
      busy = m.busy;
      stream(m.live);
      drawAsks();
      drawWaiting();
      bottom();
      return;
    }
    if (m.t === 'items') { notes += m.items.filter((i) => i.t === 'info').length; for (const i of m.items) add(i); if (m.items.some((i) => i.t === 'text')) stream(''); drawWaiting(); }
    else if (m.t === 'live') { stream(m.text); $('hello').hidden = true; }
    else if (m.t === 'busy') setBusy(m.busy);
    else if (m.t === 'ready') { ready = m.ready; onState(); }
    else if (m.t === 'model') setModel(m.model, m.effort);
    else if (m.t === 'ask') { asks.set(m.ask.id, m.ask); drawAsks(); }
    else if (m.t === 'answered') { asks.delete(m.id); drawAsks(); }
    else if (m.t === 'history') drawHistory(m.list);
    if (stick) bottom();
  }

  // « claude-opus-5-6 » devient « Opus 5.6 ».
  function setModel(id, level) {
    effort = level || '';
    const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(id || '');
    model = m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id || model;
    $('say-model').replaceChildren(model || tr('Modèle'), ...(EFFORTS[effort] ? [el('i', { textContent: ` ${EFFORTS[effort]}` })] : []));
  }

  function drawHistory(items) {
    const date = new Intl.DateTimeFormat(LANG, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    $('history').replaceChildren(...(items.length ? items.map((s) => el('button', { className: s.current ? 'on' : '', onclick: () => { $('history').hidden = true; if (!s.current) resume(s.id); } },
      el('span', { textContent: s.title }), el('small', { textContent: s.current ? tr('En cours') : date.format(s.at) }))) : [el('p', { textContent: tr('Aucune conversation dans ce projet.') })]));
    $('history').hidden = false;
  }

  return {
    receive,
    clear() { effort = ''; reset(); ready = busy = false; stream(''); drawAsks(); drawWaiting(); },
    sent(text, images) { waiting.push({ text, images }); drawWaiting(); bottom(); },
    dropWaiting() { waiting = []; drawWaiting(); },
    setEffort(level) { if (!effort) setModel(model, level); },
    get model() { return model; },
    get effort() { return effort; },
    get notes() { return notes; },
    get busy() { return busy; },
    get ready() { return ready; },
    get asking() { return asks.size > 0; },
    get empty() { return !list.children.length && !waiting.length && !busy; },
    get waiting() { return waiting.length > 0; },
    history() { if ($('history').hidden) send({ t: 'history' }); else $('history').hidden = true; },
  };
}
