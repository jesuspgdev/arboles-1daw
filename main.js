'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, Menu, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');

const APP_NAME = 'Árboles 1DAW';
const DATA_DIR = path.join(app.getPath('documents'), 'Arboles 1DAW', 'datos');
const KEY_FILE = path.join(app.getPath('userData'), 'clave-api.bin');
const MODEL = 'claude-sonnet-5-5';
let win = null;

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

/* ---------- rutas seguras dentro de la carpeta de datos ---------- */
const SEG = /^[A-Za-z0-9_.@:+~-]+$/;
function inData(rel) {
  if (typeof rel !== 'string' || !rel) throw new Error('EINVAL: ruta vacía');
  const parts = rel.split('/');
  if (parts.some(p => !SEG.test(p) || p === '.' || p === '..')) throw new Error('EINVAL: ruta no válida');
  const abs = path.resolve(DATA_DIR, ...parts);
  if (!abs.startsWith(path.resolve(DATA_DIR) + path.sep)) throw new Error('EINVAL: fuera de la carpeta de datos');
  return abs;
}
function expandHome(p) {
  if (typeof p !== 'string' || !p.trim()) throw new Error('EINVAL: ruta vacía');
  p = p.trim();
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return path.isAbsolute(p) ? p : path.join(os.homedir(), p);
}
const recentWrites = new Map();
const mark = rel => recentWrites.set(rel, Date.now());

/* ---------- almacén ---------- */
ipcMain.handle('store:read', async (_e, rel) => {
  try { return await fsp.readFile(inData(rel), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
});
ipcMain.handle('store:write', async (_e, rel, text) => {
  const abs = inData(rel);
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  const tmp = abs + '.tmp-' + process.pid;
  await fsp.writeFile(tmp, String(text), 'utf8');
  mark(rel);
  await fsp.rename(tmp, abs);
  return true;
});
ipcMain.handle('store:remove', async (_e, rel) => {
  mark(rel);
  try { await fsp.unlink(inData(rel)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return true;
});
ipcMain.handle('store:list', async (_e, rel) => {
  try {
    const ents = await fsp.readdir(rel ? inData(rel) : DATA_DIR, { withFileTypes: true });
    return ents.filter(d => d.isFile() && d.name.endsWith('.json')).map(d => d.name.slice(0, -5));
  } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
});
function startWatch() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const pending = new Map();
  try {
    fs.watch(DATA_DIR, { recursive: true }, (_ev, file) => {
      if (!file) return;
      const rel = String(file).split(path.sep).join('/');
      if (!rel.endsWith('.json') || rel.includes('.tmp-')) return;
      const key = rel.slice(0, -5);
      if (Date.now() - (recentWrites.get(key + '.json') || recentWrites.get(key) || 0) < 1500) return;
      clearTimeout(pending.get(key));
      pending.set(key, setTimeout(() => { pending.delete(key); if (win && !win.isDestroyed()) win.webContents.send('store:changed', key); }, 250));
    });
  } catch (e) { console.error('No se pudo vigilar la carpeta de datos', e); }
}

/* ---------- disco (Crear en el disco) ---------- */
ipcMain.handle('disk:mkdir', async (_e, p) => { await fsp.mkdir(expandHome(p), { recursive: true }); return true; });
ipcMain.handle('disk:exists', async (_e, p) => { try { await fsp.access(expandHome(p)); return true; } catch { return false; } });
ipcMain.handle('disk:writeFile', async (_e, p, text) => { await fsp.writeFile(expandHome(p), String(text), 'utf8'); return true; });
ipcMain.handle('disk:openPath', async (_e, p) => { const r = await shell.openPath(expandHome(p)); if (r) throw new Error(r); return true; });
ipcMain.handle('data:open', async () => { await fsp.mkdir(DATA_DIR, { recursive: true }); await shell.openPath(DATA_DIR); return true; });

/* ---------- descargas ---------- */
ipcMain.handle('download:save', async (_e, filename, text) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), String(filename || 'archivo.json')) });
  if (r.canceled || !r.filePath) { const err = new Error('Descarga cancelada'); err.code = 'cancelled'; throw err; }
  await fsp.writeFile(r.filePath, String(text), 'utf8');
  return r.filePath;
});

/* ---------- clave de API y asistente ---------- */
async function readKey() {
  try {
    const buf = await fsp.readFile(KEY_FILE);
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8');
  } catch { return null; }
}
ipcMain.handle('ai:status', async () => !!(await readKey()));
ipcMain.handle('ai:setKey', async (_e, k) => {
  k = String(k || '').trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(k)) return 'Esa clave no tiene el formato de una clave de la API de Anthropic (sk-ant-…)';
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(k) : Buffer.from(k, 'utf8');
  await fsp.mkdir(path.dirname(KEY_FILE), { recursive: true });
  await fsp.writeFile(KEY_FILE, data);
  return 'Clave guardada';
});
ipcMain.handle('ai:clearKey', async () => { try { await fsp.unlink(KEY_FILE); } catch {} return true; });
ipcMain.handle('ai:call', async (_e, body) => {
  const key = await readKey();
  if (!key) return { error: 'Configura tu clave de API en la sección Claude, panel Conexión', code: 'no_key' };
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: 4096, ...body })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = res.status === 429 ? 'rate_limited' : res.status === 401 ? 'bad_key' : 'api_error';
      return { error: json?.error?.message || ('Error ' + res.status), code };
    }
    return json;
  } catch (e) { return { error: 'Sin conexión con la API: ' + e.message, code: 'network' }; }
});

/* ---------- actualizaciones ---------- */
let updater = null;
function getUpdater() {
  if (!app.isPackaged) return null;
  if (!updater) { updater = require('electron-updater').autoUpdater; updater.autoDownload = true; updater.autoInstallOnAppQuit = true; }
  return updater;
}
ipcMain.handle('upd:check', async () => {
  const u = getUpdater();
  if (!u) return 'Las actualizaciones solo funcionan en la versión instalada';
  try {
    const r = await u.checkForUpdates();
    const v = r?.updateInfo?.version;
    if (v && v !== app.getVersion()) return `Descargando la versión ${v}. Se instalará al cerrar la app`;
    return `Tienes la última versión (${app.getVersion()})`;
  } catch (e) { return 'No se pudo comprobar: ' + e.message; }
});
ipcMain.handle('app:info', () => ({ version: app.getVersion(), dataDir: DATA_DIR }));

/* ---------- ventana ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 380, minHeight: 500,
    title: APP_NAME, backgroundColor: '#FAFBFB', show: false,
    icon: path.join(__dirname, 'app', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true }
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https:\/\//i.test(url)) shell.openExternal(url); } });
  win.webContents.on('context-menu', (_e, p) => {
    const t = [];
    if (p.isEditable) t.push({ role: 'undo', label: 'Deshacer' }, { role: 'redo', label: 'Rehacer' }, { type: 'separator' }, { role: 'cut', label: 'Cortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Pegar' }, { role: 'selectAll', label: 'Seleccionar todo' });
    else if (p.selectionText) t.push({ role: 'copy', label: 'Copiar' });
    if (p.misspelledWord && p.dictionarySuggestions.length) t.unshift(...p.dictionarySuggestions.slice(0, 4).map(s => ({ label: s, click: () => win.webContents.replaceMisspelling(s) })), { type: 'separator' });
    if (t.length) Menu.buildFromTemplate(t).popup({ window: win });
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  startWatch();
  createWindow();
  const u = getUpdater();
  if (u) u.checkForUpdatesAndNotify().catch(() => {});
});
app.on('window-all-closed', () => app.quit());
