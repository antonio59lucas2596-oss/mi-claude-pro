// Centro de modelos: lista firmada + huellas SHA-256 de Hugging Face. Todo es manual; nada se descarga solo.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { Readable } = require('stream');
const { DATA, MODELS } = require('./paths');

const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const PUB = fs.readFileSync(path.join(__dirname, 'update-pubkey.pem'), 'utf8');
const hasKey = PUB.includes('BEGIN PUBLIC KEY') && !cfg.repo.startsWith('TU_');
const META = path.join(DATA, 'models-installed.json');
let cache = [];

const valid = (e) => e && /^[\w.-]+$/.test(e.id) && /^[\w.-]+\/[\w.-]+$/.test(e.repo) && /^[\w.-]+\.gguf$/.test(e.file) &&
  typeof e.name === 'string' && typeof e.notes === 'string' && typeof e.license === 'string';
const readMeta = () => { try { return JSON.parse(fs.readFileSync(META, 'utf8')); } catch { return {}; } };
const saveMeta = (m) => fs.writeFileSync(META, JSON.stringify(m));

async function catalog() {
  let list = require('./models.json').models, source = 'incluida en la app';
  if (hasKey) {
    try {
      const base = `https://github.com/${cfg.repo}/releases/latest/download/`;
      const [a, b] = await Promise.all([fetch(base + 'models.json', { redirect: 'follow' }), fetch(base + 'models.json.sig', { redirect: 'follow' })]);
      if (a.ok && b.ok) {
        const bytes = Buffer.from(await a.arrayBuffer());
        if (crypto.verify(null, bytes, PUB, Buffer.from((await b.text()).trim(), 'base64'))) {
          list = JSON.parse(bytes.toString('utf8')).models; source = 'verificada con tu firma digital';
        }
      }
    } catch {}
  }
  cache = list.filter(valid);
  return { source, list: cache };
}

async function hfInfo(e) {
  const r = await fetch(`https://huggingface.co/api/models/${e.repo}/tree/main`, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('Hugging Face respondió ' + r.status);
  const f = (await r.json()).find((x) => x.path === e.file);
  const sha = f && f.lfs && f.lfs.oid;
  if (!f || !/^[a-f0-9]{64}$/.test(sha || '')) throw new Error('Sin huella para ' + e.file);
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

async function download(id, onProgress) {
  if (!cache.length) await catalog();
  const e = cache.find((x) => x.id === id);
  if (!e) throw new Error('Modelo desconocido');
  const info = await hfInfo(e);
  const res = await fetch(`https://huggingface.co/${e.repo}/resolve/main/${e.file}`, { redirect: 'follow' });
  if (!res.ok) throw new Error('No se pudo descargar (' + res.status + ')');
  const dest = path.join(MODELS, e.file), tmp = dest + '.part';
  const out = fs.createWriteStream(tmp), h = crypto.createHash('sha256');
  const src = Readable.fromWeb(res.body);
  let got = 0, last = 0;
  src.on('data', (c) => { h.update(c); got += c.length; if (Date.now() - last > 500) { last = Date.now(); onProgress(info.size ? got / info.size : 0); } });
  await new Promise((ok, fail) => { src.pipe(out); out.on('finish', ok); out.on('error', fail); src.on('error', fail); });
  if (h.digest('hex') !== info.sha256) { fs.unlinkSync(tmp); throw new Error('La huella SHA-256 no coincide: se borró la descarga.'); }
  fs.renameSync(tmp, dest);
  const meta = readMeta(); meta[e.file] = { sha256: info.sha256, id: e.id }; saveMeta(meta);
  onProgress(1);
}

module.exports = { check, download };
