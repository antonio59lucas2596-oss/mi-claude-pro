const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const path = require('path');
const store = require('./store');
const llama = require('./llama');
const updater = require('./updater');
const whisper = require('./whisper');
const web = require('./web');
const models = require('./models');

if (!app.requestSingleInstanceLock()) app.quit();

let win, abort = null;
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 760, minWidth: 700, minHeight: 500, backgroundColor: '#120607',
    title: 'Mi Claude PRO', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  // Solo se permite el micrófono (nunca cámara ni ubicación) y solo a la ventana de la propia app
  const micOnly = (wc, perm, details) => perm === 'media' && win && wc === win.webContents &&
    (!details || !details.mediaTypes || details.mediaTypes.every((t) => t === 'audio'));
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => cb(micOnly(wc, perm, details)));
  session.defaultSession.setPermissionCheckHandler((wc, perm, _o, details) => micOnly(wc, perm, details));
  ipcMain.handle('voice:status', () => whisper.status());
  ipcMain.handle('voice:download', async () => {
    try { await whisper.download((p) => send('voice:progress', p)); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('voice:transcribe', async (_e, buf) => {
    try { return { ok: true, text: await whisper.transcribe(Buffer.from(buf)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('chats:load', () => store.loadChats());
  ipcMain.handle('chats:save', (_e, d) => { if (Array.isArray(d)) store.saveChats(d); });
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:set', (_e, s) => store.setSettings(s || {}));
  ipcMain.handle('ai:status', () => llama.status());
  ipcMain.handle('ai:download', async () => {
    try { await llama.download((p) => send('ai:progress', p)); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('ai:chat', async (_e, messages) => {
    abort = new AbortController();
    try { await llama.chat(messages, (t) => send('ai:token', t), abort.signal); return { ok: true }; }
    catch (e) { return { ok: e.name === 'AbortError', error: e.name === 'AbortError' ? null : e.message }; }
    finally { abort = null; }
  });
  ipcMain.handle('ai:stop', () => { if (abort) abort.abort(); });
  ipcMain.handle('update:check', async () => { try { return await updater.check(); } catch (e) { return { error: e.message }; } });
  ipcMain.handle('update:install', async (_e, info) => {
    try { await updater.install(info, (s) => send('update:status', s)); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('ai:complete', async (_e, messages, max) => {
    try { return { ok: true, text: await llama.complete(messages, Math.min(400, Number(max) || 200)) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('web:search', async (_e, q) => {
    try { return { ok: true, results: await web.search(q) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('models:check', async () => {
    try { return { ok: true, ...(await models.check()), active: llama.activeName() }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('models:download', async (_e, id) => {
    try { llama.stop(); await models.download(String(id), (p) => send('models:progress', p)); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('models:use', (_e, file) => {
    if (!llama.SAFE.test(String(file))) return { ok: false };
    store.setSettings({ ...store.getSettings(), model: file }); llama.stop(); return { ok: true };
  });
  createWindow();
});

app.on('before-quit', () => llama.stop());
app.on('window-all-closed', () => app.quit());
