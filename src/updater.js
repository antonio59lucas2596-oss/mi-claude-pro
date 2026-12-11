// Centro de Actualizaciones: avisa, pide permiso, verifica SHA-256 + firma Ed25519, hace copia y solo entonces instala.
// Devuelve códigos (no frases): la interfaz los traduce al idioma elegido.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { DATA, BACKUPS } = require('./paths');

function readText(name) {
  try { return fs.readFileSync(path.join(__dirname, name), 'utf8'); } catch { return ''; }
}
let cfg = {};
try { cfg = JSON.parse(readText('config.json') || '{}'); } catch { cfg = {}; }
const PUB = readText('update-pubkey.pem');
const hasKey = PUB.includes('BEGIN PUBLIC KEY');
const repo = String(cfg.repo || '');
const repoOk = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repo) && !repo.startsWith('TU_');

const SAFE_NAME = /^[A-Za-z0-9._-]+\.exe$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const MAX_BYTES = 1024 * 1024 * 1024;       // 1 GB
const KEEP_BACKUPS = 3;
const KNOWN = new Set(['update-in-progress', 'update-rejected', 'download-failed', 'verification-failed', 'backup-failed']);

let busy = false;

function newer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) > (y[i] || 0)) return true; if ((x[i] || 0) < (y[i] || 0)) return false; }
  return false;
}

async function check() {
  if (!hasKey) return { error: 'updates-disabled' };
  if (!repoOk) return { error: 'repo-not-configured' };
  let res;
  try {
    res = await fetch(`https://github.com/${repo}/releases/latest/download/latest.json`, { redirect: 'follow', signal: AbortSignal.timeout(15000) });
  } catch { return { error: 'check-failed' }; }
  if (!res.ok) return { error: 'check-failed', status: res.status };
  let j;
  try { j = await res.json(); } catch { return { error: 'invalid-info' }; }
  if (!j || typeof j.version !== 'string' || typeof j.file !== 'string' || typeof j.sha256 !== 'string' || typeof j.signature !== 'string' ||
      !VERSION.test(j.version) || !SAFE_NAME.test(j.file) || !/^[a-f0-9]{64}$/.test(j.sha256)) {
    return { error: 'invalid-info' };
  }
  if (!newer(j.version, app.getVersion())) return { upToDate: true };
  return { version: j.version, notes: String(j.notes || '').slice(0, 2000), file: j.file, sha256: j.sha256, signature: j.signature };
}

function pruneBackups() {
  try {
    const dirs = fs.readdirSync(BACKUPS, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => ({ p: path.join(BACKUPS, d.name), t: fs.statSync(path.join(BACKUPS, d.name)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    for (const d of dirs.slice(KEEP_BACKUPS)) fs.rmSync(d.p, { recursive: true, force: true });
  } catch { /* limpiar copias viejas nunca debe impedir actualizar */ }
}

function backup() {
  const dest = path.join(BACKUPS, 'v' + app.getVersion() + '-' + Date.now());
  fs.mkdirSync(dest, { recursive: true });
  for (const f of ['chats.enc', 'key.bin', 'settings.json']) {
    const s = path.join(DATA, f);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(dest, f));
  }
  pruneBackups();
  return dest;
}

// Se llama SOLO después de que la persona haya aceptado en pantalla.
async function install(info, onStatus = () => {}) {
  if (busy) throw new Error('update-in-progress');
  if (!hasKey || !repoOk || !info || typeof info.file !== 'string' || typeof info.version !== 'string' ||
      !SAFE_NAME.test(info.file) || !VERSION.test(info.version) || !/^[a-f0-9]{64}$/.test(String(info.sha256)) ||
      !newer(info.version, app.getVersion())) {
    throw new Error('update-rejected');
  }
  busy = true;
  let dir = null;
  try {
    onStatus('downloading');
    const url = `https://github.com/${repo}/releases/download/v${info.version}/${info.file}`;
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30 * 60 * 1000) });
    if (!res.ok || !res.body) throw new Error('download-failed');
    if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new Error('update-rejected');

    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-'));
    const tmp = path.join(dir, info.file);
    const hash = crypto.createHash('sha256');
    let total = 0;
    const counter = new Transform({
      transform(chunk, _enc, cb) {
        total += chunk.length;
        if (total > MAX_BYTES) return cb(new Error('update-rejected'));
        hash.update(chunk);
        cb(null, chunk);
      }
    });
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(tmp));

    onStatus('verifying');
    const digest = hash.digest('hex');
    let sigOk = false;
    try {
      sigOk = crypto.verify(null, Buffer.from(`${info.version}|${digest}`), PUB, Buffer.from(String(info.signature || ''), 'base64'));
    } catch { sigOk = false; }
    if (digest !== info.sha256 || !sigOk) throw new Error('verification-failed');

    onStatus('backup');
    try { backup(); } catch { throw new Error('backup-failed'); }

    onStatus('installing');
    spawn(tmp, [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 500);
  } catch (e) {
    if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* nada */ } }
    busy = false;
    if (KNOWN.has(e.message)) throw e;
    throw new Error(e.name === 'TimeoutError' || e.name === 'AbortError' ? 'download-failed' : 'install-failed');
  }
}

module.exports = { check, install };