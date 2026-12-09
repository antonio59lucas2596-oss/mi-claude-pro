// Dictado por voz local con whisper.cpp (código abierto, funciona sin Internet)
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { MODELS } = require('./paths');

const MODEL_FILE = 'ggml-small-q5_1.bin';
const MODEL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/' + MODEL_FILE;
const MODEL_PATH = path.join(MODELS, MODEL_FILE);
const MAX_WAV = 24 * 1024 * 1024; // unos 12 minutos de audio

const binPath = () => app.isPackaged
  ? path.join(process.resourcesPath, 'whisper', 'whisper-cli.exe')
  : path.join(__dirname, '..', 'resources', 'whisper', 'whisper-cli.exe');

function status() { return { engine: fs.existsSync(binPath()), model: fs.existsSync(MODEL_PATH) }; }

async function download(onProgress) {
  if (fs.existsSync(MODEL_PATH)) return;
  const res = await fetch(MODEL_URL, { redirect: 'follow' });
  if (!res.ok) throw new Error('No se pudo descargar el modelo de voz (' + res.status + ')');
  const total = Number(res.headers.get('content-length')) || 0;
  const tmp = MODEL_PATH + '.part';
  const out = fs.createWriteStream(tmp);
  const src = Readable.fromWeb(res.body);
  let got = 0, last = 0;
  src.on('data', (c) => { got += c.length; if (Date.now() - last > 500) { last = Date.now(); onProgress(total ? got / total : 0); } });
  await new Promise((ok, fail) => { src.pipe(out); out.on('finish', ok); out.on('error', fail); src.on('error', fail); });
  fs.renameSync(tmp, MODEL_PATH);
  onProgress(1);
}

function transcribe(wav) {
  return new Promise((ok, fail) => {
    if (!wav || wav.length < 1000) return fail(new Error('No se grabó audio'));
    if (wav.length > MAX_WAV) return fail(new Error('La grabación es demasiado larga'));
    if (!status().engine || !status().model) return fail(new Error('Falta el motor o el modelo de voz'));
    const base = path.join(os.tmpdir(), 'mcp-voz-' + crypto.randomBytes(6).toString('hex'));
    fs.writeFileSync(base + '.wav', wav);
    const clean = () => { for (const e of ['.wav', '.txt']) try { fs.unlinkSync(base + e); } catch {} };
    const p = spawn(binPath(), ['-m', MODEL_PATH, '-l', 'es', '-nt', '-f', base + '.wav', '-otxt', '-of', base], { windowsHide: true, stdio: 'ignore' });
    const timer = setTimeout(() => p.kill(), 180000);
    p.on('error', (e) => { clearTimeout(timer); clean(); fail(e); });
    p.on('exit', (code) => {
      clearTimeout(timer);
      try { const t = fs.readFileSync(base + '.txt', 'utf8').trim(); clean(); code === 0 ? ok(t) : fail(new Error('Falló la transcripción')); }
      catch { clean(); fail(new Error('Falló la transcripción')); }
    });
  });
}

module.exports = { status, download, transcribe };
