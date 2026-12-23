// Historial cifrado con AES-256-GCM. La clave se protege con el sistema (DPAPI de Windows).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { safeStorage } = require('electron');
const { DATA } = require('./paths');

const KEYF = path.join(DATA, 'key.bin');
const FILE = path.join(DATA, 'chats.enc');
const SETTINGS = path.join(DATA, 'settings.json');
let key = null;

function getKey() {
  if (key) return key;
  if (!safeStorage.isEncryptionAvailable()) throw new Error('El cifrado del sistema no está disponible');
  if (fs.existsSync(KEYF)) {
    key = Buffer.from(safeStorage.decryptString(fs.readFileSync(KEYF)), 'hex');
  } else {
    key = crypto.randomBytes(32);
    fs.writeFileSync(KEYF, safeStorage.encryptString(key.toString('hex')));
  }
  return key;
}

function loadChats() {
  if (!fs.existsSync(FILE)) return [];
  try {
    const b = fs.readFileSync(FILE);
    const d = crypto.createDecipheriv('aes-256-gcm', getKey(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    const plain = Buffer.concat([d.update(b.subarray(28)), d.final()]);
    return JSON.parse(plain.toString('utf8'));
  } catch (e) {
    fs.renameSync(FILE, FILE + '.dañado-' + Date.now()); // nunca se pisa un archivo que no se pudo leer
    return [];
  }
}

function saveChats(data) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()]);
  const out = Buffer.concat([iv, c.getAuthTag(), ct]);
  fs.writeFileSync(FILE + '.tmp', out);
  fs.renameSync(FILE + '.tmp', FILE);
}

function getSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch { return { theme: 'dark', fontSize: 16 }; }
}
function setSettings(s) {
  const clean = {
    theme: s.theme === 'light' ? 'light' : 'dark',
    fontSize: Math.min(26, Math.max(12, Number(s.fontSize) || 16))
  };
  if (typeof s.model === 'string' && /^[\w.-]+\.gguf$/.test(s.model)) clean.model = s.model;
  if (s.language === 'es' || s.language === 'en') clean.language = s.language;   // sin idioma elegido = automático (el de Windows)
  if (typeof s.provider === 'string' && /^[a-z0-9-]{1,30}$/.test(s.provider)) clean.provider = s.provider;   // 'local' o el id de una conexión
  if (s.coord && typeof s.coord === 'object') {            // Coordinador: qué IA participan y cuál resume
    const okId = (x) => typeof x === 'string' && /^(local|[a-z0-9-]{1,30})$/.test(x);
    const members = Array.isArray(s.coord.members) ? [...new Set(s.coord.members.filter(okId))].slice(0, 4) : [];
    clean.coord = { members, judge: okId(s.coord.judge) ? s.coord.judge : 'local' };
  }
  fs.writeFileSync(SETTINGS, JSON.stringify(clean));
  return clean;
}

module.exports = { loadChats, saveChats, getSettings, setSettings };
