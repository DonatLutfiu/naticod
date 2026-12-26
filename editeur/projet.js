// Outils d'un projet : changements Git, recherche de texte, site de développement, erreurs dans le code.
import { execFile, fork } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LOCKS = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'composer.lock', 'bun.lock']);

/* ---------- Git ---------- */

// Un dépôt peut contenir des réglages qui lancent des programmes : on les neutralise pour une simple lecture.
function git(cwd, args) {
  return new Promise((resolve, reject) => {
    execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', ...args], {
      cwd, maxBuffer: 20 * 1024 * 1024, timeout: 15000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
    }, (e, out) => (e ? reject(e) : resolve(out)));
  });
}
const DIFF = ['diff', '--no-color', '--no-ext-diff', '--no-textconv'];

export async function gitStatus(cwd) {
  let prefix;
  try { prefix = (await git(cwd, ['rev-parse', '--show-prefix'])).trim(); } catch { return { repo: false }; }
  const parts = (await git(cwd, ['status', '--porcelain=v1', '-z', '-b', '-uall', '--', '.'])).split('\0').filter(Boolean);
  const head = parts.shift().slice(3);
  const list = [];
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i].slice(0, 2);
    const file = parts[i].slice(3);
    if (/[RC]/.test(code)) i++; // l'ancien nom suit
    if (!file.startsWith(prefix)) continue;
    const kind = code === '??' ? 'new' : code.includes('D') ? 'gone' : /[AC]/.test(code) ? 'new' : /R/.test(code) ? 'moved' : 'edit';
    list.push({ path: file.slice(prefix.length), kind });
  }
  const counts = new Map();
  const numstat = await git(cwd, [...DIFF, '--numstat', '--no-renames', '-z', '--relative', 'HEAD', '--', '.']).catch(() => '');
  for (const row of numstat.split('\0')) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row);
    if (m) counts.set(m[3], [Number(m[1]) || 0, Number(m[2]) || 0]);
  }
  return {
    repo: true,
    branch: head.replace(/^No commits yet on /, '').split('...')[0].replace(/ \[.*$/, ''),
    remote: head.includes('...'),
    ahead: Number(/ahead (\d+)/.exec(head)?.[1] || 0),
    behind: Number(/behind (\d+)/.exec(head)?.[1] || 0),
    total: list.length,
    files: list.slice(0, 500).map((f) => ({ ...f, counts: counts.get(f.path) })),
  };
}

export async function gitDiff(cwd, rel) {
  const out = await git(cwd, [...DIFF, 'HEAD', '--', `./${rel}`]).catch(() => '');
  if (out) return { diff: out.slice(0, 600_000) };
  const file = path.join(cwd, rel);
  const st = await fsp.stat(file).catch(() => null);
  if (!st?.isFile()) return { diff: '' };
  if (st.size > 600_000) return { diff: '', note: 'Fichier trop lourd pour être affiché ici.' };
  const buf = await fsp.readFile(file);
  if (buf.includes(0)) return { diff: '', note: 'Ce fichier n’est pas du texte.' };
  // Fichier inconnu de Git : tout est nouveau. Sinon, rien n'a changé.
  const known = await git(cwd, ['ls-files', '--error-unmatch', '--', `./${rel}`]).then(() => true, () => false);
  if (known) return { diff: '' };
  const lines = buf.toString('utf8').replace(/\n$/, '').split('\n');
  return { diff: `@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}` };
}

/* ---------- Recherche dans le code ---------- */

export async function grep(base, query, skip) {
  const q = String(query || '').toLowerCase();
  if (q.length < 2) return { found: [], more: false };
  const found = [];
  const end = Date.now() + 4000;
  const queue = [''];
  const full = () => found.length >= 200 || Date.now() > end;
  while (queue.length && !full()) {
    const cur = queue.shift();
    const items = await fsp.readdir(path.join(base, cur), { withFileTypes: true }).catch(() => []);
    const names = [];
    for (const d of items) {
      if (skip.has(d.name) || LOCKS.has(d.name)) continue;
      const p = cur ? `${cur}/${d.name}` : d.name;
      if (d.isDirectory()) queue.push(p); else if (d.isFile()) names.push(p);
    }
    for (let i = 0; i < names.length && !full(); i += 16) {
      const texts = await Promise.all(names.slice(i, i + 16).map(async (p) => {
        const file = path.join(base, p);
        const st = await fsp.stat(file).catch(() => null);
        if (!st || st.size > 1024 * 1024) return null;
        const buf = await fsp.readFile(file).catch(() => null);
        return buf && !buf.includes(0) ? [p, buf.toString('utf8')] : null;
      }));
      for (const t of texts) {
        if (!t || !t[1].toLowerCase().includes(q)) continue;
        let n = 0;
        for (const [k, line] of t[1].split(/\r?\n/).entries()) {
          const at = line.toLowerCase().indexOf(q);
          if (at < 0) continue;
          const from = Math.max(0, at - 30);
          found.push({ path: t[0], line: k + 1, col: at, text: line.slice(from, from + 160), at: at - from });
          if (++n >= 20 || found.length >= 200) break;
        }
      }
    }
  }
  return { found, more: full() };
}

