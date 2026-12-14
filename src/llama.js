// Motor de IA local: llama.cpp (llama-server) escuchando solo en 127.0.0.1, protegido con una clave aleatoria por sesión.
// Devuelve códigos de error (no frases): la interfaz los traduce al idioma elegido.
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { MODELS } = require('./paths');
const store = require('./store');

const MODEL_REPO = 'Qwen/Qwen2.5-3B-Instruct-GGUF';
const MODEL_FILE = 'qwen2.5-3b-instruct-q4_k_m.gguf';
const MODEL_URL = `https://huggingface.co/${MODEL_REPO}/resolve/main/${MODEL_FILE}`;
const SAFE = /^[\w.-]+\.gguf$/;

const BIG = os.totalmem() >= 10 * 2 ** 30;           // con 10 GB de RAM o más, la IA recuerda el doble
const CTX = BIG ? 16384 : 8192;                     // contexto del motor (tokens)
const MAX_CHARS = BIG ? 36000 : 18000;              // lo que cabe de entrada, dejando sitio a la respuesta
const docBudget = () => Math.max(8000, MAX_CHARS - 6000);   // texto de un documento que cabe entero
const IDLE_MS = 60000;
const ROLES = new Set(['system', 'user', 'assistant']);
const KNOWN = new Set(['engine-missing', 'model-missing', 'engine-crashed', 'engine-timeout', 'engine-error',
  'invalid-request', 'download-failed', 'download-in-progress', 'hash-mismatch', 'no-space', 'hf-error']);

let proc = null, port = 0, starting = null, runModel = '', apiKey = '', downloading = false;

const binPath = () => app.isPackaged
  ? path.join(process.resourcesPath, 'llama', 'llama-server.exe')
  : path.join(__dirname, '..', 'resources', 'llama', 'llama-server.exe');

function activeModel() {
  const s = store.getSettings();
  for (const f of [s.model, MODEL_FILE]) {
    if (f && SAFE.test(f) && fs.existsSync(path.join(MODELS, f))) return path.join(MODELS, f);
  }
  let any;
  try { any = fs.readdirSync(MODELS).find((f) => SAFE.test(f)); } catch { any = null; }
  return any ? path.join(MODELS, any) : path.join(MODELS, MODEL_FILE);
}
const activeName = () => path.basename(activeModel());

function status() {
  return { engine: fs.existsSync(binPath()), model: fs.existsSync(activeModel()), running: !!proc };
}

// Cabeceras para hablar con el motor: solo esta app conoce la clave de la sesión
const headers = () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey });

// Convierte cualquier fallo en un código; la parada que pide el usuario (AbortError) se conserva tal cual
function wrap(e) {
  if (e && e.name === 'AbortError') return e;
  if (e && KNOWN.has(e.message)) return e;
  if (e && e.name === 'TimeoutError') return new Error('engine-timeout');
  return new Error('engine-error');
}

// Deja solo mensajes válidos y recorta lo más antiguo si no cabe en el contexto (siempre se conserva el último)
function fit(messages) {
  const clean = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || !ROLES.has(m.role) || typeof m.content !== 'string' || !m.content.trim()) continue;
    clean.push({ role: m.role, content: m.content.slice(0, MAX_CHARS) });
  }
  if (!clean.length) throw new Error('invalid-request');
  const sys = clean[0].role === 'system' ? clean.shift() : null;
  let budget = MAX_CHARS - (sys ? sys.content.length : 0);
  const kept = [];
  for (let i = clean.length - 1; i >= 0; i--) {
    const len = clean[i].content.length;
    if (kept.length && len > budget) break;
    kept.unshift(clean[i]);
    budget -= len;
  }
  return sys ? [sys, ...kept] : kept;
}

// Descarga del modelo inicial (primer arranque), con comprobación de la huella SHA-256 de Hugging Face
async function hfInfo() {
  try {
    const r = await fetch(MODEL_URL, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(20000) });
    const sha = String(r.headers.get('x-linked-etag') || '').replace(/"/g, '').toLowerCase();
    if (/^[a-f0-9]{64}$/.test(sha)) return { size: Number(r.headers.get('x-linked-size')) || 0, sha256: sha };
  } catch { /* se prueba el otro método */ }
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
  if (fs.existsSync(activeModel())) return;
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

    const dest = path.join(MODELS, MODEL_FILE);
    tmp = dest + '.part';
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
    fs.renameSync(tmp, dest);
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

function freePort() {
  return new Promise((ok, fail) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); });
    s.on('error', fail);
  });
}

function stop() { if (proc) { proc.kill(); proc = null; } }

async function start() {
  const mp = activeModel();
  if (proc && runModel === mp) return port;
  if (proc) stop(); // se cambió de modelo
  if (starting) return starting;
  starting = (async () => {
    if (!fs.existsSync(binPath())) throw new Error('engine-missing');
    if (!fs.existsSync(mp)) throw new Error('model-missing');
    port = await freePort();
    apiKey = crypto.randomBytes(24).toString('hex');
    const me = spawn(binPath(),
      ['-m', mp, '--host', '127.0.0.1', '--port', String(port), '-c', String(CTX), '--api-key', apiKey],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    me.stderr.on('data', (c) => { log = (log + c).slice(-1500); });
    me.on('error', (e) => { console.error('llama-server:', e.message); });
    proc = me; runModel = mp;
    me.on('exit', (code) => {
      if (proc === me) { proc = null; console.error('llama-server terminó / exited with', code, '\n' + log.slice(-500)); }
    });
    for (let i = 0; i < 240; i++) {
      if (proc !== me) throw new Error('engine-crashed');
      try { const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) }); if (r.ok) return port; } catch { /* aún arrancando */ }
      await new Promise((r) => setTimeout(r, 500));
    }
    stop();
    throw new Error('engine-timeout');
  })();
  try { return await starting; } finally { starting = null; }
}

async function chat(messages, onToken, signal, opts = {}) {
  try {
    const body = fit(messages);
    const p = await start();
    const res = await fetch(`http://127.0.0.1:${p}/v1/chat/completions`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ messages: body, stream: true, temperature: opts.precise ? 0.2 : 0.7 }), signal
    });
    if (!res.ok || !res.body) throw new Error('engine-error');
    const dec = new TextDecoder();
    let buf = '';
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const d = line.slice(5).trim();
        if (d === '[DONE]') return;
        try { const t = JSON.parse(d).choices?.[0]?.delta?.content; if (t) onToken(t); } catch { /* línea incompleta */ }
      }
    }
  } catch (e) { throw wrap(e); }
}

// Respuesta corta sin streaming (consultas de búsqueda, revisiones de la IA)
async function complete(messages, maxTokens = 200, opts = {}) {
  try {
    const body = fit(messages);
    const p = await start();
    const timeout = AbortSignal.timeout(Math.min(600000, Math.max(5000, Number(opts.timeoutMs) || 60000)));
    const res = await fetch(`http://127.0.0.1:${p}/v1/chat/completions`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ messages: body, stream: false, temperature: 0.3, max_tokens: maxTokens }),
      signal: opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout
    });
    if (!res.ok) throw new Error('engine-error');
    const j = await res.json();
    return String(j.choices?.[0]?.message?.content || '').trim();
  } catch (e) { throw wrap(e); }
}

module.exports = { status, download, chat, complete, stop, activeName, docBudget, SAFE };
