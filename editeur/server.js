import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import pty from 'node-pty';
import { createFeeds, UUID } from './claude.js';
import { closeCheckers, createSites, gitDiff, gitStatus, grep, lint } from './projet.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, 'public');
const HOME = process.env.NATICOD_HOME || path.join(os.homedir(), '.naticod');
const CONFIG = path.join(HOME, 'config.json');
const PORT = Number(process.env.PORT || 4310);
const SITE_PORT = Number(process.env.SITE_PORT || PORT + 100); // aperçu des sites React, Next.js…
const HOST = process.env.HOST || '127.0.0.1';
const MAX_FILE = 5 * 1024 * 1024;
const SESSION_MS = 30 * 24 * 3600 * 1000;

// Messages du terminal. L'interface, elle, suit la langue du navigateur.
const EN = !(process.env.NATICOD_LANG || process.env.LC_ALL || process.env.LANG || 'fr').startsWith('fr');

/* ---------- Configuration et mot de passe ---------- */

fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
let config = fs.existsSync(CONFIG) ? JSON.parse(fs.readFileSync(CONFIG, 'utf8')) : {};
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');

if (!config.hash || process.argv.includes('--new-password')) {
  const password = crypto.randomBytes(9).toString('base64url');
  const salt = crypto.randomBytes(16).toString('hex');
  config = { ...config, salt, hash: hash(password, salt) };
  fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2), { mode: 0o600 });
  console.log(EN ? `\n  Naticod password: ${password}\n  Write it down now: it won't be shown again.\n` : `\n  Mot de passe de l'éditeur : ${password}\n  Note-le maintenant : il ne sera plus affiché.\n`);
  if (process.argv.includes('--new-password')) process.exit(0);
}

const desktop = path.join(os.homedir(), 'Desktop');
const ROOT = fs.realpathSync(
  process.env.PROJECTS_DIR || config.projectsDir || (fs.existsSync(desktop) ? desktop : os.homedir()),
);

/* ---------- Sessions ---------- */

const sessions = new Map(); // jeton -> expiration
let failures = [];

const tokenOf = (req) => /(?:^|;\s*)naticod=([\w-]+)/.exec(req.headers.cookie || '')?.[1];

function isAuthed(req) {
  const token = tokenOf(req);
  const exp = token && sessions.get(token);
  return Boolean(exp && exp > Date.now());
}

function sameOrigin(req) {
  try {
    return new URL(req.headers.origin).host === (req.headers['x-forwarded-host'] || req.headers.host);
  } catch {
    return false;
  }
}

/* ---------- Fichiers ---------- */

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const inside = (base, p) => p === base || p.startsWith(base.endsWith(path.sep) ? base : base + path.sep);

// Résout un chemin relatif à la racine en refusant toute sortie, liens symboliques compris.
async function safe(rel, base = ROOT) {
  if (typeof rel !== 'string' || rel.includes('\0')) throw new HttpError(400, 'Chemin invalide');
  const full = path.resolve(base, rel.replace(/^\/+/, ''));
  if (!inside(base, full)) throw new HttpError(403, 'Chemin hors du dossier des projets');
  let probe = full;
  for (;;) {
    try {
      const real = await fsp.realpath(probe);
      if (!inside(base, real)) throw new HttpError(403, 'Chemin hors du dossier des projets');
      return full;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      // Un lien cassé existe bien : écrire dedans créerait un fichier ailleurs.
      if (await fsp.lstat(probe).catch(() => null)) throw new HttpError(403, 'Lien symbolique cassé');
      probe = path.dirname(probe);
    }
  }
}

const exists = (p) => fsp.lstat(p).then(() => true, () => false);
const SKIP = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'vendor', '.DS_Store', '__pycache__', '.venv']);