/* ---------- Site de développement (Next.js, Vite…) ---------- */

export function createSites({ spawn, isAuthed, ownPorts }) {
  const sites = new Map(); // dossier -> site
  let active = null; // port montré par l'aperçu

  // Cherche une commande « dev » à la racine du projet, puis dans ses dossiers.
  async function detect(cwd) {
    const subs = await fsp.readdir(cwd, { withFileTypes: true }).catch(() => []);
    for (const dir of [cwd, ...subs.filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules').map((d) => path.join(cwd, d.name))]) {
      let pkg;
      try { pkg = JSON.parse(await fsp.readFile(path.join(dir, 'package.json'), 'utf8')); } catch { continue; }
      const script = ['dev', 'start'].find((s) => typeof pkg.scripts?.[s] === 'string');
      if (!script) continue;
      const has = (f) => fs.existsSync(path.join(dir, f));
      const tool = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm';
      const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length > 0;
      return { dir, script, tool, installed: !deps || has('node_modules') };
    }
    return null;
  }

  const clean = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g, '');

  async function start(cwd) {
    const old = sites.get(cwd);
    if (old?.proc) return;
    const found = await detect(cwd);
    if (!found) return;
    const run = `${found.tool} run ${found.script}`;
    const site = { log: '', port: null, proc: null };
    sites.set(cwd, site);
    site.proc = spawn(found.installed ? run : `${found.tool} install && ${run}`, found.dir);
    site.proc.onData((d) => {
      site.log = (site.log + clean(d)).slice(-20000);
      if (site.port) return;
      const m = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/.exec(site.log);
      if (m && !ownPorts.includes(Number(m[1]))) site.port = Number(m[1]);
    });
    site.proc.onExit(() => { site.proc = null; site.port = null; });
  }

  async function status(cwd) {
    const site = sites.get(cwd);
    const found = await detect(cwd);
    if (site?.port) active = site.port;
    return {
      possible: Boolean(found), installed: found?.installed, command: found && `${found.tool} run ${found.script}`,
      state: site?.port ? 'ready' : site?.proc ? 'starting' : 'off', own: Boolean(site?.proc), port: site?.port, log: site?.log.trim().slice(-1500) || '',
    };
  }

  async function act(cwd, action, port) {
    if (action === 'start') await start(cwd);
    if (action === 'stop') { sites.get(cwd)?.proc?.kill(); sites.delete(cwd); }
    if (action === 'attach') {
      // Site déjà lancé ailleurs, par exemple par Claude.
      const n = Math.floor(Number(port));
      if (!(n >= 1024 && n <= 65535) || ownPorts.includes(n)) throw Object.assign(new Error('Ce numéro de port ne convient pas.'), { status: 400 });
      const up = await new Promise((ok) => {
        const s = net.connect({ port: n, host: 'localhost' }, () => { s.destroy(); ok(true); });
        s.on('error', () => ok(false));
      });
      if (!up) throw Object.assign(new Error(`Rien ne répond sur le port ${n}.`), { status: 404 });
      sites.get(cwd)?.proc?.kill();
      sites.set(cwd, { log: '', port: n, proc: null });
    }
    return status(cwd);
  }

  /* Le site passe par un port à part : une autre origine que l'éditeur, donc sans aucun pouvoir sur lui. */
  function headersFor(req) {
    const h = { ...req.headers, host: `localhost:${active}` };
    for (const k of Object.keys(h)) if (/^(x-forwarded-|tailscale-)/.test(k)) delete h[k];
    if (h.origin) h.origin = `http://localhost:${active}`;
    if (h.referer) h.referer = h.referer.replace(/^https?:\/\/[^/]+/, `http://localhost:${active}`);
    // La clé de l'éditeur ne doit jamais arriver jusqu'au site.
    const cookie = (h.cookie || '').split(/;\s*/).filter((c) => c && !c.startsWith('naticod=')).join('; ');
    if (cookie) h.cookie = cookie; else delete h.cookie;
    return h;
  }
  const french = (req) => /^\s*fr/i.test(req.headers['accept-language'] || '');
  const say = (res, status, text) => { res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(text); };

  const proxy = http.createServer((req, res) => {
    if (!isAuthed(req)) return say(res, 401, french(req) ? 'Connecte-toi d’abord à Naticod.' : 'Sign in to Naticod first.');
    if (!active) return say(res, 503, french(req) ? 'Aucun site lancé.' : 'No site is running.');
    const port = active;
    const up = http.request({ host: 'localhost', port, method: req.method, path: req.url, headers: headersFor(req) }, (r) => {
      const h = { ...r.headers };
      delete h['x-frame-options'];
      if (h['content-security-policy']) h['content-security-policy'] = String(h['content-security-policy']).replace(/frame-ancestors[^;]*;?/i, '');
      if (h['set-cookie']) h['set-cookie'] = h['set-cookie'].filter((c) => !/^\s*naticod=/.test(c));
      if (h.location) h.location = h.location.replace(new RegExp(`^https?://(localhost|127\\.0\\.0\\.1):${port}`), '') || '/';
      res.writeHead(r.statusCode, h);
      r.pipe(res);
      r.on('error', () => res.destroy());
    });
    up.on('error', () => (res.headersSent ? res.destroy() : say(res, 502, french(req) ? 'Le site ne répond pas encore.' : 'The site isn’t responding yet.')));
    res.on('close', () => up.destroy());
    req.pipe(up);
  });
  // Rechargement automatique des pages (WebSocket).
  proxy.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    let host;
    try { host = new URL(req.headers.origin).host; } catch { /* refusé ci-dessous */ }
    if (!isAuthed(req) || !active || host !== (req.headers['x-forwarded-host'] || req.headers.host)) return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
    const up = net.connect({ port: active, host: 'localhost' }, () => {
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(headersFor(req)).flatMap(([k, v]) => [v].flat().map((x) => `${k}: ${x}\r\n`)).join('')}\r\n`);
      if (head.length) up.write(head);
      up.pipe(socket);
      socket.pipe(up);
    });
    up.on('error', () => socket.destroy());
    up.on('close', () => socket.destroy());
    socket.on('close', () => up.destroy());
  });

  return { act, status, proxy, closeAll: () => { for (const s of sites.values()) s.proc?.kill(); } };
}

/* ---------- Erreurs dans le code ---------- */

const LOADERS = { js: 'jsx', mjs: 'jsx', cjs: 'jsx', jsx: 'jsx', ts: 'ts', mts: 'ts', cts: 'ts', tsx: 'tsx', css: 'css', json: 'json' };
const checkers = new Map(); // dossier de TypeScript -> processus qui vérifie les types

function checker(ts) {
  let c = checkers.get(ts);
  if (!c) {
    // Un seul projet vérifié à la fois : chacun peut occuper beaucoup de mémoire.
    for (const old of checkers.values()) old.child.kill();
    const child = fork(path.join(HERE, 'types.cjs'), [ts], { execArgv: ['--max-old-space-size=1536'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    c = { child, waiting: new Map(), next: 1 };
    const over = () => { if (checkers.get(ts) === c) checkers.delete(ts); for (const f of c.waiting.values()) f(null); c.waiting.clear(); };
    child.on('exit', over);
    child.on('error', over);
    child.on('message', (m) => { c.waiting.get(m.id)?.(m.list); c.waiting.delete(m.id); });
    checkers.set(ts, c);
  }
  clearTimeout(c.idle);
  c.idle = setTimeout(() => c.child.kill(), 5 * 60 * 1000);
  c.idle.unref();
  return c;
}

export function closeCheckers() { for (const c of checkers.values()) c.child.kill(); }

export async function lint(root, file, text) {
  const name = path.basename(file);
  const ext = name.split('.').pop().toLowerCase();
  const loader = LOADERS[ext];
  // Ces fichiers JSON ont droit aux commentaires.
  if (!loader || (ext === 'json' && /^(tsconfig|jsconfig)|\.code-|settings\.json$/.test(name))) return [];
  const lines = text.split('\n');
  const convert = (m, error) => {
    if (!m.location) return null;
    const line = lines[m.location.line - 1] || '';
    // esbuild compte en octets, l'éditeur en caractères.
    const col = Buffer.from(line).subarray(0, m.location.column).toString().length;
    return { line: m.location.line, col, length: Math.max(1, Math.min(m.location.length || 1, line.length - col)), text: m.text, error };
  };
  try {
    const r = await transform(text, { loader, logLevel: 'silent', jsx: 'preserve' });
    if (loader === 'css') return r.warnings.map((m) => convert(m, false)).filter(Boolean);
  } catch (e) {
    return (e.errors || []).map((m) => convert(m, true)).filter(Boolean);
  }
  if (!['ts', 'tsx'].includes(loader)) return [];
  for (let dir = path.dirname(file); dir.startsWith(root); dir = path.dirname(dir)) {
    const ts = path.join(dir, 'node_modules', 'typescript');
    if (!fs.existsSync(ts)) { if (dir === root) break; continue; }
    const c = checker(ts);
    const id = c.next++;
    return await new Promise((ok) => {
      const late = setTimeout(() => { c.waiting.delete(id); ok(null); }, 30000);
      c.waiting.set(id, (list) => { clearTimeout(late); ok(list); });
      c.child.send({ id, file, text, stop: root }, (e) => { if (e) { clearTimeout(late); c.waiting.delete(id); ok(null); } });
    }) || [];
  }
  return [];
}
