// Conversation affichée dans le chat, à partir du vrai Claude Code qui tourne dans le terminal.
// Deux sources officielles : ses « hooks » (direct, autorisations) et le fichier de conversation qu'il enregistre.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const KEEP = 300; // éléments gardés à l'écran
const EVENTS = ['UserPromptSubmit', 'MessageDisplay', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'Notification', 'Interrupt', 'Stop', 'StopFailure', 'SessionEnd'];
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} caractères masqués)` : s);
const blocks = (c) => (typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []);
// « /model » et « /effort » répondent en anglais : on en tire le réglage et une phrase courte.
const EFFORTS = { low: 'léger', medium: 'moyen', high: 'élevé', xhigh: 'très élevé', max: 'maximum', auto: 'automatique' };
function setting(out) {
  const model = /^Set model to `?([A-Z][a-z]+ [\d.]+)/.exec(out)?.[1];
  if (model) return { model, text: `Modèle : ${model}` };
  const effort = /^(?:Set effort level to|Effort level set to) (\w+)/.exec(out)?.[1];
  return EFFORTS[effort] ? { effort, text: `Effort : ${EFFORTS[effort]}` } : null;
}
const squash = (s) => s.replace(/\s+/g, '');

// Textes ajoutés autour du message par Claude Code ou les éditeurs : utiles à Claude, pas à l'écran.
const strip = (s) => s
  .replace(/<(editor_context|ide_\w+|system-reminder)>[\s\S]*?<\/\1>/g, '')
  .replace(/<\/?pasted_content[^>]*>\n?/g, '')
  .replace(/^\s*<(command-|local-command-|bash-|task-notification|agent-message)[\s\S]*$/, '').trim();

function slim(v) {
  if (typeof v === 'string') return cut(v, 8000);
  if (Array.isArray(v)) return v.map(slim);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, slim(x)]));
  return v;
}

// Ce que « toujours » voudrait dire pour cette demande. Rien si la proposition de Claude n'y changerait rien.
function scope(cwd, list) {
  if (!Array.isArray(list)) return null;
  if (list.some((s) => s.type === 'setMode')) return 'edits';
  if (list.some((s) => s.type === 'addRules')) return 'rule';
  return list.some((s) => s.directories?.some((d) => d !== cwd)) ? 'folder' : null;
}

