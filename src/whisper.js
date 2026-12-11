// Dictado por voz local con whisper.cpp (código abierto, funciona sin Internet)
// Devuelve códigos de error (no frases): la interfaz los traduce al idioma elegido.
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { MODELS } = require('./paths');
const store = require('./store');

const MODEL_REPO = 'ggerganov/whisper.cpp';
const MODEL_FILE = 'ggml-small-q5_1.bin';
const MODEL_URL = `https://huggingface.co/${MODEL_REPO}/resolve/main/${MODEL_FILE}`;
const MODEL_PATH = path.join(MODELS, MODEL_FILE);
const MAX_WAV = 24 * 1024 * 1024; // unos 12 minutos de audio
const IDLE_MS = 60000;
const KNOWN = new Set(['no-audio', 'audio-too-long', 'invalid-audio', 'voice-not-ready', 'busy', 'transcription-failed',
  'download-failed', 'download-in-progress', 'hash-mismatch', 'no-space', 'hf-error']);

let busy = false;
let downloading = false;

const binPath = () => app.isPackaged
  ? path.join(process.resourcesPath, 'whisper', 'whisper-cli.exe')
  : path.join(__dirname, '..', 'resources', 'whisper', 'whisper-cli.exe');

function status() { return { engine: fs.existsSync(binPath()), model: fs.existsSync(MODEL_PATH) }; }

// Idioma del dictado: el elegido en la app; si no hay, el de Windows
function lang() {
  const l = store.getSettings().language;
  if (l === 'es' || l === 'en') return l;
  return app.getLocale().toLowerCase().startsWith('es') ? 'es' : 'en';
}

async function hfInfo() {
  // Método 1: cabeceras que Hugging Face añade a los archivos grandes
  try {
    const r = await fetch(MODEL_URL, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(20000) });
    const sha = String(r.headers.get('x-linked-etag') || '').replace(/"/g, '').toLowerCase();
    if (/^[a-f0-9]{64}$/.test(sha)) return { size: Number(r.headers.get('x-linked-size')) || 0, sha256: sha };
  } catch { /* se prueba el otro método */ }
  // Método 2: lista de archivos del repositorio
  try {
    const r = await fetch(`https://huggingface.co/api/models/${MODEL_REPO}/tree/main`, { signal: AbortSignal.timeout(20000) });
    if (r.ok) {
      const f = (await r.json()).find((x) => x.path === MODEL_FILE);
      const sha = f && f.lfs && f.lfs.oid;
      if (/^[a-f0-9]{64}$/.test(sha || '')) return { size: f.lfs.size || f.size, sha256: sha };
    }
  } catch { /* nada */ }
  throw new Error('hf-error');
}

async function download(onProgress = () => {}) {
  if (fs.existsSync(MODEL_PATH)) return;
  if (downloading) throw new Error('download-in-progress');
  downloading = true;
  let tmp = null, timer = null;
  try {
    const info = await hfInfo();
    fs.mkdirSync(MODELS, { recursive: true });
    try {
      const st = fs.statfsSync(MODELS);
      if (info.size && st.bavail * st.bsize < info.size * 1.05) throw new Error('no-space');
    } catch (err) { if (err.message === 'no-space') throw err; }

    const ctrl = new AbortController();
    const touch = () => { clearTimeout(timer); timer = setTimeout(() => ctrl.abort(), IDLE_MS); };
    touch();

    const res = await fetch(MODEL_URL, { redirect: 'follow', signal: ctrl.signal });
    if (!res.ok || !res.body) throw new Error('download-failed');

    tmp = MODEL_PATH + '.part';
    const h = crypto.createHash('sha256');
    let got = 0, last = 0;
    const counter = new Transform({
      transform(chunk, _enc, cb) {
        touch();
        h.update(chunk); got += chunk.length;
        if (Date.now() - last > 500) { last = Date.now(); onProgress(info.size ? got / info.size : 0); }
        cb(null, chunk);
      }
    });
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(tmp), { signal: ctrl.signal });

    if (h.digest('hex') !== info.sha256) throw new Error('hash-mismatch');
    fs.renameSync(tmp, MODEL_PATH);
    tmp = null;
    onProgress(1);
  } catch (err) {
    if (tmp) { try { fs.unlinkSync(tmp); } catch { /* nada */ } }
    throw new Error(KNOWN.has(err.message) ? err.message : 'download-failed');
  } finally {
    clearTimeout(timer);
    downloading = false;
  }
}

function run(wavPath, outBase) {
  return new Promise((ok, fail) => {
    const p = spawn(binPath(),
      ['-m', MODEL_PATH, '-l', lang(), '-nt', '-f', wavPath, '-otxt', '-of', outBase],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    p.stderr.on('data', (c) => { log = (log + c).slice(-1500); });
    const timer = setTimeout(() => p.kill(), 180000);
    p.on('error', (e) => { clearTimeout(timer); console.error('whisper-cli:', e.message); fail(new Error('transcription-failed')); });
    p.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) return ok();
      console.error('whisper-cli terminó / exited with', code, '\n' + log.slice(-500));
      fail(new Error('transcription-failed'));
    });
  });
}

async function transcribe(wav) {
  if (!wav || wav.length < 1000) throw new Error('no-audio');
  if (wav.length > MAX_WAV) throw new Error('audio-too-long');
  if (wav.subarray(0, 4).toString('latin1') !== 'RIFF' || wav.subarray(8, 12).toString('latin1') !== 'WAVE') throw new Error('invalid-audio');
  const st = status();
  if (!st.engine || !st.model) throw new Error('voice-not-ready');
  if (busy) throw new Error('busy');
  busy = true;
  let dir = null;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-voz-'));
    const base = path.join(dir, 'audio');
    fs.writeFileSync(base + '.wav', wav);
    await run(base + '.wav', base);
    return fs.readFileSync(base + '.txt', 'utf8').trim();
  } catch (e) {
    throw new Error(KNOWN.has(e.message) ? e.message : 'transcription-failed');
  } finally {
    busy = false;
    if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* nada */ } }
  }
}

module.exports = { status, download, transcribe };