// Motor de IA local: llama.cpp (llama-server) escuchando solo en 127.0.0.1
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const net = require('net');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { MODELS } = require('./paths');
const store = require('./store');

const MODEL_FILE = 'qwen2.5-3b-instruct-q4_k_m.gguf';
const MODEL_URL = 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/' + MODEL_FILE;
const SAFE = /^[\w.-]+\.gguf$/;

let proc = null, port = 0, starting = null, runModel = '';

function binPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'llama', 'llama-server.exe')
    : path.join(__dirname, '..', 'resources', 'llama', 'llama-server.exe');
}

function activeModel() {
  const s = store.getSettings();
  for (const f of [s.model, MODEL_FILE]) {
    if (f && SAFE.test(f) && fs.existsSync(path.join(MODELS, f))) return path.join(MODELS, f);
  }
  const any = fs.readdirSync(MODELS).find((f) => SAFE.test(f));
  return any ? path.join(MODELS, any) : path.join(MODELS, MODEL_FILE);
}
const activeName = () => path.basename(activeModel());

function status() {
  return { engine: fs.existsSync(binPath()), model: fs.existsSync(activeModel()), running: !!proc };
}

// Descarga del modelo inicial (primer arranque)
async function download(onProgress) {
  const dest = path.join(MODELS, MODEL_FILE);
  if (fs.existsSync(activeModel())) return;
  const res = await fetch(MODEL_URL, { redirect: 'follow' });
  if (!res.ok) throw new Error('No se pudo descargar el modelo (' + res.status + ')');
  const total = Number(res.headers.get('content-length')) || 0;
  const out = fs.createWriteStream(dest + '.part');
  let got = 0, last = 0;
  const src = Readable.fromWeb(res.body);
  src.on('data', (ch) => { got += ch.length; if (Date.now() - last > 500) { last = Date.now(); onProgress(total ? got / total : 0); } });
  await new Promise((ok, fail) => { src.pipe(out); out.on('finish', ok); out.on('error', fail); src.on('error', fail); });
  fs.renameSync(dest + '.part', dest);
  onProgress(1);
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
    if (!fs.existsSync(binPath())) throw new Error('Falta el motor llama.cpp en esta instalación');
    if (!fs.existsSync(mp)) throw new Error('Falta descargar el modelo de IA');
    port = await freePort();
    const me = spawn(binPath(), ['-m', mp, '--host', '127.0.0.1', '--port', String(port), '-c', '8192'], { windowsHide: true, stdio: 'ignore' });
    proc = me; runModel = mp;
    me.on('exit', () => { if (proc === me) proc = null; });
    for (let i = 0; i < 240; i++) {
      if (proc !== me) throw new Error('El motor de IA se cerró al arrancar');
      try { const r = await fetch(`http://127.0.0.1:${port}/health`); if (r.ok) return port; } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error('El motor de IA tardó demasiado en arrancar');
  })();
  try { return await starting; } finally { starting = null; }
}

async function chat(messages, onToken, signal) {
  const p = await start();
  const res = await fetch(`http://127.0.0.1:${p}/v1/chat/completions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, stream: true, temperature: 0.7 }), signal
  });
  if (!res.ok) throw new Error('Error del motor de IA (' + res.status + ')');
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
      try { const t = JSON.parse(d).choices?.[0]?.delta?.content; if (t) onToken(t); } catch {}
    }
  }
}

// Respuesta corta sin streaming (consultas de búsqueda, revisiones de la IA)
async function complete(messages, maxTokens = 200) {
  const p = await start();
  const res = await fetch(`http://127.0.0.1:${p}/v1/chat/completions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, stream: false, temperature: 0.3, max_tokens: maxTokens })
  });
  if (!res.ok) throw new Error('Error del motor de IA (' + res.status + ')');
  const j = await res.json();
  return String(j.choices?.[0]?.message?.content || '').trim();
}

module.exports = { status, download, chat, complete, stop, activeName, SAFE };
