// Le paquet npm de node-pty livre parfois spawn-helper sans le droit d'exécution (macOS).
import fs from 'node:fs';
const dir = new URL('../node_modules/node-pty/prebuilds/', import.meta.url);
if (fs.existsSync(dir)) for (const d of fs.readdirSync(dir)) {
  const f = new URL(`${d}/spawn-helper`, dir);
  if (fs.existsSync(f)) fs.chmodSync(f, 0o755);
}
