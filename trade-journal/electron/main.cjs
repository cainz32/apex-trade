// Trade Journal: janela do Windows e os dados num arquivo no seu PC (com cópias de segurança diárias).
const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

app.commandLine.appendSwitch('lang', 'pt-BR'); // datas e números em português

const dataDir = () => app.getPath('userData');
const dataFile = () => path.join(dataDir(), 'journal.json');
const backupDir = () => path.join(dataDir(), 'backups');

let knownMtime = 0; // quando o diário aberto no navegador (pelo Apex) grava no mesmo arquivo, a versão dele não se perde
const mtime = () => { try { return fs.statSync(dataFile()).mtimeMs; } catch { return 0; } };
function readData() {
  knownMtime = mtime();
  try { return JSON.parse(fs.readFileSync(dataFile(), 'utf8')); } catch { return null; }
}

function writeData(data) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const now = mtime();
  if (knownMtime && now && now !== knownMtime) {
    try { fs.mkdirSync(backupDir(), { recursive: true }); fs.copyFileSync(dataFile(), path.join(backupDir(), `navegador-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)); } catch { /* segue */ }
  }
  const tmp = `${dataFile()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, dataFile());
  knownMtime = mtime();
  // uma cópia por dia, guarda as últimas 30
  try {
    fs.mkdirSync(backupDir(), { recursive: true });
    const day = new Date().toISOString().slice(0, 10);
    const target = path.join(backupDir(), `journal-${day}.json`);
    if (!fs.existsSync(target)) fs.copyFileSync(dataFile(), target);
    const old = fs.readdirSync(backupDir()).filter((f) => f.startsWith('journal-')).sort();
    for (const f of old.slice(0, Math.max(0, old.length - 30))) fs.unlinkSync(path.join(backupDir(), f));
  } catch { /* cópia é só um extra */ }
  return true;
}

// Vídeos do YouTube na Sala de estudos: o player do YouTube recusa tocar sem um "Referer" (a janela abre de um arquivo local).
function allowYoutube() {
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/*', 'https://www.youtube-nocookie.com/*'] }, (det, cb) => {
    const h = det.requestHeaders; if (!h.Referer && !h.referer) h.Referer = 'https://www.youtube.com/';
    cb({ requestHeaders: h });
  });
}

function createWindow() {
  allowYoutube();
  const win = new BrowserWindow({
    width: 1500, height: 940, minWidth: 1100, minHeight: 700, backgroundColor: '#0b0e14', show: false,
    title: 'Trade Journal', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' }; });
  if (process.env.TJ_DEV) win.loadURL('http://127.0.0.1:5180');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

ipcMain.handle('tj:load', () => readData());
ipcMain.handle('tj:save', (_e, data) => writeData(data));
ipcMain.handle('tj:open-file', async (_e, filters) => {
  const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: filters ?? [{ name: 'Relatórios e planilhas', extensions: ['xml', 'html', 'htm', 'csv', 'txt', 'json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  // O MT5 salva o relatório (HTML/XML) em UTF-16: lê com a codificação certa.
  const buf = fs.readFileSync(r.filePaths[0]);
  let text;
  if (buf[0] === 0xff && buf[1] === 0xfe) text = buf.toString('utf16le').slice(1);
  else if (buf[0] === 0xfe && buf[1] === 0xff) { const sw = Buffer.from(buf); sw.swap16(); text = sw.toString('utf16le').slice(1); }
  else if (buf.length > 3 && buf[1] === 0 && buf[3] === 0) text = buf.toString('utf16le');
  else text = buf.toString('utf8').replace(/^\uFEFF/, '');
  return { name: path.basename(r.filePaths[0]), text };
});
ipcMain.handle('tj:save-file', async (_e, name, text) => {
  const r = await dialog.showSaveDialog({ defaultPath: name });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, text);
  return true;
});
// Velas para o gráfico da operação quando o Apex está fechado (cotações públicas do Yahoo Finance).
ipcMain.handle('tj:candles', async (_e, url) => {
  const u = new URL(String(url));
  if (u.protocol !== 'https:' || u.hostname !== 'query1.finance.yahoo.com' || !u.pathname.startsWith('/v8/finance/chart/')) throw new Error('endereço não permitido');
  const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`cotações indisponíveis (${r.status})`);
  return r.json();
});
// Velas guardadas de cada operação (pasta candles): o gráfico abre sem internet.
const candleDir = () => path.join(dataDir(), 'candles');
const candleFile = (id) => path.join(candleDir(), `${String(id).replace(/[^a-z0-9_-]/gi, '')}.json`);
ipcMain.handle('tj:candle-get', (_e, id) => { try { return JSON.parse(fs.readFileSync(candleFile(id), 'utf8')); } catch { return null; } });
ipcMain.handle('tj:candle-put', (_e, id, pack) => { fs.mkdirSync(candleDir(), { recursive: true }); fs.writeFileSync(candleFile(id), JSON.stringify(pack)); return true; });
ipcMain.handle('tj:candle-list', () => { try { return fs.readdirSync(candleDir()).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)); } catch { return []; } });
ipcMain.handle('tj:open-data-folder', () => shell.openPath(dataDir()));

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
