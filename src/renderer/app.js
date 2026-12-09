const $ = (id) => document.getElementById(id);
let chats = [], cur = null, busy = false, speakOn = false, settings = { theme: 'dark', fontSize: 16 };
const SYSTEM = { role: 'system', content: 'Eres Mi Claude PRO, un asistente útil y claro. Responde siempre en español, salvo que la persona pida otro idioma.' };

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const save = () => api.saveChats(chats);

function applySettings() {
  document.body.classList.toggle('light', settings.theme === 'light');
  document.body.style.setProperty('--fs', settings.fontSize + 'px');
}

function renderList() {
  const l = $('list'); l.textContent = '';
  for (const c of chats) {
    const d = document.createElement('div');
    d.className = 'item' + (c === cur ? ' on' : '');
    d.textContent = c.title;
    d.onclick = () => { cur = c; renderList(); renderMsgs(); };
    d.oncontextmenu = (e) => { e.preventDefault(); if (confirm('¿Borrar esta conversación?')) { chats = chats.filter((x) => x !== c); cur = chats[0] || null; save(); renderList(); renderMsgs(); } };
    l.appendChild(d);
  }
}

function bubble(role, text) {
  const d = document.createElement('div');
  d.className = 'm ' + role; d.textContent = text;
  $('msgs').appendChild(d); $('msgs').scrollTop = 1e9;
  return d;
}
function renderMsgs() {
  $('msgs').textContent = '';
  if (!cur) return;
  for (const m of cur.messages) bubble(m.role, m.content);
}

function newChat() { cur = { id: uid(), title: 'Nueva conversación', messages: [] }; chats.unshift(cur); renderList(); renderMsgs(); }

async function ensureAI() {
  const s = await api.aiStatus();
  if (!s.engine) { bubble('assistant', '⚠ Falta el motor llama.cpp en esta instalación.'); return false; }
  if (!s.model) {
    const b = bubble('assistant', 'Descargando el modelo de IA (una sola vez, unos 2 GB)… 0 %');
    api.onProgress((p) => { b.textContent = 'Descargando el modelo de IA (una sola vez, unos 2 GB)… ' + Math.round(p * 100) + ' %'; });
    const r = await api.aiDownload();
    if (!r.ok) { b.textContent = '⚠ ' + r.error; return false; }
    b.textContent = 'Modelo listo.';
  }
  return true;
}

// ---------- Ventana de permiso: nada sale a Internet sin que la persona acepte ----------
const mk = (tag, cls, txt, fn) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; if (fn) e.onclick = fn; return e; };
let webMode = false;

function ask(title, lines, opt = {}) {
  return new Promise((res) => {
    $('mt').textContent = title; $('mb').textContent = ''; $('mf').textContent = '';
    for (const l of lines) $('mb').appendChild(mk('p', '', l));
    let inp = null;
    if (opt.edit != null) { inp = mk('input', 'q'); inp.type = 'text'; inp.value = opt.edit; $('mb').appendChild(inp); }
    const done = (ok) => { $('modal').hidden = true; res({ ok, text: inp ? inp.value.trim() : '' }); };
    $('mf').append(mk('button', 'btn', opt.yes || 'Permitir', () => done(true)), mk('button', 'ghost', opt.no || 'No', () => done(false)));
    $('modal').hidden = false;
  });
}

