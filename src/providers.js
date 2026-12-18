// Conexiones con otras IA: locales (Ollama, LM Studio) y en la nube con TU propia clave (ChatGPT, Claude, Gemini…).
// - Las claves se guardan cifradas (Windows DPAPI vía safeStorage) y NUNCA se envían a la pantalla.
// - Solo se habla con el servicio que eliges, y la pantalla pide tu permiso antes de usar uno de la nube.
// Devuelve códigos de error (no frases): la interfaz los traduce al idioma elegido.
const { safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const { DATA } = require('./paths');

const FILE = path.join(DATA, 'providers.json');
const MODEL = /^[\w.:/@+-]{1,120}$/;
const MAX_CHARS_CLOUD = 120000;              // lo que se envía como máximo a un servicio
const KNOWN = new Set(['provider-unknown', 'provider-not-ready', 'provider-no-key', 'provider-bad-url', 'provider-bad-model', 'provider-auth',
  'provider-not-found', 'provider-rate', 'provider-unreachable', 'provider-timeout', 'provider-error', 'invalid-request']);

// Selección corta, solo lo mejor: Claude, Gemini, ChatGPT, Grok y la opción local (Ollama).
// «Otra compatible» sirve para LM Studio, DeepSeek, Groq, OpenRouter… sin llenar la pantalla.
// Los modelos de cada servicio cambian con el tiempo: «hint» es solo una sugerencia; la lista real se pide al servicio.
const CATALOG = [
  { id: 'anthropic', name: 'Claude (Anthropic)', kind: 'anthropic', base: 'https://api.anthropic.com/v1', needsKey: true, hint: 'claude-sonnet-5-5' },
  { id: 'gemini', name: 'Gemini (Google)', kind: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true, hint: '' },
  { id: 'openai', name: 'ChatGPT (OpenAI)', kind: 'openai', base: 'https://api.openai.com/v1', needsKey: true, hint: '' },
  { id: 'xai', name: 'Grok (xAI)', kind: 'openai', base: 'https://api.x.ai/v1', needsKey: true, hint: '' },
  { id: 'ollama', name: 'Ollama (local, gratis)', kind: 'openai', local: true, base: 'http://127.0.0.1:11434/v1', needsKey: false, hint: '' },
  { id: 'custom', name: 'Otra compatible con OpenAI', kind: 'openai', custom: true, base: '', needsKey: false, hint: '' }
];
const byId = (id) => CATALOG.find((p) => p.id === id);
const fail = (code, detail) => { const e = new Error(code); if (detail) e.detail = String(detail).slice(0, 160); return e; };

// Direcciones permitidas: https en cualquier sitio; http solo en este PC o en tu red local
function hostKind(u) {
  try {
    const x = new URL(u);
    if (x.username || x.password || !/^https?:$/.test(x.protocol)) return null;
    const h = x.hostname.replace(/^\[|\]$/g, '');
    const lan = h === 'localhost' || h === '::1' || /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
    if (x.protocol === 'http:') return lan ? 'lan' : null;
    return lan ? 'lan' : 'internet';
  } catch { return null; }
}

const limits = { first: 0, idle: 0 };              // solo para las pruebas
let conf = null;
const memKeys = new Map();                   // claves de esta sesión (si el sistema no puede cifrar)
function load() {
  if (conf) return conf;
  try { conf = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { conf = {}; }
  if (!conf || typeof conf !== 'object' || Array.isArray(conf)) conf = {};
  return conf;
}
function persist() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(conf), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}
function secret(id) {
  if (memKeys.has(id)) return memKeys.get(id);
  const k = load()[id] && load()[id].key;
  if (!k) return '';
  try { return safeStorage.decryptString(Buffer.from(k, 'base64')); } catch { return ''; }
}
const baseOf = (p) => String((load()[p.id] && load()[p.id].base) || p.base || '').replace(/\/+$/, '');
const modelOf = (p) => String((load()[p.id] && load()[p.id].model) || '');

function view(p) {
  const base = baseOf(p), model = modelOf(p), hasKey = !!secret(p.id);
  const kind = hostKind(base);
  return { id: p.id, name: p.name, kind: p.kind, local: !!p.local, custom: !!p.custom, base, model, hint: p.hint, needsKey: p.needsKey, hasKey,
    cloud: kind === 'internet', ready: !!(model && kind && (!p.needsKey || hasKey)) };
}
const list = () => CATALOG.map(view);

function save(id, data = {}) {
  const p = byId(String(id));
  if (!p) throw fail('provider-unknown');
  const c = load(); const cur = { ...(c[p.id] || {}) };
  let sessionOnly = false;
  if (data.model !== undefined) {
    const m = String(data.model).trim();
    if (m && !MODEL.test(m)) throw fail('provider-bad-model');
    cur.model = m;
  }
  if (data.base !== undefined && (p.local || p.custom)) {
    const b = String(data.base).trim().replace(/\/+$/, '');
    if (b && !hostKind(b)) throw fail('provider-bad-url');
    cur.base = b;
  }
  if (data.key !== undefined) {
    const k = String(data.key).trim();
    if (!k) { delete cur.key; memKeys.delete(p.id); }
    else {
      if (k.length > 500 || /\s/.test(k)) throw fail('invalid-request');
      let enc = false;
      try { enc = safeStorage.isEncryptionAvailable(); } catch { enc = false; }
      if (enc) { cur.key = safeStorage.encryptString(k).toString('base64'); memKeys.delete(p.id); }
      else { memKeys.set(p.id, k); delete cur.key; sessionOnly = true; }   // sin cifrado del sistema: solo en memoria, hasta cerrar la app
    }
  }
  c[p.id] = cur;
  persist();
  return { ...view(p), sessionOnly };
}

const isCloud = (id) => { const p = byId(String(id)); return !!p && view(p).cloud; };
const docBudget = (id) => (isCloud(id) ? 100000 : 24000);

// ---------- peticiones ----------
function trim(messages) {
  const clean = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || !['system', 'user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || !m.content.trim()) continue;
    clean.push({ role: m.role, content: m.content.slice(0, MAX_CHARS_CLOUD) });
  }
  if (!clean.length) throw fail('invalid-request');
  const sys = clean[0].role === 'system' ? clean.shift() : null;
  let budget = MAX_CHARS_CLOUD - (sys ? sys.content.length : 0); const kept = [];
  for (let i = clean.length - 1; i >= 0; i--) { if (kept.length && clean[i].content.length > budget) break; kept.unshift(clean[i]); budget -= clean[i].content.length; }
  return sys ? [sys, ...kept] : kept;
}

function ready(id) {
  const p = byId(String(id));
  if (!p) throw fail('provider-unknown');
  const v = view(p);
  if (!hostKind(v.base)) throw fail('provider-bad-url');
  if (p.needsKey && !v.hasKey) throw fail('provider-no-key');
  if (!v.model) throw fail('provider-not-ready');
  return { p, v };
}

function headers(p) {
  const k = secret(p.id);
  if (p.kind === 'anthropic') return { 'Content-Type': 'application/json', 'x-api-key': k, 'anthropic-version': '2023-06-01' };
  return k ? { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k } : { 'Content-Type': 'application/json' };
}

// fetch con límites de tiempo (primera respuesta y silencios) y con la parada del usuario
async function request(p, method, urlPath, body, signal, wantStream) {
  const v = view(p), first = limits.first || (v.local || !v.cloud ? 300000 : 90000), idle = limits.idle || (v.local || !v.cloud ? 180000 : 60000);
  const ctrl = new AbortController(); let timer = null, timedOut = false;
  const arm = (ms) => { clearTimeout(timer); timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, ms); };
  const onAbort = () => ctrl.abort();
  if (signal) { if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' }); signal.addEventListener('abort', onAbort, { once: true }); }
  arm(first);
  let res;
  try {
    res = await fetch(v.base + urlPath, { method, headers: headers(p), body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
  } catch {
    clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort);
    if (signal && signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    throw fail(timedOut ? 'provider-timeout' : 'provider-unreachable');
  }
  const done = () => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); };
  if (!res.ok) {
    let msg = '';
    try { const j = JSON.parse((await res.text()).slice(0, 4000)); msg = (j.error && (j.error.message || j.error)) || j.message || ''; } catch { /* sin detalle */ }
    done();
    const s = res.status;
    throw fail(s === 401 || s === 403 ? 'provider-auth' : s === 404 ? 'provider-not-found' : s === 429 ? 'provider-rate' : 'provider-error', (s === 401 || s === 403 || s === 404 || s === 429 ? '' : 'HTTP ' + s + ' ') + (typeof msg === 'string' ? msg : JSON.stringify(msg)));
  }
  return { res, arm: () => arm(idle), done, signal, timedOutRef: () => timedOut, wantStream };
}

// Lee un flujo SSE y entrega cada «data:» ya convertido a objeto
async function readSSE(r, onData) {
  const dec = new TextDecoder(); let buf = '';
  try {
    for await (const chunk of r.res.body) {
      r.arm();
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const d = line.slice(5).trim();
        if (d === '[DONE]') return;
        let j; try { j = JSON.parse(d); } catch { continue; }
        onData(j);
      }
    }
  } catch (e) {
    if (e && KNOWN.has(e.message)) throw e;
    if (r.signal && r.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    throw fail(r.timedOutRef() ? 'provider-timeout' : 'provider-unreachable');
  } finally { r.done(); }
}

function anthropicBody(messages, max, stream, precise) {
  const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns = [];
  for (const m of messages.filter((x) => x.role !== 'system')) {
    if (turns.length && turns[turns.length - 1].role === m.role) turns[turns.length - 1].content += '\n\n' + m.content;
    else turns.push({ role: m.role, content: m.content });
  }
  if (!turns.length || turns[0].role !== 'user') turns.unshift({ role: 'user', content: '(…)' });
  const b = { max_tokens: max, messages: turns, stream, temperature: precise ? 0.2 : 0.7 };
  if (sys) b.system = sys;
  return b;
}

async function chat(id, messages, onToken, signal, opts = {}) {
  const { p, v } = ready(id);
  const msgs = trim(messages);
  try {
    if (p.kind === 'anthropic') {
      const r = await request(p, 'POST', '/messages', { model: v.model, ...anthropicBody(msgs, 4096, true, opts.precise) }, signal, true);
      await readSSE(r, (j) => {
        if (j.type === 'content_block_delta' && j.delta && j.delta.type === 'text_delta' && j.delta.text) onToken(j.delta.text);
        else if (j.type === 'error') throw fail('provider-error', j.error && j.error.message);
      });
    } else {
      const r = await request(p, 'POST', '/chat/completions', { model: v.model, messages: msgs, stream: true, temperature: opts.precise ? 0.2 : 0.7 }, signal, true);
      await readSSE(r, (j) => {
        if (j.error) throw fail('provider-error', j.error.message || j.error);
        const t = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
        if (t) onToken(t);
      });
    }
  } catch (e) { throw KNOWN.has(e.message) || e.name === 'AbortError' ? e : fail('provider-error', e.message); }
}

async function complete(id, messages, maxTokens = 200, opts = {}) {
  const { p, v } = ready(id);
  const msgs = trim(messages);
  const signal = opts.signal;
  try {
    if (p.kind === 'anthropic') {
      const r = await request(p, 'POST', '/messages', { model: v.model, ...anthropicBody(msgs, Math.max(16, Math.min(4096, maxTokens)), false, true) }, signal, false);
      const j = await r.res.json(); r.done();
      return (j.content || []).filter((x) => x.type === 'text').map((x) => x.text).join('').trim();
    }
    const r = await request(p, 'POST', '/chat/completions', { model: v.model, messages: msgs, stream: false, temperature: 0.3, max_tokens: maxTokens }, signal, false);
    const j = await r.res.json(); r.done();
    return String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '').trim();
  } catch (e) { throw KNOWN.has(e.message) || e.name === 'AbortError' ? e : fail('provider-error', e.message); }
}

async function models(id) {
  const p = byId(String(id));
  if (!p) throw fail('provider-unknown');
  if (p.needsKey && !secret(p.id)) throw fail('provider-no-key');
  if (!hostKind(baseOf(p))) throw fail('provider-bad-url');
  const r = await request(p, 'GET', '/models', null, null, false);
  let j; try { j = await r.res.json(); } catch { j = {}; } finally { r.done(); }
  const arr = Array.isArray(j.data) ? j.data : Array.isArray(j.models) ? j.models : [];
  return arr.map((x) => String(x.id || x.name || '').replace(/^models\//, '')).filter((x) => MODEL.test(x)).sort().slice(0, 300);
}

// Prueba de conexión: comprueba la dirección, la clave y el modelo con una petición mínima
async function test(id) {
  const t0 = Date.now();
  ready(id);
  let n = null;
  try { n = (await models(id)).length; } catch (e) { if (e.message !== 'provider-not-found') throw e; }   // algunos servidores no listan modelos
  await complete(id, [{ role: 'user', content: 'Responde solo: ok' }], 8);
  return { ok: true, ms: Date.now() - t0, models: n };
}

module.exports = { CATALOG, list, save, isCloud, docBudget, chat, complete, models, test, hostKind, limits, trim };
