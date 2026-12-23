const { app, BrowserWindow, ipcMain, session, Menu, dialog, clipboard, shell } = require('electron');
const path = require('path');
const store = require('./store');
const llama = require('./llama');
const updater = require('./updater');
const whisper = require('./whisper');
const web = require('./web');
const models = require('./models');
const docs = require('./docs');
const providers = require('./providers');
const coordinator = require('./coordinator');

const MAX_AUDIO_BYTES = 64 * 1024 * 1024;

let win = null;
let abort = null;
let docAbort = null;
let coordAbort = null;
let lastUpdate = null;

// Qué IA responde: null = la local de este PC; si no, el id de una conexión (ChatGPT, Claude…)
const prov = (p) => (typeof p === 'string' && /^[a-z0-9-]{1,30}$/.test(p) && p !== 'local' ? p : null);
const fail = (e) => ({ ok: false, error: e.message, detail: e.detail });
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

// Solo la ventana de la propia app puede usar los canales internos
function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents) throw new Error('forbidden');
    return fn(e, ...args);
  });
}

// Menú Editar (atajos Ctrl+C, Ctrl+V, Ctrl+X, Ctrl+A, Ctrl+Z) y menú de clic derecho: Electron no los trae por sí solo
function setupEditing() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] }
  ]));
  win.webContents.on('context-menu', (_e, p) => {
    const items = p.isEditable
      ? [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }]
      : (p.selectionText ? [{ role: 'copy' }, { role: 'selectAll' }] : [{ role: 'selectAll' }]);
    Menu.buildFromTemplate(items).popup({ window: win });
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 760, minWidth: 700, minHeight: 500, backgroundColor: '#120607',
    title: 'Mi Claude PRO', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  setupEditing();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function start() {
  // Solo se permite el micrófono (nunca cámara ni ubicación) y solo a la ventana de la propia app
  const micOnly = (wc, perm, details) => perm === 'media' && win && wc === win.webContents &&
    (!details || !details.mediaTypes || details.mediaTypes.every((t) => t === 'audio'));
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => cb(micOnly(wc, perm, details)));
  session.defaultSession.setPermissionCheckHandler((wc, perm, _o, details) => micOnly(wc, perm, details));

  handle('app:locale', () => app.getLocale());
  handle('app:version', () => app.getVersion());
  // Coordinador: varias IA responden juntas y una coordinadora resume (modos Consenso y Debate)
  handle('coord:run', async (_e, messages, cfg, lang) => {
    if (!Array.isArray(messages) || !cfg || typeof cfg !== 'object') return { ok: false, error: 'invalid-request' };
    const list = providers.list(), isReady = (id) => id === 'local' || !!list.find((p) => p.id === id && p.ready);
    const ids = [...(Array.isArray(cfg.members) ? cfg.members : []), cfg.judge];
    if (!ids.every((id) => typeof id === 'string' && isReady(id))) return { ok: false, error: 'coord-members' };
    if (coordAbort) coordAbort.abort();
    const ctrl = new AbortController();
    coordAbort = ctrl;
    const en = lang === 'en';
    const deps = {
      complete: (id, m, n, o) => (id === 'local' ? llama.complete(m, n, o) : providers.complete(id, m, n, o)),
      name: (id) => (id === 'local' ? (en ? 'Local AI' : 'IA local') : String((list.find((p) => p.id === id) || {}).name || id).replace(/\s*\(.*\)\s*$/, ''))   // «Claude (Anthropic)» → «Claude»
    };
    try {
      const r = await coordinator.run(messages, { mode: cfg.mode, members: cfg.members, judge: cfg.judge }, deps, { lang: en ? 'en' : 'es', signal: ctrl.signal, onProgress: (p) => send('coord:progress', p) });
      return { ok: true, text: r.text, used: r.used };
    } catch (e) { return e.name === 'AbortError' ? { ok: true, stopped: true, text: '' } : fail(e); }
    finally { if (coordAbort === ctrl) coordAbort = null; }
  });
  // Conexiones con otras IA: la pantalla nunca recibe las claves, solo si hay una guardada
  handle('prov:list', () => providers.list());
  handle('prov:save', (_e, id, data) => {
    try { return { ok: true, provider: providers.save(String(id), data && typeof data === 'object' ? data : {}) }; }
    catch (e) { return fail(e); }
  });
  handle('prov:models', async (_e, id) => { try { return { ok: true, models: await providers.models(String(id)) }; } catch (e) { return fail(e); } });
  handle('prov:test', async (_e, id) => { try { return await providers.test(String(id)); } catch (e) { return fail(e); } });
  // Copiar al portapapeles y abrir enlaces: solo desde la ventana de la app, y solo enlaces http(s)
  handle('clip:copy', (_e, text) => { clipboard.writeText(String(text || '').slice(0, 500000)); return true; });
  handle('link:open', (_e, url) => {
    let u;
    try { u = new URL(String(url)); } catch { return false; }
    if (!/^https?:$/.test(u.protocol) || String(url).length > 2000) return false;
    shell.openExternal(u.href);
    return true;
  });

  handle('voice:status', () => whisper.status());
  handle('voice:download', async () => {
    try { await whisper.download((p) => send('voice:progress', p)); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handle('voice:transcribe', async (_e, buf) => {
    const size = buf && (buf.byteLength ?? buf.length);
    if (!(size > 0) || size > MAX_AUDIO_BYTES) return { ok: false, error: 'invalid-audio' };
    try { return { ok: true, text: await whisper.transcribe(Buffer.from(buf)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });

  handle('chats:load', () => store.loadChats());
  handle('chats:save', (_e, d) => { if (Array.isArray(d)) store.saveChats(d); });
  handle('settings:get', () => store.getSettings());
  handle('settings:set', (_e, s) => {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return store.setSettings({});
    const clean = { ...s };
    if (clean.model && !llama.SAFE.test(String(clean.model))) delete clean.model;
    if (clean.language !== undefined && clean.language !== 'es' && clean.language !== 'en') delete clean.language;
    return store.setSettings(clean);
  });

  handle('ai:status', () => llama.status());
  handle('ai:download', async () => {
    try { await llama.download((p) => send('ai:progress', p)); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handle('ai:chat', async (_e, messages, o) => {
    const pid = prov(o && o.provider);
    if (!Array.isArray(messages)) return { ok: false, error: 'invalid-request' };
    if (abort) abort.abort();
    const ctrl = new AbortController();
    abort = ctrl;
    try {
      const opt = { precise: !!(o && o.precise) };
      if (pid) await providers.chat(pid, messages, (t) => send('ai:token', t), ctrl.signal, opt);
      else await llama.chat(messages, (t) => send('ai:token', t), ctrl.signal, opt);
      return { ok: true };
    }
    catch (e) { return e.name === 'AbortError' ? { ok: true, error: null } : fail(e); }
    finally { if (abort === ctrl) abort = null; }
  });
  handle('ai:stop', () => { if (abort) abort.abort(); if (coordAbort) coordAbort.abort(); });
  handle('ai:complete', async (_e, messages, max, o) => {
    if (!Array.isArray(messages)) return { ok: false, error: 'invalid-request' };
    const pid = prov(o && o.provider), n = Math.min(400, Number(max) || 200);
    try { return { ok: true, text: pid ? await providers.complete(pid, messages, n) : await llama.complete(messages, n) }; }
    catch (e) { return fail(e); }
  });

  // La actualización que se instala es siempre la que la propia app comprobó, no la que mande la ventana
  handle('update:check', async () => {
    try {
      const info = await updater.check();
      lastUpdate = info && info.version && !info.error ? info : null;
      return info;
    } catch (e) { lastUpdate = null; return { error: e.message }; }
  });
  handle('update:install', async () => {
    if (!lastUpdate) return { ok: false, error: 'no-verified-update' };
    try { await updater.install(lastUpdate, (s) => send('update:status', s)); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });

  // Documentos largos (PDF, Word, texto): se leen aquí, en tu PC; la ventana solo recibe un resumen de datos
  handle('doc:open', async (_e, lang) => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'All files / Todos los archivos', extensions: ['*'] }, { name: 'Documents / Documentos', extensions: docs.EXT.map((x) => x.slice(1)) }]   // el primero es el que se ve al abrir: así aparecen también los .exe
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    try { return { ok: true, doc: { ...(await docs.open(r.filePaths[0], (p) => send('doc:progress', p), lang === 'en' ? 'en' : 'es')), fullMax: llama.docBudget() } }; }
    catch (e) { return { ok: false, error: e.message, detail: e.detail }; }
  });
  const budgetOf = (p) => (prov(p) ? providers.docBudget(prov(p)) : llama.docBudget());
  handle('doc:context', (_e, id, q, full, provider) => {
    try {
      if (full) {                                   // «Abrir completo»: todo el texto o nada
        const c = docs.context(String(id), String(q || '').slice(0, 500), budgetOf(provider));
        return c.whole ? { ok: true, ...c } : { ok: false, error: 'doc-too-long', max: budgetOf(provider) };
      }
      return { ok: true, ...docs.context(String(id), String(q || '').slice(0, 500)) };
    }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handle('doc:plan', (_e, id) => {
    try { return { ok: true, ...docs.plan(String(id)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handle('ai:limits', (_e, provider) => ({ fullMax: budgetOf(provider) }));
  handle('doc:summarize', async (_e, id, mode, lang, provider) => {
    if (docAbort) docAbort.abort();
    const ctrl = new AbortController();
    docAbort = ctrl;
    try {
      const r = await docs.summarize(String(id), {
        mode: mode === 'full' ? 'full' : 'quick', lang: lang === 'en' ? 'en' : 'es', signal: ctrl.signal,
        onProgress: (p) => send('doc:progress', p), complete: prov(provider) ? (m, n, o) => providers.complete(prov(provider), m, n, o) : llama.complete
      });
      return { ok: true, ...r };
    } catch (e) { return e.name === 'AbortError' ? { ok: false, error: 'cancelled' } : fail(e); }
    finally { if (docAbort === ctrl) docAbort = null; }
  });
  handle('doc:stop', () => { if (docAbort) docAbort.abort(); });
  handle('doc:remove', (_e, id) => { docs.remove(String(id)); });

  handle('web:search', async (_e, q) => {
    const query = String(q || '').slice(0, 300).trim();
    if (!query) return { ok: false, error: 'empty-query' };
    const lang = store.getSettings().language || (app.getLocale().toLowerCase().startsWith('es') ? 'es' : 'en');
    try { return { ok: true, results: await web.search(query, lang) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });

  handle('models:check', async () => {
    try { return { ok: true, ...(await models.check()), active: llama.activeName() }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handle('models:download', async (_e, id) => {
    try { llama.stop(); await models.download(String(id), (p) => send('models:progress', p)); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handle('models:use', (_e, file) => {
    if (!llama.SAFE.test(String(file))) return { ok: false };
    store.setSettings({ ...store.getSettings(), model: file }); llama.stop(); return { ok: true };
  });

  createWindow();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (ev) => ev.preventDefault());
  });
  app.whenReady().then(start);
  app.on('before-quit', () => llama.stop());
  app.on('window-all-closed', () => app.quit());
}