export function createFeeds({ root, home, host, port }) {
  const feeds = new Map(); // jeton secret -> conversation
  const dir = path.join(home, 'liaisons', String(port));

  function fileOf(cwd, input) {
    const p = input?.file_path || input?.notebook_path;
    if (typeof p !== 'string') return undefined;
    const rel = path.relative(root, path.resolve(cwd, p));
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : undefined;
  }

  function userItem(content, keep) {
    const list = blocks(content);
    const text = strip(list.filter((b) => b.type === 'text').map((b) => b.text).join('\n')).replace(/^(\[Image #\d+\]\s*)+/, '');
    if (text.startsWith('[Request interrupted')) return { t: 'info', text: 'Interrompu' };
    const images = list.filter((b) => b.type === 'image').map((b) => keep(b.source)).filter(Boolean);
    if (!text && !images.length) return null;
    return { t: 'user', text, images };
  }

  function toItems(cwd, d, keep) {
    if (d.isSidechain || d.isMeta) return [];
    if (d.type === 'attachment') {
      const a = d.attachment;
      // Message envoyé pendant que Claude travaillait.
      return a?.type === 'queued_command' && a.origin?.kind === 'human' ? [userItem(a.prompt, keep)].filter(Boolean) : [];
    }
    // Réponse d'une commande comme /model, enregistrée sous l'une ou l'autre forme.
    const raw = d.type === 'system' && d.subtype === 'local_command' ? d.content : d.type === 'user' ? d.message?.content : '';
    const reply = typeof raw === 'string' && /^\s*<local-command-std(?:out|err)>([\s\S]*?)<\/local-command/.exec(raw);
    if (reply) {
      const out = reply[1].replace(/\x1b\[[0-9;]*m/g, '').trim();
      if (!out) return [];
      const s = setting(out);
      return [{ t: 'info', text: s?.text || cut(out, 2000), ...(s && { set: s }) }];
    }
    if (d.type === 'user') {
      if (d.isCompactSummary) return [{ t: 'info', text: 'Début de la conversation résumé pour gagner de la place.' }];
      const items = [];
      for (const b of blocks(d.message?.content)) {
        if (b.type !== 'tool_result') continue;
        const text = blocks(b.content).map((x) => x.text || (x.type === 'image' ? '[image]' : '')).join('\n');
        items.push({ t: 'result', id: b.tool_use_id, text: cut(text, 4000), error: Boolean(b.is_error) });
      }
      const said = d.origin && d.origin.kind !== 'human' ? null : userItem(d.message?.content, keep);
      return said ? [...items, said] : items;
    }
    if (d.type !== 'assistant') return [];
    return blocks(d.message?.content).flatMap((b) => {
      if (b.type === 'text' && b.text.trim() && b.text !== '(no content)') return [{ t: d.isApiErrorMessage ? 'error' : 'text', text: b.text }];
      if (b.type === 'tool_use') return [{ t: 'tool', id: b.id, name: b.name, input: slim(b.input), file: fileOf(cwd, b.input) }];
      return [];
    });
  }

  function open(cwd, emit) {
    const token = crypto.randomBytes(24).toString('base64url');
    const settings = path.join(dir, `${token.slice(0, 8)}.json`);
    const url = `http://${host}:${port}/hook/${token}`;
    const hook = { type: 'http', url, timeout: 86400 };
    const hooks = Object.fromEntries(EVENTS.map((e) => [e, [{ hooks: [hook] }]]));
    // Cet événement n'accepte qu'une commande.
    hooks.SessionStart = [{ hooks: [{ type: 'command', command: `curl -s -m 5 -H 'Content-Type: application/json' --data-binary @- ${url}` }] }];
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(settings, JSON.stringify({ hooks }), { mode: 0o600 });

    let ready = false;
    let busy = false;
    let model = '';
    let effort = '';
    let file = null; // fichier de la conversation
    let since = 0; // début du suivi de ce fichier
    let offset = 0;
    let rest = Buffer.alloc(0);
    let items = [];
    const id = crypto.randomUUID();
    const media = new Map(); // images de la conversation, les plus récentes
    let mediaCount = 0;
    const keep = (source) => {
      if (source?.type !== 'base64' || !/^image\/(png|jpeg|gif|webp)$/.test(source.media_type)) return null;
      media.set(++mediaCount, { type: source.media_type, data: Buffer.from(source.data, 'base64') });
      if (media.size > 40) media.delete(media.keys().next().value);
      return `/media/${id}/${mediaCount}`;
    };
    let title = '';
    let firstSaid = '';
    let live = { id: null, text: '' };
    let reading = null;
    let again = false;
    const asks = new Map();

    const publicAsk = ({ id, tool, input, file: f, always }) => ({ id, tool, input, file: f, always });
    const shown = () => {
      // Une fois le texte complet enregistré, la version « en direct » ne sert plus.
      const last = items.findLast((i) => i.t === 'text');
      return live.text && !(last && squash(last.text).endsWith(squash(live.text))) ? live.text : '';
    };
    const snapshot = () => ({ t: 'init', ready, busy, model, effort, items, live: shown(), asks: [...asks.values()].map(publicAsk) });
    const setBusy = (v) => { if (busy !== v) { busy = v; emit({ t: 'busy', busy }); } };

    function adopt(next) {
      const m = next.model || model;
      // Chaque modèle garde son propre effort : après un changement, on attend qu'il soit annoncé.
      const e = next.effort || (next.text && m !== model ? '' : effort);
      if (m === model && e === effort) return;
      model = m;
      effort = e;
      emit({ t: 'model', model, effort });
    }

    function follow(next) {
      if (!next || next === file) return;
      file = next;
      since = Date.now() - 1000;
      offset = 0;
      rest = Buffer.alloc(0);
      items = [];
      title = firstSaid = '';
      media.clear();
      live = { id: null, text: '' };
      emit(snapshot());
      read();
    }

    // Lit seulement ce qui a été ajouté au fichier depuis la dernière fois.
    function read() {
      if (reading) { again = true; return reading; }
      reading = (async () => {
        do {
          again = false;
          const from = file;
          const st = from && await fsp.stat(from).catch(() => null);
          if (!st || st.size <= offset) continue;
          const h = await fsp.open(from);
          const buf = Buffer.alloc(st.size - offset);
          let n = 0;
          try { ({ bytesRead: n } = await h.read(buf, 0, buf.length, offset)); } finally { await h.close(); }
          if (from !== file) { again = true; continue; }
          const first = offset === 0;
          offset += n;
          const all = Buffer.concat([rest, buf.subarray(0, n)]);
          const end = all.lastIndexOf(10) + 1;
          rest = Buffer.from(all.subarray(end));
          const fresh = [];
          for (const line of all.subarray(0, end).toString('utf8').split('\n')) {
            if (!line) continue;
            try {
              const d = JSON.parse(line);
              title = d.customTitle || d.aiTitle || title;
              const found = toItems(cwd, d, keep);
              // Les réglages d'une ancienne conversation relue ne comptent plus.
              for (const i of found) if (i.set && Date.parse(d.timestamp) >= since) adopt(i.set);
              firstSaid ||= found.find((i) => i.t === 'user' && i.text)?.text || '';
              fresh.push(...found);
            } catch { /* ligne illisible : on passe */ }
          }
          if (!fresh.length) continue;
          items = [...items, ...fresh].slice(-KEEP);
          if (first) emit(snapshot()); else emit({ t: 'items', items: fresh });
        } while (again);
      })().catch((e) => console.error('Lecture de la conversation :', e.message)).finally(() => { reading = null; });
      return reading;
    }
    const timer = setInterval(read, 400);

    function forget(id) {
      const ask = asks.get(id);
      if (!asks.delete(id)) return;
      if (!ask.res.writableEnded) ask.res.end();
      emit({ t: 'answered', id });
    }
    // Réponse donnée dans le terminal : Claude avance sans prévenir, la question du chat n'a plus lieu d'être.
    function settle(m) {
      const same = JSON.stringify(m.tool_input);
      const over = ['Stop', 'StopFailure', 'Interrupt', 'UserPromptSubmit', 'SessionStart', 'SessionEnd'].includes(m.hook_event_name) && !m.agent_id;
      const used = m.hook_event_name.startsWith('PostToolUse');
      for (const a of [...asks.values()]) {
        const mine = used && a.tool === m.tool_name && (['AskUserQuestion', 'ExitPlanMode'].includes(a.tool) || JSON.stringify(a.raw.tool_input) === same);
        if (over || mine) forget(a.id);
      }
    }

    function event(m, res) {
      const e = m.hook_event_name;
      const main = !m.agent_id;
      const done = () => { res.writeHead(200); res.end(); };
      // Au démarrage et après chaque réponse, l'annonce de Claude fait foi.
      if (main) adopt({ model: typeof m.model === 'string' ? m.model : '', effort: m.effort?.level });
      if (e === 'PermissionRequest') {
        const id = crypto.randomUUID();
        const ask = { id, tool: m.tool_name, input: slim(m.tool_input || {}), file: fileOf(cwd, m.tool_input), always: scope(cwd, m.permission_suggestions), raw: m, res };
        asks.set(id, ask);
        res.on('close', () => forget(id));
        emit({ t: 'ask', ask: publicAsk(ask) });
        return;
      }
      done();
      settle(m);
      if (e === 'SessionStart') { ready = true; follow(m.transcript_path); setBusy(false); emit({ t: 'ready', ready }); return; }
      if (!main) return;
      if (e === 'MessageDisplay') {
        if (live.id !== m.message_id) live = { id: m.message_id, text: '' };
        live.text += m.delta || '';
        emit({ t: 'live', text: shown() });
        return;
      }
      if (e === 'UserPromptSubmit') { live = { id: null, text: '' }; setBusy(true); }
      if (['Stop', 'StopFailure', 'Interrupt'].includes(e) || (e === 'Notification' && m.notification_type === 'idle_prompt')) setBusy(false);
      if (e === 'SessionEnd') { setBusy(false); if (!['clear', 'resume'].includes(m.reason)) { ready = false; emit({ t: 'ready', ready }); } }
      follow(m.transcript_path);
      read();
    }

    function answer({ id, allow, always, answers, message }) {
      const ask = asks.get(id);
      if (!ask) return;
      const decision = allow === true ? { behavior: 'allow' }
        : { behavior: 'deny', message: String(message || 'La personne a refusé. Demande-lui comment continuer.').slice(0, 4000) };
      // Sans cette copie, Claude Code continue d'attendre pour un plan.
      if (allow === true && ask.tool === 'ExitPlanMode') decision.updatedInput = ask.raw.tool_input;
      if (allow === true && answers && typeof answers === 'object') decision.updatedInput = { ...ask.raw.tool_input, answers };
      if (allow === true && always) decision.updatedPermissions = ask.raw.permission_suggestions;
      ask.res.writeHead(200, { 'Content-Type': 'application/json' });
      ask.res.end(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }));
      forget(id);
    }

    // Conversations passées : les fichiers voisins de celui en cours.
    async function history() {
      if (!file) return [];
      const base = path.dirname(file);
      const names = (await fsp.readdir(base).catch(() => [])).filter((n) => n.endsWith('.jsonl') && UUID.test(n.slice(0, -6)));
      const all = await Promise.all(names.map(async (n) => ({ n, st: await fsp.stat(path.join(base, n)) })));
      const recent = all.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs).slice(0, 40);
      const out = await Promise.all(recent.map(async ({ n, st }) => {
        const h = await fsp.open(path.join(base, n));
        try {
          const buf = Buffer.alloc(Math.min(st.size, 128 * 1024));
          await h.read(buf, 0, buf.length, st.size - buf.length);
          let title = '';
          let prompt = '';
          for (const line of buf.toString('utf8').split('\n')) {
            if (!/"type":"(ai-title|custom-title|last-prompt)"/.test(line)) continue;
            try {
              const d = JSON.parse(line);
              title = d.customTitle || d.aiTitle || title;
              prompt = d.lastPrompt || prompt;
            } catch { /* première ligne coupée */ }
          }
          return { id: n.slice(0, -6), title: strip(title || prompt).slice(0, 160), at: st.mtimeMs, current: path.join(base, n) === file };
        } finally { await h.close(); }
      }));
      return out.filter((s) => s.title);
    }

    const feed = {
      id, media, settings, snapshot, event,
      state: () => ({ title: strip(title || firstSaid).slice(0, 80), session: file ? path.basename(file, '.jsonl') : '', busy, asking: asks.size > 0 }),
      async receive(m, reply) {
        if (m?.t === 'answer') answer(m);
        if (m?.t === 'history') reply({ t: 'history', list: await history() });
      },
      close() {
        clearInterval(timer);
        feeds.delete(token);
        for (const a of asks.values()) a.res.destroy();
        fs.rmSync(settings, { force: true });
      },
    };
    feeds.set(token, feed);
    return feed;
  }

  return {
    open,
    get: (token) => feeds.get(token),
    media: (id, n) => [...feeds.values()].find((f) => f.id === id)?.media.get(n),
    clean: () => fs.rmSync(dir, { recursive: true, force: true }), // restes d'un arrêt brutal
  };
}