const api = {
  async list({ path: rel }) {
    const dir = await safe(rel);
    const items = await fsp.readdir(dir, { withFileTypes: true });
    const out = await Promise.all(items.filter((d) => d.name !== '.DS_Store').map(async (d) => {
      let isDir = d.isDirectory();
      if (d.isSymbolicLink()) isDir = await fsp.stat(path.join(dir, d.name)).then((s) => s.isDirectory(), () => false);
      return { name: d.name, dir: isDir };
    }));
    return out.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, 'fr', { numeric: true }));
  },

  async read({ path: rel }) {
    const file = await safe(rel);
    const st = await fsp.stat(file);
    if (!st.isFile()) throw new HttpError(400, "Ce n'est pas un fichier");
    if (st.size > MAX_FILE) throw new HttpError(413, 'Fichier trop lourd (5 Mo maximum)');
    const buf = await fsp.readFile(file);
    let text;
    try {
      if (buf.includes(0)) throw 0;
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
    } catch {
      throw new HttpError(415, "Ce fichier n'est pas du texte UTF-8");
    }
    return { text, mtime: st.mtimeMs };
  },

  async stat({ paths }) {
    if (!Array.isArray(paths) || paths.length > 100) throw new HttpError(400, 'Liste invalide');
    return Promise.all(paths.map(async (p) => {
      try { return (await fsp.stat(await safe(p))).mtimeMs; } catch { return null; }
    }));
  },

  // mtime = version connue par l'iPad : évite d'écraser ce que Claude vient de modifier.
  async write({ path: rel, text, mtime, force }) {
    if (typeof text !== 'string') throw new HttpError(400, 'Contenu invalide');
    const file = await safe(rel);
    const st = await fsp.stat(file).catch(() => null);
    if (!force && (st ? st.mtimeMs : null) !== (mtime ?? null)) {
      throw new HttpError(409, 'Le fichier a changé sur le disque', { conflict: true });
    }
    await fsp.writeFile(file, text);
    return { mtime: (await fsp.stat(file)).mtimeMs };
  },

  async create({ path: rel, dir }) {
    const target = await safe(rel);
    if (await exists(target)) throw new HttpError(409, 'Ce nom existe déjà');
    await fsp.mkdir(dir ? target : path.dirname(target), { recursive: true });
    if (!dir) await fsp.writeFile(target, '', { flag: 'wx' });
    return {};
  },

  async rename({ from, to }) {
    const a = await safe(from);
    const b = await safe(to);
    if (a === ROOT) throw new HttpError(400, 'Impossible de renommer la racine');
    if (await exists(b)) throw new HttpError(409, 'Ce nom existe déjà');
    await fsp.rename(a, b);
    return {};
  },

  // Rien n'est effacé pour de bon : tout part dans ~/.naticod/corbeille.
  async remove({ path: rel }) {
    const target = await safe(rel);
    if (target === ROOT) throw new HttpError(400, 'Impossible de supprimer la racine');
    const bin = path.join(HOME, 'corbeille');
    await fsp.mkdir(bin, { recursive: true });
    const dest = path.join(bin, `${Date.now()}-${path.basename(target)}`);
    try {
      await fsp.rename(target, dest);
    } catch (e) {
      if (e.code !== 'EXDEV') throw e;
      await fsp.cp(target, dest, { recursive: true, verbatimSymlinks: true });
      await fsp.rm(target, { recursive: true });
    }
    return {};
  },

  async find({ path: rel, query }) {
    const base = await safe(rel);
    const q = String(query || '').toLowerCase();
    const found = [];
    const queue = [''];
    let seen = 0;
    while (queue.length && found.length < 60 && seen < 40000) {
      const cur = queue.shift();
      const items = await fsp.readdir(path.join(base, cur), { withFileTypes: true }).catch(() => []);
      for (const d of items) {
        seen++;
        if (SKIP.has(d.name)) continue;
        const p = cur ? `${cur}/${d.name}` : d.name;
        if (d.isDirectory()) queue.push(p);
        else if (d.isFile() && p.toLowerCase().includes(q)) found.push(p);
      }
    }
    return found.slice(0, 60);
  },

  async grep({ path: rel, query }) { return grep(await safe(rel), query, SKIP); },
  async git({ project }) { return gitStatus(await safe(project)); },
  async gitDiff({ project, file }) {
    const cwd = await safe(project);
    return gitDiff(cwd, path.relative(cwd, await safe(file, cwd)));
  },
  async site({ project, action, port }) { return { ...await sites.act(await safe(project), action, port), sitePort: SITE_PORT }; },
  async lint({ project, path: rel, text }) {
    if (typeof text !== 'string' || text.length > 1024 * 1024) return [];
    return lint(await safe(project), await safe(rel), text);
  },

  async preview({ project }) {
    const dir = await safe(project);
    for (const [token, d] of previews) if (d === dir) return { token };
    const token = crypto.randomBytes(24).toString('base64url');
    previews.set(token, dir);
    return { token };
  },

  // Conversations ouvertes dans ce projet, une par onglet du chat.
  async chats({ project }) {
    const cwd = await safe(project);
    return [...terms].filter(([, t]) => t.feed && t.cwd === cwd).map(([id, t]) => ({ id, slot: t.slot, ...t.feed.state() }));
  },

  async killTerm({ id }) {
    terms.get(id)?.proc.kill();
    terms.delete(id);
    return {};
  },
  // Le compte Claude est celui de Claude Code sur cette machine : Naticod l'affiche, sans lire ses identifiants.
  async account() {
    const out = await runClaude('auth status');
    if (out.includes('naticod-absent')) return { installed: false };
    let d = {};
    try { d = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); } catch { return { installed: true, unknown: true }; }
    const text = (v) => (typeof v === 'string' ? v.slice(0, 200) : '');
    return { installed: true, loggedIn: d.loggedIn === true, email: text(d.email), org: text(d.orgName), plan: text(d.subscriptionType) };
  },
  async claudeLogout() {
    await runClaude('auth logout');
    closeClaudes();
    return api.account();
  },
  // La connexion elle-même se fait ensuite dans le terminal, par Claude Code.
  async claudeLogin() {
    closeClaudes();
    return {};
  },
};

