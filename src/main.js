const { app, BrowserWindow, ipcMain, session, Menu } = require('electron');
const path = require('path');
const store = require('./store');
const llama = require('./llama');
const updater = require('./updater');
const whisper = require('./whisper');
const web = require('./web');
const models = require('./models');

const MAX_AUDIO_BYTES = 64 * 1024 * 1024;

let win = null;
let abort = null;
let lastUpdate = null;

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
  handle('ai:chat', async (_e, messages) => {
    if (!Array.isArray(messages)) return { ok: false, error: 'invalid-request' };
    if (abort) abort.abort();
    const ctrl = new AbortController();
    abort = ctrl;
    try { await llama.chat(messages, (t) => send('ai:token', t), ctrl.signal); return { ok: true }; }
    catch (e) { return { ok: e.name === 'AbortError', error: e.name === 'AbortError' ? null : e.message }; }
    finally { if (abort === ctrl) abort = null; }
  });
  handle('ai:stop', () => { if (abort) abort.abort(); });
  handle('ai:complete', async (_e, messages, max) => {
    if (!Array.isArray(messages)) return { ok: false, error: 'invalid-request' };
    try { return { ok: true, text: await llama.complete(messages, Math.min(400, Number(max) || 200)) }; }
    catch (e) { return { ok: false, error: e.message }; }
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