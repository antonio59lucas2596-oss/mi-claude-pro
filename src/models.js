// Centro de modelos: lista firmada + huellas SHA-256 de Hugging Face. Todo es manual; nada se descarga solo.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { DATA, MODELS } = require('./paths');

const readText = (n) => { try { return fs.readFileSync(path.join(__dirname, n), 'utf8'); } catch { return ''; } };
let cfg = {};
try { cfg = JSON.parse(readText('config.json') || '{}'); } catch { cfg = {}; }
const PUB = readText('update-pubkey.pem');
const repo = String(cfg.repo || '');
const hasKey = PUB.includes('BEGIN PUBLIC KEY') && /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repo) && !repo.startsWith('TU_');
const META = path.join(DATA, 'models-installed.json');
let cache = [];

const valid = (e) => e && /^[\w.-]+$/.test(e.id) && /^[\w.-]+\/[\w.-]+$/.test(e.repo) && /^[\w.-]+\.gguf$/.test(e.file) &&
  typeof e.name === 'string' && typeof e.license === 'string' &&
  (typeof e.notes === 'string' || (e.notes && typeof e.notes.es === 'string' && typeof e.notes.en === 'string'));
const readMeta = () => { try { return JSON.parse(fs.readFileSync(META, 'utf8')); } catch { return {}; } };
const saveMeta = (m) => fs.writeFileSync(META, JSON.stringify(m));

async function catalog() {
  let list = require('./models.json').models, source = 'bundled';
  if (hasKey) {
    try {
      const base = `https://github.com/${repo}/releases/latest/download/`;
      const [a, b] = await Promise.all([fetch(base + 'models.json', { redirect: 'follow' }), fetch(base + 'models.json.sig', { redirect: 'follow' })]);
      if (a.ok && b.ok) {
        const bytes = Buffer.from(await a.arrayBuffer());
        if (crypto.verify(null, bytes, PUB, Buffer.from((await b.text()).trim(), 'base64'))) {
          list = JSON.parse(bytes.toString('utf8')).models; source = 'verified';
        }
      }
    } catch {}
  }
  cache = list.filter(valid);
  return { source, list: cache };
}

async function hfInfo(e) {
  let r;
  try { r = await fetch(`https://huggingface.co/api/models/${e.repo}/tree/main`, { signal: AbortSignal.timeout(20000) }); }
  catch { throw new Error('hf-error'); }
  if (!r.ok) throw new Error('hf-error');
  let list;
  try { list = await r.json(); } catch { throw new Error('hf-error'); }
  const f = Array.isArray(list) && list.find((x) => x.path === e.file);
  const sha = f && f.lfs && f.lfs.oid;
  if (!f || !/^[a-f0-9]{64}$/.test(sha || '')) throw new Error('hf-error');
  return { size: f.lfs.size || f.size, sha256: sha };
}

function hashFile(p) {
  return new Promise((ok, fail) => {
    const h = crypto.createHash('sha256'); const s = fs.createReadStream(p);
    s.on('data', (c) => h.update(c)); s.on('end', () => ok(h.digest('hex'))); s.on('error', fail);
  });
}

async function check() {
  const { source, list } = await catalog();
  const meta = readMeta();
  const items = await Promise.all(list.map(async (e) => {
    let info = null; try { info = await hfInfo(e); } catch {}
    const p = path.join(MODELS, e.file), has = fs.existsSync(p);
    let state;
    if (!has) state = info ? 'nuevo' : 'sin-conexion';
    else if (!info) state = 'instalado';
    else {
      if (!meta[e.file]) { meta[e.file] = { sha256: await hashFile(p) }; saveMeta(meta); }
      state = meta[e.file].sha256 === info.sha256 ? 'al-dia' : 'actualizacion';
    }
    return { ...e, size: info ? info.size : 0, state };
  }));
  return { source, ram: Math.round(os.totalmem() / 2 ** 30), items };
}

const KNOWN = new Set(['unknown-model', 'hf-error', 'download-failed', 'hash-mismatch']);

async function download(id, onProgress = () => {}) {
  if (!cache.length) await catalog();
  const e = cache.find((x) => x.id === id);
  if (!e) throw new Error('unknown-model');
  let tmp = null;
  try {
    const info = await hfInfo(e);
    const res = await fetch(`https://huggingface.co/${e.repo}/resolve/main/${e.file}`, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error('download-failed');
    const dest = path.join(MODELS, e.file);
    tmp = dest + '.part';
    const h = crypto.createHash('sha256');
    let got = 0, last = 0;
    const counter = new Transform({
      transform(chunk, _enc, cb) {
        h.update(chunk); got += chunk.length;
        if (Date.now() - last > 500) { last = Date.now(); onProgress(info.size ? got / info.size : 0); }
        cb(null, chunk);
      }
    });
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(tmp));
    if (h.digest('hex') !== info.sha256) throw new Error('hash-mismatch');
    fs.renameSync(tmp, dest);
    tmp = null;
    const meta = readMeta(); meta[e.file] = { sha256: info.sha256, id: e.id }; saveMeta(meta);
    onProgress(1);
  } catch (err) {
    if (tmp) { try { fs.unlinkSync(tmp); } catch { /* nada */ } }
    throw new Error(KNOWN.has(err.message) ? err.message : 'download-failed');
  }
}

module.exports = { check, download };