async function webStep(text) {
  const b = bubble('assistant', '🌐 La IA prepara la búsqueda…');
  let q = text.slice(0, 120);
  const c = await api.complete([
    { role: 'system', content: 'Convierte la pregunta en una consulta corta de búsqueda web (máximo 8 palabras). Responde SOLO con la consulta, sin comillas ni explicaciones.' },
    { role: 'user', content: text }], 40);
  if (c.ok && c.text) q = c.text.replace(/["\n]/g, ' ').trim().slice(0, 120) || q;
  const a = await ask('La IA quiere buscar en Internet', ['Se enviará SOLO esta consulta a DuckDuckGo (html.duckduckgo.com). No se envía tu conversación. Puedes corregirla:'], { edit: q, yes: 'Buscar', no: 'Cancelar' });
  if (!a.ok || !a.text) { b.textContent = '🌐 Búsqueda cancelada. Respondo sin Internet.'; return { ctx: '', sources: '' }; }
  b.textContent = '🌐 Buscando «' + a.text + '»…';
  const r = await api.webSearch(a.text);
  if (!r.ok) { b.textContent = '⚠ ' + r.error + ' Respondo sin Internet.'; return { ctx: '', sources: '' }; }
  b.textContent = '🌐 Resultados de «' + a.text + '»:\n' + r.results.map((x, i) => `[${i + 1}] ${x.title}\n    ${x.url}`).join('\n');
  const ctx = 'Resultados de una búsqueda web (solo fragmentos, pueden ser incompletos o inexactos). Úsalos si ayudan y cita con [1], [2]… Si no bastan, dilo claramente.\n' +
    r.results.map((x, i) => `[${i + 1}] ${x.title}: ${x.snippet}`).join('\n');
  return { ctx, sources: '\n\nFuentes:\n' + r.results.map((x, i) => `[${i + 1}] ${x.url}`).join('\n') };
}

async function send() {
  const text = $('input').value.trim();
  if (!text || busy) return;
  busy = true; $('send').disabled = true;
  const fin = () => { busy = false; $('send').disabled = false; };
  if (!cur) newChat();
  $('input').value = '';
  cur.messages.push({ role: 'user', content: text });
  if (cur.messages.length === 1) cur.title = text.slice(0, 40);
  bubble('user', text); renderList();
  if (!(await ensureAI())) return fin();
  let web = { ctx: '', sources: '' };
  if (webMode) web = await webStep(text);
  const sys = { role: 'system', content: SYSTEM.content + (web.ctx ? '\n\n' + web.ctx : '') };
  const out = bubble('assistant', '…'); let acc = '';
  window.__tok = (t) => { acc += t; out.textContent = acc; $('msgs').scrollTop = 1e9; };
  const r = await api.chat([sys, ...cur.messages.slice(-20)]);
  if (r.error) acc += (acc ? '\n\n' : '') + '⚠ ' + r.error;
  if (acc && web.sources) acc += web.sources;
  out.textContent = acc || '(sin respuesta)';
  cur.messages.push({ role: 'assistant', content: acc });
  await save();
  if (speakOn && acc) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(acc); u.lang = 'es-ES'; speechSynthesis.speak(u); }
  fin();
}

// ---------- Actualizaciones de la app: preguntar, revisar con la IA, instalar a mano ----------
function showBanner(u) {
  const b = $('banner'); b.hidden = false; b.textContent = '';
  const t = mk('span', '', 'Hay una versión nueva: ' + u.version + (u.notes ? ' — ' + u.notes : ''));
  const rev = mk('button', 'ghost', 'Que la IA lo revise', async () => {
    rev.disabled = true; t.textContent = 'La IA está revisando la actualización…';
    if (!(await ensureAI())) { rev.disabled = false; return; }
    const r = await api.complete([
      { role: 'system', content: 'Eres un asesor de seguridad y utilidad. En español y en máximo 4 frases, resume qué cambia esta actualización y si hay algo que vigilar antes de instalarla. Si no hay datos suficientes, dilo.' },
      { role: 'user', content: 'Versión nueva: ' + u.version + '. Notas: ' + (u.notes || '(sin notas)') }], 220);
    t.textContent = 'Revisión de la IA: ' + (r.ok ? r.text : r.error) + '  (La instalación sigue siendo decisión tuya.)'; rev.disabled = false;
  });
  const yes = mk('button', 'btn', 'Instalar', async () => {
    yes.disabled = true;
    const r = await api.installUpdate(u);
    if (!r.ok) { t.textContent = '⚠ ' + r.error; yes.disabled = false; }
  });
  b.append(t, rev, yes, mk('button', 'ghost', 'Ahora no', () => { b.hidden = true; }));
}

async function checkApp() {
  const b = $('banner'); b.hidden = false; b.textContent = 'Buscando…';
  const r = await api.checkUpdates();
  if (r.version) showBanner(r);
  else { b.textContent = r.error || 'Ya tienes la última versión.'; setTimeout(() => { b.hidden = true; }, 6000); }
}

function askUpdateOnStart() {
  const b = $('banner'); b.hidden = false; b.textContent = '';
  b.append(mk('span', '', '¿Buscar actualizaciones de la app? Se conectará a github.com y no envía datos tuyos.'),
    mk('button', 'btn', 'Buscar ahora', checkApp), mk('button', 'ghost', 'Más tarde', () => { b.hidden = true; }));
}

// ---------- Modelos de IA: buscar, que la IA revise, descargar y usar (todo manual) ----------
const gb = (n) => (n / 2 ** 30).toFixed(1) + ' GB';
const STATE = { nuevo: 'No instalado', 'al-dia': 'Instalado y al día', actualizacion: 'Hay una versión nueva', instalado: 'Instalado (no se pudo comprobar)', 'sin-conexion': 'No disponible ahora' };

function renderModels(r) {
  const body = $('mb'); body.textContent = '';
  body.appendChild(mk('p', '', 'Lista ' + r.source + ' · Memoria RAM de tu PC: ' + r.ram + ' GB'));
  for (const it of r.items) {
    const row = mk('div', 'row');
    row.appendChild(mk('strong', '', it.name + (it.file === r.active ? '  — EN USO' : '')));
    row.appendChild(mk('p', '', (it.size ? gb(it.size) + ' · ' : '') + STATE[it.state] + ' · Licencia: ' + it.license));
    row.appendChild(mk('p', '', it.notes));
    const acts = mk('div', 'acts'), msg = mk('div', 'rev');
    acts.appendChild(mk('button', 'ghost', 'Que la IA lo revise', async () => {
      msg.textContent = 'La IA está revisando…';
      if (!(await ensureAI())) { msg.textContent = 'No se pudo arrancar la IA.'; return; }
      const c = await api.complete([
        { role: 'system', content: 'Eres un asesor técnico. En español y en máximo 4 frases, di si este modelo conviene para este PC y por qué. Sé honesto con las dudas; no inventes datos que no se te dan.' },
        { role: 'user', content: `Modelo: ${it.name}. Tamaño: ${it.size ? gb(it.size) : 'desconocido'}. Estado: ${STATE[it.state]}. Licencia: ${it.license}. Notas: ${it.notes}. RAM del PC: ${r.ram} GB.` }], 220);
      msg.textContent = c.ok ? c.text : '⚠ ' + c.error;
    }));
    if (it.state === 'nuevo' || it.state === 'actualizacion') {
      acts.appendChild(mk('button', 'btn', it.state === 'nuevo' ? 'Descargar' : 'Actualizar', async () => {
        if (!confirm(`Se descargarán ${gb(it.size)} desde huggingface.co (${it.repo}) y se verificará su huella SHA-256. ¿Continuar?`)) return;
        window.__mp = (p) => { msg.textContent = 'Descargando… ' + Math.round(p * 100) + ' %'; };
        const d = await api.modelsDownload(it.id);
        if (d.ok) renderModels(await api.modelsCheck()); else msg.textContent = '⚠ ' + d.error;
      }));
    }
    if (['al-dia', 'actualizacion', 'instalado'].includes(it.state) && it.file !== r.active) {
      acts.appendChild(mk('button', 'btn', 'Usar este modelo', async () => { await api.modelsUse(it.file); renderModels(await api.modelsCheck()); }));
    }
    row.append(acts, msg); body.appendChild(row);
  }
}

async function openModels() {
  const a = await ask('Buscar modelos de IA', ['Se conectará a github.com (lista de modelos firmada) y a huggingface.co (tamaño y huella de cada archivo). No se envía ningún dato tuyo.'], { yes: 'Buscar', no: 'Cancelar' });
  if (!a.ok) return;
  $('mt').textContent = 'Modelos de IA'; $('mb').textContent = 'Consultando…'; $('mf').textContent = '';
  $('mf').appendChild(mk('button', 'ghost', 'Cerrar', () => { $('modal').hidden = true; }));
  $('modal').hidden = false;
  const r = await api.modelsCheck();
  if (r.ok) renderModels(r); else $('mb').textContent = '⚠ ' + r.error;
}


async function init() {
  settings = await api.getSettings(); applySettings();
  chats = await api.loadChats(); cur = chats[0] || null;
  renderList(); renderMsgs();
  api.onToken((t) => window.__tok && window.__tok(t));
  api.onModelProgress((p) => window.__mp && window.__mp(p));
  api.onUpdateAvailable(showBanner);
  api.onUpdateStatus((s) => { const b = $('banner'); b.hidden = false; b.textContent = s; });
  $('new').onclick = newChat;
  $('send').onclick = send;
  $('input').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  $('theme').onclick = async () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; settings = await api.setSettings(settings); applySettings(); };
  $('bigger').onclick = async () => { settings.fontSize += 1; settings = await api.setSettings(settings); applySettings(); };
  $('smaller').onclick = async () => { settings.fontSize -= 1; settings = await api.setSettings(settings); applySettings(); };
  $('speak').onclick = () => { speakOn = !speakOn; $('speak').textContent = speakOn ? '🔊' : '🔈'; if (!speakOn) speechSynthesis.cancel(); };
  $('mic').onclick = toggleMic;
  $('attach').onclick = () => $('file').click();
  $('file').onchange = () => {
    const f = $('file').files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { $('input').value = 'Archivo «' + f.name + '»:\n' + String(r.result).slice(0, 16000) + '\n\n' + $('input').value; };
    r.readAsText(f); $('file').value = '';
  };
  $('upd').onclick = checkApp;
  $('models').onclick = openModels;
  $('web').onclick = () => { webMode = !webMode; $('web').classList.toggle('on', webMode); $('web').textContent = webMode ? '🌐 SÍ' : '🌐'; };
  askUpdateOnStart();
}

