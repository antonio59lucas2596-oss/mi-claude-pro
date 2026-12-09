// Centro de Actualizaciones: avisa, pide permiso, verifica SHA-256 + firma Ed25519, hace copia y solo entonces instala.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { DATA, BACKUPS } = require('./paths');

const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const PUB = fs.readFileSync(path.join(__dirname, 'update-pubkey.pem'), 'utf8');
const hasKey = PUB.includes('BEGIN PUBLIC KEY');
const SAFE_NAME = /^[A-Za-z0-9._-]+\.exe$/;

function newer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) > (y[i] || 0)) return true; if ((x[i] || 0) < (y[i] || 0)) return false; }
  return false;
}

async function check() {
  if (!hasKey) return { error: 'Las actualizaciones están desactivadas: falta la clave pública de firma (npm run keys).' };
  if (cfg.repo.startsWith('TU_')) return { error: 'Falta configurar el repositorio de actualizaciones.' };
  const res = await fetch(`https://github.com/${cfg.repo}/releases/latest/download/latest.json`, { redirect: 'follow' });
  if (!res.ok) return { error: 'No se pudo consultar las actualizaciones (' + res.status + ')' };
  const j = await res.json();
  if (!/^\d+\.\d+\.\d+$/.test(j.version) || !SAFE_NAME.test(j.file) || !/^[a-f0-9]{64}$/.test(j.sha256)) {
    return { error: 'La información de la actualización no es válida.' };
  }
  if (!newer(j.version, app.getVersion())) return { upToDate: true };
  return { version: j.version, notes: String(j.notes || '').slice(0, 2000), file: j.file, sha256: j.sha256, signature: j.signature };
}

function backup() {
  const dest = path.join(BACKUPS, 'v' + app.getVersion() + '-' + Date.now());
  fs.mkdirSync(dest, { recursive: true });
  for (const f of ['chats.enc', 'key.bin', 'settings.json']) {
    const s = path.join(DATA, f);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(dest, f));
  }
  return dest;
}

// Se llama SOLO después de que la persona haya aceptado en pantalla.
async function install(info, onStatus) {
  if (!hasKey || !SAFE_NAME.test(info.file) || !/^\d+\.\d+\.\d+$/.test(info.version)) throw new Error('Actualización rechazada');
  onStatus('Descargando actualización…');
  const url = `https://github.com/${cfg.repo}/releases/download/v${info.version}/${info.file}`;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error('No se pudo descargar (' + res.status + ')');
  const tmp = path.join(os.tmpdir(), 'mcp-' + crypto.randomBytes(6).toString('hex') + '.exe');
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(tmp);
  const src = Readable.fromWeb(res.body);
  src.on('data', (c) => hash.update(c));
  await new Promise((ok, fail) => { src.pipe(out); out.on('finish', ok); out.on('error', fail); src.on('error', fail); });

  onStatus('Verificando huella y firma digital…');
  const digest = hash.digest('hex');
  const sigOk = crypto.verify(null, Buffer.from(`${info.version}|${digest}`), PUB, Buffer.from(info.signature || '', 'base64'));
  if (digest !== info.sha256 || !sigOk) { fs.unlinkSync(tmp); throw new Error('La verificación falló: la actualización NO se instaló.'); }

  onStatus('Haciendo copia de seguridad…');
  backup();
  onStatus('Instalando…');
  spawn(tmp, [], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.quit(), 500);
}

module.exports = { check, install };