function closeClaudes() {
  for (const [id, t] of terms) if (id.startsWith('claude:')) { terms.delete(id); t.proc.kill(); }
}

// Passe par le shell de la personne, comme le terminal, pour trouver le même « claude ».
function runClaude(args) {
  return new Promise((done, fail) => {
    const env = termEnv();
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;
    const p = pty.spawn(process.env.SHELL || '/bin/bash', ['-l', '-i', '-c', `command -v claude >/dev/null 2>&1 || echo naticod-absent; claude ${args}`], { name: 'xterm-256color', cwd: os.homedir(), cols: 400, rows: 40, env });
    let out = '';
    const late = setTimeout(() => { p.kill(); fail(new HttpError(504, 'Claude Code ne répond pas.')); }, 20000);
    p.onData((d) => { out += d; });
    p.onExit(() => { clearTimeout(late); done(out.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')); });
  });
}

/* ---------- HTTP ---------- */

const previews = new Map(); // jeton -> dossier du projet
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

async function readRaw(req, max) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw new HttpError(413, `Trop lourd (${Math.round(max / 1024 / 1024)} Mo maximum)`);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

// Photo ou fichier joint à un message : gardé hors du projet, Claude reçoit son chemin.
async function saveUpload(name, data) {
  if (!data.length) throw new HttpError(400, 'Fichier vide');
  const dir = path.join(HOME, 'envois');
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const clean = path.basename(String(name || 'fichier')).normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '').slice(-80) || 'fichier';
  const file = path.join(dir, `${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${clean}`);
  await fsp.writeFile(file, data, { mode: 0o600, flag: 'wx' });
  return { path: file };
}

async function readBody(req) {
  const raw = await readRaw(req, MAX_FILE * 2);
  try {
    const body = JSON.parse(raw.toString('utf8') || '{}');
    if (body && typeof body === 'object') return body;
  } catch { /* erreur ci-dessous */ }
  throw new HttpError(400, 'Requête invalide');
}

async function sendFile(res, file, headers) {
  const st = await fsp.stat(file).catch(() => null);
  if (!st?.isFile()) throw new HttpError(404, 'Introuvable');
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': st.size, 'X-Content-Type-Options': 'nosniff', ...headers,
  });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const pathname = decodeURIComponent(url.pathname);

  // L'aperçu tourne dans une origine isolée : le code affiché ne peut pas piloter l'éditeur.
  const pv = /^\/preview\/([\w-]+)\/(.*)$/s.exec(pathname);
  if (pv) {
    const base = previews.get(pv[1]);
    if (!base) throw new HttpError(404, 'Aperçu expiré : rouvre-le depuis l’éditeur');
    if (pv[2].split('/').some((s) => s.startsWith('.'))) throw new HttpError(403, 'Fichier masqué');
    let file = await safe(pv[2], base);
    if ((await fsp.stat(file).catch(() => null))?.isDirectory()) file = path.join(file, 'index.html');
    return sendFile(res, file, {
      'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-modals allow-popups',
      'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    });
  }

  if (pathname.startsWith('/api/')) {
    if (req.method !== 'POST') throw new HttpError(405, 'Méthode refusée');
    if (!sameOrigin(req)) throw new HttpError(403, 'Origine refusée');
    const name = pathname.slice(5);

    if (name === 'login') {
      failures = failures.filter((t) => t > Date.now() - 15 * 60 * 1000);
      if (failures.length >= 10) throw new HttpError(429, 'Trop d’essais. Réessaie dans 15 minutes.');
      const { password } = await readBody(req);
      const given = Buffer.from(hash(String(password ?? ''), config.salt), 'hex');
      if (!crypto.timingSafeEqual(given, Buffer.from(config.hash, 'hex'))) {
        failures.push(Date.now());
        throw new HttpError(401, 'Mot de passe incorrect');
      }
      const token = crypto.randomBytes(32).toString('base64url');
      sessions.set(token, Date.now() + SESSION_MS);
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      return sendJson(res, 200, {}, {
        'Set-Cookie': `naticod=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`,
      });
    }

    if (!isAuthed(req)) throw new HttpError(401, 'Connexion requise');
    if (name === 'logout') {
      const { all } = await readBody(req);
      const mine = tokenOf(req);
      if (all === true) sessions.clear(); else sessions.delete(mine);
      for (const ws of wss.clients) if (!sessions.has(ws.token)) ws.close();
      return sendJson(res, 200, {}, { 'Set-Cookie': 'naticod=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
    }
    if (name === 'me') return sendJson(res, 200, { root: path.basename(ROOT) });
    if (name === 'upload') return sendJson(res, 200, await saveUpload(url.searchParams.get('name'), await readRaw(req, 25 * 1024 * 1024)));
    if (!Object.hasOwn(api, name)) throw new HttpError(404, 'Introuvable');
    return sendJson(res, 200, await api[name](await readBody(req)));
  }

  // Appels de Claude Code lui-même, reconnus par un jeton secret propre à chaque terminal.
  const hook = /^\/hook\/([\w-]+)$/.exec(pathname);
  if (hook) {
    const feed = req.method === 'POST' && feeds.get(hook[1]);
    if (!feed) throw new HttpError(404, 'Introuvable');
    return feed.event(await readBody(req), res);
  }

  // Images du projet, montrées dans l'éditeur.
  if (pathname === '/raw') {
    if (!isAuthed(req)) throw new HttpError(401, 'Connexion requise');
    const image = await safe(url.searchParams.get('path') || '');
    if (!/\.(png|jpe?g|gif|webp|avif|ico|svg)$/i.test(image)) throw new HttpError(415, "Ce n'est pas une image");
    return sendFile(res, image, { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin' });
  }

  // Images d'une conversation, réservées à la personne connectée.
  const media = /^\/media\/([\w-]+)\/(\d+)$/.exec(pathname);
  if (media) {
    const image = isAuthed(req) && feeds.media(media[1], Number(media[2]));
    if (!image) throw new HttpError(404, 'Introuvable');
    res.writeHead(200, { 'Content-Type': image.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600', 'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'none'" });
    return res.end(image.data);
  }

  const file = path.join(PUBLIC, path.normalize(pathname === '/' ? '/index.html' : pathname));
  if (!inside(PUBLIC, file)) throw new HttpError(404, 'Introuvable');
  return sendFile(res, file, {
    'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-src 'self' http://*:${SITE_PORT} https://*:${SITE_PORT}; object-src 'none'; base-uri 'none'; form-action 'self'`,
  });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (res.headersSent) return res.destroy();
    const status = e.status
      || { ENOENT: 404, EACCES: 403, EPERM: 403, ENOTDIR: 400, EEXIST: 409 }[e.code]
      || (e instanceof URIError ? 400 : 500);
    if (status === 500) console.error(e);
    const message = e.status ? e.message
      : { 404: 'Introuvable', 403: 'Accès refusé par le système', 409: 'Ce nom existe déjà' }[status] || 'Erreur du serveur';
    sendJson(res, status, { error: message, ...e.extra });
  });
});

/* ---------- Terminaux ---------- */

// Ils survivent à la déconnexion : si l'iPad se verrouille, Claude continue de travailler.
const terms = new Map();
const HISTORY = 400_000;
const MAX_CHATS = 6; // par projet : chacun est un Claude Code complet

function termEnv() {
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: process.env.LANG || 'fr_FR.UTF-8' };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_AGENT_|NATICOD_|npm_)/.test(k)) delete env[k];
  delete env.HOST;
  delete env.PORT;
  return env;
}

function openTerm(id, kind, cwd, cols, rows, { login, slot, resume }) {
  const shell = process.env.SHELL || '/bin/bash';
  const env = termEnv();
  // Le panneau Claude passe toujours par la connexion de l'abonnement, jamais par une clé API.
  if (kind === 'claude') { delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN; }
  // Quitter Claude laisse un shell ouvert. Le signal 777 prévient l'interface, pour qu'un message
  // destiné à Claude ne soit jamais exécuté comme une commande.
  const term = { history: '', clients: new Set(), login, slot, cwd };
  const send = (m) => { for (const ws of term.clients) ws.send(JSON.stringify(m)); };
  if (kind === 'claude') term.feed = feeds.open(cwd, (feed) => send({ feed }));
  const args = kind === 'claude' ? ['-l', '-i', '-c', `${login ? 'BROWSER=/usr/bin/true claude auth login; ' : ''}claude --settings '${term.feed.settings}'${resume ? ` --resume ${resume}` : ''}; printf '\\033]777;naticod-fin\\007'; exec "${shell}" -l -i`] : ['-l'];
  let proc;
  try { proc = pty.spawn(shell, args, { name: 'xterm-256color', cwd, cols, rows, env }); } catch (e) { term.feed?.close(); throw e; }
  term.proc = proc;
  proc.onData((d) => {
    term.history = (term.history + d).slice(-HISTORY);
    send({ data: d });
  });
  proc.onExit(() => {
    term.feed?.close();
    if (terms.get(id) === term) terms.delete(id);
    for (const ws of term.clients) { ws.send(JSON.stringify({ exit: true })); ws.close(); }
  });
  terms.set(id, term);
  return term;
}

// Plusieurs écrans peuvent montrer le même terminal : ils doivent tous connaître sa taille réelle.
function resizeTerm(term, cols, rows, from) {
  term.proc.resize(cols, rows);
  for (const ws of term.clients) if (ws !== from) ws.send(JSON.stringify({ size: { cols, rows } }));
}

const clamp = (v, min, max, def) => Math.min(max, Math.max(min, Math.floor(Number(v)) || def));

const feeds = createFeeds({ root: ROOT, home: HOME, host: HOST === '0.0.0.0' ? '127.0.0.1' : HOST, port: PORT });

const sites = createSites({
  isAuthed, ownPorts: [PORT, SITE_PORT],
  spawn(command, cwd) {
    const env = termEnv();
    delete env.ANTHROPIC_API_KEY;
    env.BROWSER = 'none'; // pas de fenêtre ouverte sur la machine du serveur
    return pty.spawn(process.env.SHELL || '/bin/bash', ['-l', '-i', '-c', command], { name: 'xterm-256color', cwd, cols: 200, rows: 40, env });
  },
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

server.on('upgrade', async (req, socket, head) => {
  socket.on('error', () => {});
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/term' || !isAuthed(req) || !sameOrigin(req)) {
    return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
  }
  try {
    const project = url.searchParams.get('project') || '';
    const cwd = await safe(project);
    if (!(await fsp.stat(cwd)).isDirectory()) throw new Error('dossier attendu');
    wss.handleUpgrade(req, socket, head, (ws) => {
      const cols = clamp(url.searchParams.get('cols'), 10, 400, 80);
      const rows = clamp(url.searchParams.get('rows'), 4, 200, 24);
      const kind = url.searchParams.get('kind') === 'claude' ? 'claude' : 'shell';
      const slot = /^[a-z0-9]{1,12}$/.exec(url.searchParams.get('chat'))?.[0] || 'a';
      const resume = UUID.exec(url.searchParams.get('resume'))?.[0];
      const id = kind === 'claude' ? `claude:${slot}:${cwd}` : `shell:${cwd}`;
      let term = terms.get(id);
      const reused = Boolean(term);
      try {
        if (!term && kind === 'claude' && [...terms.values()].filter((t) => t.feed && t.cwd === cwd).length >= MAX_CHATS) throw new Error('trop de conversations ouvertes');
        term ||= openTerm(id, kind, cwd, cols, rows, { login: kind === 'claude' && url.searchParams.has('login'), slot, resume });
      } catch (e) {
        console.error(e);
        ws.send(JSON.stringify({ data: `Impossible d'ouvrir le terminal : ${e.message}\r\n` }));
        return ws.close();
      }
      ws.token = tokenOf(req);
      ws.send(JSON.stringify({ id, login: term.login, data: term.history, feed: term.feed?.snapshot() }));
      term.clients.add(ws);
      if (reused) {
        // Un changement de taille force les programmes plein écran à se redessiner.
        term.proc.resize(cols, rows + 1);
        setTimeout(() => { if (terms.get(id) === term) resizeTerm(term, cols, rows, ws); }, 60);
      }
      ws.on('message', (raw) => {
        if (terms.get(id) !== term) return;
        let m;
        try { m = JSON.parse(raw); } catch { return; }
        if (typeof m?.input === 'string') term.proc.write(m.input);
        if (m?.feed) term.feed?.receive(m.feed, (feed) => ws.send(JSON.stringify({ feed }))).catch((e) => console.error(e));
        if (m?.cols) resizeTerm(term, clamp(m.cols, 10, 400, 80), clamp(m.rows, 4, 200, 24), ws);
      });
      ws.on('close', () => term.clients.delete(ws));
      ws.on('error', () => {});
    });
  } catch {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  }
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    for (const t of terms.values()) { t.feed?.close(); t.proc.kill(); }
    sites.closeAll();
    closeCheckers();
    process.exit(0);
  });
}

sites.proxy.on('error', (e) => console.error(`L'aperçu des sites est indisponible (port ${SITE_PORT}) : ${e.code}`));
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? (EN ? `Port ${PORT} is already in use: Naticod may already be running.` : `Le port ${PORT} est déjà utilisé : l'éditeur tourne peut-être déjà.`) : e);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  feeds.clean();
  sites.proxy.listen(SITE_PORT, HOST);
  console.log(`  ${EN ? 'Projects:' : 'Projets :'} ${ROOT}`);
  console.log(`  ${EN ? 'On this machine:' : 'Sur cette machine :'} http://localhost:${PORT}`);
  if (HOST === '0.0.0.0') {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`  Sur l'iPad : http://${a.address}:${PORT}`);
    }
    console.log('  Mode Wi-Fi non chiffré : uniquement sur ton réseau de confiance.');
  }
});
