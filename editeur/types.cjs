// Vérifie les types d'un fichier avec le TypeScript installé dans le projet. Processus séparé : il peut être lourd.
const fs = require('node:fs');
const path = require('node:path');

let ts;
try { ts = require(process.argv[2]); } catch { ts = null; }
const services = new Map(); // dossier du tsconfig -> service

function service(file, stop) {
  let config;
  for (let dir = path.dirname(file); dir.startsWith(stop); dir = path.dirname(dir)) {
    const c = path.join(dir, 'tsconfig.json');
    if (fs.existsSync(c)) { config = c; break; }
    if (dir === stop) break;
  }
  if (!config) return null;
  if (services.has(config)) return services.get(config);
  const dir = path.dirname(config);
  const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config || {}, ts.sys, dir);
  const names = new Set(parsed.fileNames);
  const typed = new Map(); // texte en cours de frappe
  const version = (f) => typed.get(f)?.version || String(ts.sys.getModifiedTime(f)?.getTime() || 0);
  const s = ts.createLanguageService({
    getScriptFileNames: () => [...names],
    getScriptVersion: version,
    getScriptSnapshot: (f) => {
      const text = typed.get(f)?.text ?? ts.sys.readFile(f);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => dir,
    getCompilationSettings: () => ({ ...parsed.options, noEmit: true, incremental: false, composite: false }),
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    fileExists: ts.sys.fileExists, readFile: ts.sys.readFile, readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists, getDirectories: ts.sys.getDirectories, realpath: ts.sys.realpath,
  });
  const out = { names, typed, s };
  services.set(config, out);
  return out;
}

let n = 0;
process.on('message', ({ id, file, text, stop }) => {
  let list = null;
  try {
    const p = ts?.createLanguageService && service(file, stop);
    if (p) {
      p.names.add(file);
      p.typed.clear();
      p.typed.set(file, { text, version: `t${++n}` });
      list = [...p.s.getSyntacticDiagnostics(file), ...p.s.getSemanticDiagnostics(file)].slice(0, 100).map((d) => {
        const at = d.file.getLineAndCharacterOfPosition(d.start);
        return { line: at.line + 1, col: at.character, length: d.length || 1, text: ts.flattenDiagnosticMessageText(d.messageText, '\n'), error: d.category === ts.DiagnosticCategory.Error };
      });
    }
  } catch { list = null; }
  process.send({ id, list });
});
process.on('disconnect', () => process.exit());