// ---------- Dictado por voz (whisper.cpp local) ----------
let rec = null, chunks = [], stream = null;
let micBusy = false;

async function toWav16k(blob) {
  const ctx = new AudioContext();
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();
  const len = Math.ceil(buf.duration * 16000);
  const off = new OfflineAudioContext(1, len, 16000);
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, 16000, true); out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return out.buffer;
}

async function toggleMic() {
  const btn = $('mic');
  if (micBusy) return;
  if (rec) { rec.stop(); return; } // segunda pulsación: termina y transcribe
  const st = await api.voiceStatus();
  if (!st.engine) { bubble('assistant', '⚠ Falta el motor de voz whisper.cpp en esta instalación.'); return; }
  if (!st.model) {
    const b = bubble('assistant', 'Descargando el modelo de voz (una sola vez, unos 180 MB)… 0 %');
    api.onVoiceProgress((p) => { b.textContent = 'Descargando el modelo de voz (una sola vez, unos 180 MB)… ' + Math.round(p * 100) + ' %'; });
    const r = await api.voiceDownload();
    b.textContent = r.ok ? 'Modelo de voz listo. Pulsa 🎤 para dictar.' : '⚠ ' + r.error;
    return;
  }
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { bubble('assistant', '⚠ No se pudo usar el micrófono. Revisa que esté conectado y que Windows permita su uso a las aplicaciones.'); return; }
  chunks = []; rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks); rec = null; micBusy = true; btn.textContent = '⏳';
    try {
      const r = await api.transcribe(await toWav16k(blob));
      if (r.ok) $('input').value = ($('input').value + ' ' + r.text).trim();
      else bubble('assistant', '⚠ ' + r.error);
    } catch { bubble('assistant', '⚠ No se pudo procesar la grabación.'); }
    micBusy = false; btn.textContent = '🎤';
  };
  rec.start(); btn.textContent = '⏺';
}

init();
