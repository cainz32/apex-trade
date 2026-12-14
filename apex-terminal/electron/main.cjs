const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage, session, clipboard, desktopCapturer } = require('electron');
const { fixMp4, fixFolder } = require('./mp4fix.cjs');
const { createMobile } = require('./mobile.cjs');
const { createKeeper } = require('./riskkeeper.cjs');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { spawn, execFile } = require('node:child_process');

const isDev = !app.isPackaged;

// Fluidez: desenha na taxa do monitor (60, 120, 144 Hz… o Chromium segue o vsync da tela) e não desacelera
// quando o Apex fica atrás do MT5 ou em outro monitor: preço e posições continuam em tempo real.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('enable-gpu-rasterization');
// AppImage no Ubuntu 24.04+ (e outras): o sandbox do Chromium e barrado pelo AppArmor e o app nem abriria.
if (process.platform === 'linux' && process.env.APPIMAGE) app.commandLine.appendSwitch('no-sandbox');
const PORT = 8765;
const HOST = '127.0.0.1';
let connector = null;
let quitting = false;

// Pastas do app instalado (extraResources do electron-builder).
const resources = () => process.resourcesPath;
const backendDir = () => path.join(resources(), 'backend');
const pythonExe = () => path.join(backendDir(), 'python', 'python.exe');
const webDir = () => path.join(resources(), 'web');
const eaDir = () => path.join(resources(), 'mt5', 'BoletaRisco');
const userEnvFile = () => path.join(app.getPath('userData'), 'apex.env');
const logFile = () => path.join(app.getPath('userData'), 'logs', 'conector.log');

// ---------- Linux: o MT5 e o conector (Python de Windows) rodam pelo Wine ----------
const isLinux = process.platform === 'linux';
const os = require('node:os');
/** Pasta do Wine onde esta o MT5. O instalador oficial da MetaQuotes para Linux usa ~/.mt5. */
function winePrefix() {
  if (process.env.WINEPREFIX) return process.env.WINEPREFIX;
  const home = os.homedir();
  for (const dir of ['.mt5', '.wine']) if (fs.existsSync(path.join(home, dir, 'drive_c'))) return path.join(home, dir);
  return path.join(home, '.mt5');
}
function wineBin() {
  const dirs = [...String(process.env.PATH || '').split(':'), '/usr/bin', '/usr/local/bin', '/opt/wine-stable/bin', '/opt/wine-staging/bin', '/opt/wine-devel/bin'];
  for (const name of ['wine', 'wine64']) {
    for (const dir of dirs) { const file = dir && path.join(dir, name); if (file && fs.existsSync(file)) return file; }
  }
  return null;
}
/** Caminho do Linux visto de dentro do Wine (Z: e a raiz /). */
const winPath = (p) => (isLinux ? `Z:${p.replace(/\//g, '\\')}` : p);
/** O AppImage monta o app numa pasta temporaria (some ao fechar): copia o conector e a tela para a pasta do usuario. */
function linuxRuntime() {
  const base = path.join(app.getPath('userData'), 'runtime');
  const dir = path.join(base, app.getVersion());
  const done = path.join(dir, '.pronto');
  if (!fs.existsSync(done)) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.cpSync(path.join(resources(), 'backend'), path.join(dir, 'backend'), { recursive: true });
    fs.cpSync(path.join(resources(), 'web'), path.join(dir, 'web'), { recursive: true });
    if (fs.existsSync(path.join(resources(), 'journal'))) fs.cpSync(path.join(resources(), 'journal'), path.join(dir, 'journal'), { recursive: true });
    fs.writeFileSync(done, app.getVersion());
    for (const old of fs.readdirSync(base)) if (old !== app.getVersion()) fs.rmSync(path.join(base, old), { recursive: true, force: true });
  }
  return dir;
}
let wineWarned = false;
function warnNoWine() {
  if (wineWarned) return;
  wineWarned = true;
  dialog.showMessageBox({
    type: 'warning',
    title: 'Apex Terminal',
    message: 'Falta o MetaTrader 5 para Linux (Wine).',
    detail: 'O Apex conversa com o MT5, que no Linux roda pelo Wine. Instale uma vez pelo instalador oficial da MetaQuotes '
      + '(ele instala o Wine e o MT5), entre nas suas contas no MT5 e abra o Apex de novo.\n\n'
      + 'Enquanto isso o Apex abre em Demonstracao.',
    buttons: ['Ver como instalar', 'Fechar'],
  }).then(({ response }) => { if (response === 0) void shell.openExternal('https://www.metatrader5.com/en/terminal/help/start_advanced/install_linux'); }).catch(() => undefined);
}

function health(timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get({ host: HOST, port: PORT, path: '/api/health', timeout: timeoutMs }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          const data = JSON.parse(body);
          resolve(res.statusCode === 200 && data.service === 'apex-local-connector' ? { version: String(data.version ?? '') } : false);
        } catch { resolve(false); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

function ensureUserEnv() {
  const target = userEnvFile();
  if (!fs.existsSync(target)) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(backendDir(), '.env.example'), target);
  }
  return target;
}

let connectorRestarts = [];
function startConnector() {
  fs.mkdirSync(path.dirname(logFile()), { recursive: true });
  const log = fs.createWriteStream(logFile(), { flags: 'a' });
  log.write(`\n=== ${new Date().toISOString()} Apex ${app.getVersion()} iniciando conector ===\n`);
  let command = pythonExe();
  let backend = backendDir();
  let web = webDir();
  let extraEnv = { APEX_APP_PID: String(process.pid) };
  if (isLinux) {
    const wine = wineBin();
    if (!wine) { log.write('Wine nao encontrado: instale o MT5 para Linux.\n'); log.end(); warnNoWine(); return; }
    let runtime;
    try { runtime = linuxRuntime(); } catch (error) { log.write(`Falha ao preparar o conector: ${error}\n`); log.end(); return; }
    backend = path.join(runtime, 'backend');
    web = path.join(runtime, 'web');
    // Dentro do Wine o PID do Linux nao vale: os ajudantes vigiam o conector principal.
    extraEnv = { WINEPREFIX: winePrefix(), WINEDEBUG: '-all', PYTHONDONTWRITEBYTECODE: '1' };
    command = wine;
  }
  const args = ['-m', 'uvicorn', 'app.main:app', '--app-dir', winPath(backend), '--host', HOST, '--port', String(PORT)];
  connector = spawn(command, isLinux ? [winPath(path.join(backend, 'python', 'python.exe')), ...args] : args, {
    cwd: backend,
    windowsHide: true,
    env: {
      ...process.env,
      ...extraEnv,
      APEX_ENV_FILE: winPath(ensureUserEnv()),
      APEX_STATIC_DIR: winPath(web),
      // Trade Journal no navegador (/journal/): a tela e a mesma pasta de dados do app do diário.
      APEX_JOURNAL_DIR: winPath(path.join(path.dirname(web), 'journal')),
      TJ_DATA_DIR: winPath(path.join(app.getPath('appData'), 'Trade Journal')),
      APEX_APP_VERSION: app.getVersion(),
      PYTHONNOUSERSITE: '1',
      PYTHONUTF8: '1',
    },
  });
  connector.stdout.pipe(log);
  connector.stderr.pipe(log);
  connector.on('exit', (code) => {
    log.write(`=== conector encerrado (codigo ${code}) ===\n`);
    connector = null;
    if (quitting) return;
    // Caiu ou travou (o vigia encerra o conector quando o MT5 prende numa chamada): abre outro SEMPRE.
    // Nunca desiste no meio de uma operacao; so espera um pouco mais se cair muitas vezes seguidas.
    const now = Date.now();
    connectorRestarts = connectorRestarts.filter((t) => now - t < 5 * 60 * 1000);
    connectorRestarts.push(now);
    const wait = Math.min(10000, 1000 * connectorRestarts.length);
    setTimeout(() => { if (!quitting && !connector) startConnector(); }, wait);
    return;
  });
  connectorStartedAt = Date.now();
}

// Vigia do conector: se ele parar de responder (travado sem cair), reinicia em ~20 s.
let connectorStartedAt = 0;
let healthMisses = 0;
setInterval(async () => {
  if (quitting || !connector || Date.now() - connectorStartedAt < 45000) { healthMisses = 0; return; }
  if (await health(4000)) { healthMisses = 0; return; }
  healthMisses += 1;
  if (healthMisses >= 4) {
    healthMisses = 0;
    try { fs.appendFileSync(logFile(), `=== ${new Date().toISOString()} conector sem resposta ha ~20 s: reiniciando ===\n`); } catch { /* sem log */ }
    stopConnector(false);
  }
}, 5000);

/** Fecha o processo que ocupa a porta (conector de outra versao). Windows: netstat + taskkill. */
function killPortOwner(port) {
  return new Promise((resolve) => {
    if (isLinux) { execFile('fuser', ['-k', `${port}/tcp`], () => resolve()); return; }
    if (process.platform !== 'win32') { resolve(); return; }
    execFile('netstat', ['-ano', '-p', 'tcp'], { windowsHide: true }, (error, stdout) => {
      if (error) { resolve(); return; }
      const pids = new Set();
      for (const line of String(stdout).split(/\r?\n/)) {
        const cols = line.trim().split(/\s+/);
        if (cols.length >= 5 && /LISTEN/i.test(cols[3]) && cols[1].endsWith(`:${port}`)) pids.add(cols[4]);
      }
      if (!pids.size) { resolve(); return; }
      let left = pids.size;
      for (const pid of pids) execFile('taskkill', ['/pid', pid, '/T', '/F'], { windowsHide: true }, () => { left -= 1; if (!left) resolve(); });
    });
  });
}

/** tree = true so ao fechar o app. No reinicio fecha so o principal: as contas de ordens (ajudantes) seguem de pe. */
function stopConnector(tree = true) {
  if (!connector || connector.exitCode !== null) return;
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(connector.pid), ...(tree ? ['/T'] : []), '/F'], { windowsHide: true }, () => undefined);
  else connector.kill(isLinux ? 'SIGKILL' : 'SIGTERM');
}

const LOADING = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><body style="margin:0;height:100vh;display:grid;place-items:center;background:#11141a;color:#97a1b3;font-family:Segoe UI,sans-serif"><div style="text-align:center"><div style="color:#e8ecf3;font-size:20px;font-weight:700;margin-bottom:8px">Apex Terminal</div>Iniciando o conector com o MetaTrader 5…</div></body></html>`)}`;

const NO_WINE = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><body style="margin:0;height:100vh;display:grid;place-items:center;background:#11141a;color:#97a1b3;font-family:Ubuntu,Segoe UI,sans-serif"><div style="max-width:560px;line-height:1.6"><div style="color:#e8ecf3;font-size:20px;font-weight:700;margin-bottom:12px">Apex Terminal no Linux</div>
<p>O Apex conversa com o MetaTrader 5, que no Linux roda pelo <b>Wine</b>. Falta instalar uma vez:</p>
<ol><li>Abra o Terminal e rode o instalador oficial da MetaQuotes:<br><code style="color:#e8ecf3">wget https://download.mql5.com/cdn/web/metaquotes.software.corp/mt5/mt5linux.sh &amp;&amp; chmod +x mt5linux.sh &amp;&amp; ./mt5linux.sh</code></li>
<li>Entre nas suas contas no MT5.</li><li>Feche e abra o Apex de novo.</li></ol><p><a href="https://www.metatrader5.com/en/terminal/help/start_advanced/install_linux" target="_blank" style="color:#5b8cff">Guia oficial da MetaQuotes</a></p></div></body></html>`)}`;

async function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#11141a',
    title: 'Apex Terminal',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  // Gravação de tela: entrega a própria janela do Apex (sem a janela de escolha do Windows), até 60 fps.
  win.webContents.session.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } }).then((sources) => {
      const own = sources.find((s) => s.id === win.getMediaSourceId()) ?? sources.find((s) => /apex/i.test(s.name)) ?? sources[0];
      callback(own ? { video: own } : {});
    }).catch(() => callback({}));
  });
  // Zoom de página sempre 1 ao abrir (um print em 4K interrompido não deixa a tela ampliada).
  win.webContents.on('did-finish-load', () => { try { win.webContents.setZoomFactor(1); } catch { /* janela fechando */ } });
  // Menu sempre escondido: o Alt fica livre para os atalhos do gráfico (Alt+R, Alt+I, como no TV).
  win.setAutoHideMenuBar(false);
  win.setMenuBarVisibility(false);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || /^http:\/\/(127\.0\.0\.1|localhost):\d+\/journal\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  if (isDev) {
    win.loadURL('http://127.0.0.1:5173');
    win.webContents.openDevTools({ mode: 'detach' });
    return;
  }

  win.loadURL(LOADING);
  // Conector ja rodando: so reaproveita se for desta mesma versao. Um conector de uma versao
  // anterior (que ficou aberto depois da atualizacao) e fechado, senao a tela antiga continuaria.
  const running = await health();
  if (running && running.version !== app.getVersion()) {
    await killPortOwner(PORT);
    for (let i = 0; i < 20 && (await health()); i += 1) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (isLinux && !wineBin() && !(await health())) {
    warnNoWine();
    win.loadURL(NO_WINE);
    return;
  }
  if (!(await health())) startConnector();
  for (let i = 0; i < 60; i += 1) {
    if (await health()) { win.loadURL(`http://${HOST}:${PORT}/`); return; }
    if (!connector && i > 2) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  dialog.showErrorBox('Apex Terminal', `O conector nao respondeu na porta ${PORT}.\nVeja o registro em:\n${logFile()}`);
}

// ---------- Contas MT5 salvas no Apex (senha criptografada pelo Windows, nunca enviada para a tela) ----------
const accountsFile = () => path.join(app.getPath('userData'), 'contas.json');
function readAccounts() {
  try { return JSON.parse(fs.readFileSync(accountsFile(), 'utf8')).filter((a) => a && a.login && a.server); } catch { return []; }
}
function writeAccounts(list) {
  fs.mkdirSync(path.dirname(accountsFile()), { recursive: true });
  fs.writeFileSync(accountsFile(), JSON.stringify(list, null, 2), 'utf8');
}
const publicAccount = (a) => ({ login: a.login, server: a.server, name: a.name || '', hasPassword: Boolean(a.password) });

ipcMain.handle('apex:accounts-list', () => readAccounts().map(publicAccount));
ipcMain.handle('apex:accounts-save', (_event, input) => {
  const login = Number(input?.login);
  const server = String(input?.server || '').trim();
  if (!Number.isInteger(login) || login <= 0 || !server) throw new Error('Login e servidor são obrigatórios.');
  const list = readAccounts().filter((a) => !(a.login === login && a.server === server));
  const previous = readAccounts().find((a) => a.login === login && a.server === server);
  let password = previous?.password ?? null;
  if (input?.password && input?.remember) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('A criptografia do sistema não está disponível; a senha não foi salva.');
    password = safeStorage.encryptString(String(input.password)).toString('base64');
  }
  if (input?.remember === false) password = null;
  list.push({ login, server, name: String(input?.name || '').slice(0, 60), password });
  writeAccounts(list);
  return list.map(publicAccount);
});
ipcMain.handle('apex:accounts-remove', (_event, input) => {
  const list = readAccounts().filter((a) => !(a.login === Number(input?.login) && a.server === String(input?.server)));
  writeAccounts(list);
  return list.map(publicAccount);
});
// ---------- Login automático por MT5 (Apex 2.0): cada MT5 entra sozinho na conta dele ----------
const { createAutoLogin } = require('./autologin.cjs');
const savedPassword = (login, server) => {
  const saved = readAccounts().find((a) => a.login === Number(login) && a.server === String(server));
  if (!saved?.password || !safeStorage.isEncryptionAvailable()) return null;
  try { return safeStorage.decryptString(Buffer.from(saved.password, 'base64')); } catch { return null; }
};
let autoLogin = null;
const getAutoLogin = () => {
  if (!autoLogin) autoLogin = createAutoLogin({ dataDir: app.getPath('userData'), mainApi: `http://${HOST}:${PORT}`, password: savedPassword, log: (line) => { try { fs.appendFileSync(logFile(), `${line}\n`); } catch { /* sem log */ } } });
  return autoLogin;
};
ipcMain.handle('apex:autologin-get', () => getAutoLogin().list());
ipcMain.handle('apex:autologin-set', async (_event, input) => {
  try {
    const login = Number(input?.login); const server = String(input?.server || '').trim(); const id = String(input?.id || '');
    // Senha nova: guarda criptografada em contas.json (nunca volta para a tela).
    if (input?.password) {
      if (!safeStorage.isEncryptionAvailable()) return { ok: false, message: 'A criptografia do sistema não está disponível; a senha não foi salva.' };
      const list = readAccounts().filter((a) => !(a.login === login && a.server === server));
      list.push({ login, server, name: String(input?.name || '').slice(0, 60), password: safeStorage.encryptString(String(input.password)).toString('base64') });
      writeAccounts(list);
    }
    getAutoLogin().set(id, login, server);
    const r = await getAutoLogin().loginNow(id, true);
    return { ok: r.ok, message: r.message, list: getAutoLogin().list() };
  } catch (e) { return { ok: false, message: e.message }; }
});
ipcMain.handle('apex:autologin-remove', (_event, input) => { getAutoLogin().remove(String(input?.id || '')); return getAutoLogin().list(); });

ipcMain.handle('apex:accounts-login', async (_event, input) => {
  const login = Number(input?.login);
  const server = String(input?.server || '');
  const saved = readAccounts().find((a) => a.login === login && a.server === server);
  let password = input?.password ? String(input.password) : null;
  if (!password && saved?.password && safeStorage.isEncryptionAvailable()) {
    try { password = safeStorage.decryptString(Buffer.from(saved.password, 'base64')); } catch { password = null; }
  }
  const response = await fetch(`http://${HOST}:${PORT}/api/mt5/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, server, password }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, message: typeof payload.detail === 'string' ? payload.detail : 'O MT5 recusou a troca de conta.' };
  return { ok: true, ...payload };
});

// ---------- Print (até 4K) e gravação de tela (60 fps) ----------
const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`; };
const safeName = (name) => String(name || 'Apex').replace(/[^A-Za-z0-9._ -]+/g, '_').slice(0, 60);
const mediaDir = (kind) => { const dir = path.join(app.getPath(kind === 'video' ? 'videos' : 'pictures'), 'Apex'); fs.mkdirSync(dir, { recursive: true }); return dir; };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Print da janela inteira ou de um retângulo (o gráfico), em 1×/2×/3× (2× num monitor Full HD ≈ 4K).
 *  Redesenha a página em alta densidade só durante a captura (o layout não muda) e volta ao normal. */
ipcMain.handle('apex:capture', async (event, input) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return { ok: false, message: 'Janela não encontrada.' };
  const wc = win.webContents;
  const [width, height] = win.getContentSize();
  const scale = Math.max(1, Math.min(3, Number(input?.scale) || 1));
  const rect = input?.rect && input.rect.width > 0 ? {
    x: Math.max(0, Math.round(input.rect.x)), y: Math.max(0, Math.round(input.rect.y)),
    width: Math.round(Math.min(input.rect.width, width - input.rect.x)), height: Math.round(Math.min(input.rect.height, height - input.rect.y)),
  } : { x: 0, y: 0, width, height };
  const save = (image) => {
    const file = path.join(mediaDir('image'), `${safeName(input?.name)}_${stamp()}.png`);
    fs.writeFileSync(file, image.toPNG());
    if (input?.clipboard !== false) clipboard.writeImage(image);
    const size = image.getSize();
    return { ok: true, path: file, width: size.width, height: size.height };
  };
  // Alta resolução (2×/3×): zoom do Chromium + área da página ampliada na mesma proporção. O layout fica
  // idêntico, mas TUDO é redesenhado de verdade na densidade nova (inclusive o gráfico e a escala de preço),
  // não é uma imagem esticada. A tela pisca por ~0,5 s durante o print e volta ao normal.
  if (scale <= 1) {
    try { return save(await wc.capturePage(rect)); } catch (e) { return { ok: false, message: String(e && e.message ? e.message : e) }; }
  }
  const dbg = wc.debugger;
  // Volta ao normal conferindo na própria página (o Chromium às vezes ignora o primeiro "zoom 1").
  const native = require('electron').screen.getDisplayMatching(win.getBounds()).scaleFactor || 1;
  const restoreZoom = async () => {
    try { await dbg.sendCommand('Emulation.clearDeviceMetricsOverride'); } catch { /* sem override */ }
    for (let i = 0; i < 8; i += 1) {
      if (i % 2) wc.setZoomFactor(1.05);
      wc.setZoomFactor(1);
      await wait(90);
      const dpr = await wc.executeJavaScript('window.devicePixelRatio', true).catch(() => null);
      if (dpr !== null && Math.abs(dpr - native) < 0.02) return;
    }
  };
  const zoom0 = 1; // o Apex não usa zoom de página: a base é sempre 1 (getZoomFactor pode devolver valor antigo)
  let attached = false;
  try {
    if (!dbg.isAttached()) { dbg.attach('1.3'); attached = true; }
    wc.setZoomFactor(zoom0 * scale);
    await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: width * scale, height: height * scale, deviceScaleFactor: 1, mobile: false });
    await wait(650);
    // Recorte do gráfico medido já com o zoom aplicado (a página se reajusta por um instante).
    let r = rect;
    if (input?.selector) {
      const m = await wc.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(String(input.selector))}); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; })()`, true).catch(() => null);
      if (m && m.width > 0) r = { x: Math.max(0, m.x), y: Math.max(0, m.y), width: Math.min(m.width, width - m.x), height: Math.min(m.height, height - m.y) };
    }
    const shot = await dbg.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false, clip: { x: r.x * scale, y: r.y * scale, width: r.width * scale, height: r.height * scale, scale: 1 } });
    const { nativeImage } = require('electron');
    return save(nativeImage.createFromBuffer(Buffer.from(shot.data, 'base64')));
  } catch (error) {
    await restoreZoom();
    try { return save(await wc.capturePage(rect)); } catch (e) { return { ok: false, message: String(e && e.message ? e.message : e) }; }
  } finally {
    await restoreZoom();
    if (attached) { try { dbg.detach(); } catch { /* já solto */ } }
  }
});

// Fonte de reserva para a gravação (quando o getDisplayMedia não estiver disponível).
ipcMain.handle('apex:rec-source', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return win ? win.getMediaSourceId() : null;
});

// Gravação: a tela pede a captura (getDisplayMedia) e o Apex entrega a própria janela, sem perguntar.
// O vídeo vai sendo gravado direto no disco em pedaços (não acumula na memória).
const recordings = new Map();
ipcMain.handle('apex:rec-open', (_event, input) => {
  const ext = input?.ext === 'mp4' ? 'mp4' : 'webm';
  const file = path.join(mediaDir('video'), `${safeName(input?.name || 'Apex')}_${stamp()}.${ext}`);
  const id = `rec-${Date.now()}`;
  recordings.set(id, { file, stream: fs.createWriteStream(file) });
  return { id, path: file };
});
ipcMain.handle('apex:rec-chunk', (_event, id, data) => new Promise((resolve) => {
  const rec = recordings.get(id);
  if (!rec) { resolve(false); return; }
  rec.stream.write(Buffer.from(data), () => resolve(true));
}));
ipcMain.handle('apex:rec-close', (_event, id) => new Promise((resolve) => {
  const rec = recordings.get(id);
  if (!rec) { resolve(null); return; }
  recordings.delete(id);
  // O gravador do Chromium salva MP4 fragmentado (sem duração nem índice: não dá para adiantar e o
  // celular lê só o começo). Ao terminar, reorganiza num MP4 normal (sem recodificar, mesma qualidade).
  rec.stream.end(async () => {
    if (rec.file.endsWith('.mp4')) {
      const result = await fixMp4(rec.file).catch((e) => ({ ok: false, reason: String(e) }));
      if (!result.ok) console.warn('[apex] mp4 sem ajuste:', result.reason);
    }
    resolve(rec.file);
  });
}));
// Trade Brain Apex: janela própria (mesmo endereço do Apex com #brain; mesmos dados no navegador interno).
let brainWin = null;
ipcMain.handle('apex:open-brain', (event) => {
  if (brainWin && !brainWin.isDestroyed()) { if (brainWin.isMinimized()) brainWin.restore(); brainWin.focus(); return; }
  const parent = BrowserWindow.fromWebContents(event.sender);
  const base = parent ? parent.webContents.getURL().split('#')[0] : `http://${HOST}:${PORT}/`;
  brainWin = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1100, minHeight: 680, backgroundColor: '#0c0d10', title: 'Trade Brain Apex', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  brainWin.setMenuBarVisibility(false);
  brainWin.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' }; });
  brainWin.on('closed', () => { brainWin = null; });
  brainWin.loadURL(`${base}#brain`);
});
ipcMain.handle('apex:show-file', (_event, file) => { if (typeof file === 'string' && fs.existsSync(file)) shell.showItemInFolder(file); });
ipcMain.handle('apex:open-media-folder', (_event, kind) => shell.openPath(mediaDir(kind === 'video' ? 'video' : 'image')));

ipcMain.handle('apex:open-ea-folder', () => shell.openPath(isDev ? path.join(__dirname, '..', '..', 'mt5', 'BoletaRisco') : eaDir()));
ipcMain.handle('apex:open-config', () => (isDev ? shell.openPath(path.join(__dirname, '..', 'backend')) : shell.openPath(ensureUserEnv())));
ipcMain.handle('apex:open-logs', () => shell.openPath(path.dirname(logFile())));



// ---------- Trava do dia (risco definido antes de operar; trava na perda/meta; Zerar tudo) ----------
let keeper = null;
let keeperJson = '';
function broadcastDayplan() {
  if (!keeper) return;
  void keeper.state().then((list) => {
    const json = JSON.stringify(list.map((a) => ({ ...a, room: a.room === null ? null : Math.round(a.room), net: a.net === null ? null : Math.round(a.net * 100) / 100, equity: undefined, balance: undefined })));
    if (json === keeperJson) return;
    keeperJson = json;
    for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('apex:dayplan-state', list); } catch { /* janela fechando */ } }
  }).catch(() => undefined);
}
function getKeeper() {
  if (keeper) return keeper;
  keeper = createKeeper({
    dataDir: app.getPath('userData'),
    mainApi: `http://${HOST}:${PORT}`,
    log: (line) => { try { fs.appendFileSync(path.join(path.dirname(logFile()), 'trava.log'), `${new Date().toISOString()} ${line}\n`); } catch { /* disco */ } },
    onChange: broadcastDayplan,
    onEvent: (e) => {
      for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('apex:dayplan-event', e); } catch { /* janela fechando */ } }
      try { getMobile().emit(e.kind, e.account, e.title, e.body); } catch { /* sem avisos */ }
    },
  });
  return keeper;
}
const keeperCall = (fn) => async (_event, input) => {
  try { return { ok: true, data: await fn(input ?? {}) }; } catch (err) { return { ok: false, message: err instanceof Error ? err.message : String(err) }; }
};
ipcMain.handle('apex:dayplan-get', keeperCall(() => getKeeper().state()));
ipcMain.handle('apex:dayplan-set', keeperCall((i) => getKeeper().setPlan(String(i.account ?? ''), i)));
ipcMain.handle('apex:dayplan-settings', keeperCall((i) => (i && typeof i === 'object' && Object.keys(i).length ? getKeeper().setSettings(i) : getKeeper().settings())));
ipcMain.handle('apex:dayplan-check', async (_event, i) => { try { return await getKeeper().check(String(i?.base ?? ''), Number(i?.risk), i?.unit === 'PCT' ? 'PCT' : 'USD'); } catch { return { ok: true }; } });
ipcMain.handle('apex:dayplan-flatten-all', keeperCall(() => getKeeper().flattenAll('manual')));

// ---------- Apex no celular (porteiro com PIN, avisos no app e no Telegram) ----------
let mobile = null;
function getMobile() {
  if (mobile) return mobile;
  const enc = (s) => (safeStorage.isEncryptionAvailable() ? `dpapi:${safeStorage.encryptString(s).toString('base64')}` : `plain:${Buffer.from(s).toString('base64')}`);
  const dec = (s) => {
    const v = String(s ?? '');
    try {
      if (v.startsWith('dpapi:')) return safeStorage.decryptString(Buffer.from(v.slice(6), 'base64'));
      if (v.startsWith('plain:')) return Buffer.from(v.slice(6), 'base64').toString();
    } catch { /* chave de outro usuário do Windows */ }
    return '';
  };
  mobile = createMobile({
    dataDir: app.getPath('userData'),
    webRoot: isDev ? path.join(__dirname, '..', 'dist') : webDir(),
    mainApi: `http://${HOST}:${PORT}`,
    encrypt: enc, decrypt: dec, keeper: getKeeper(),
    log: (line) => { try { fs.mkdirSync(path.dirname(logFile()), { recursive: true }); fs.appendFileSync(path.join(path.dirname(logFile()), 'celular.log'), `${new Date().toISOString()} ${line}\n`); } catch { /* disco */ } },
  });
  return mobile;
}
const mobileCall = (fn) => async (_event, input) => {
  try { return { ok: true, data: await fn(input ?? {}) }; } catch (err) { return { ok: false, message: err instanceof Error ? err.message : String(err) }; }
};
ipcMain.handle('apex:mobile-get', mobileCall(() => getMobile().publicState()));
ipcMain.handle('apex:mobile-enable', mobileCall((i) => getMobile().setEnabled(Boolean(i.on))));
ipcMain.handle('apex:mobile-update', mobileCall((i) => getMobile().update(i)));
ipcMain.handle('apex:mobile-pin', mobileCall((i) => { getMobile().setPin(String(i.pin ?? '')); return getMobile().publicState(); }));
ipcMain.handle('apex:mobile-tailscale', mobileCall(() => getMobile().tailscaleStatus()));
ipcMain.handle('apex:mobile-publish', mobileCall(() => getMobile().publish()));
ipcMain.handle('apex:mobile-unpublish', mobileCall(async () => { await getMobile().unpublish(); return getMobile().publicState(); }));
ipcMain.handle('apex:mobile-qr', mobileCall((i) => require('qrcode').toDataURL(String(i.text ?? '').slice(0, 300), { margin: 1, width: 360, color: { dark: '#0b0f17', light: '#ffffff' } })));
ipcMain.handle('apex:mobile-telegram-save', mobileCall((i) => getMobile().telegramSave(i.token)));
ipcMain.handle('apex:mobile-telegram-connect', mobileCall(() => getMobile().telegramConnect()));
ipcMain.handle('apex:mobile-telegram-test', mobileCall(() => getMobile().telegramTest()));
ipcMain.handle('apex:mobile-revoke', mobileCall((i) => getMobile().revoke(String(i.id ?? ''))));
ipcMain.handle('apex:mobile-sync', (_event, info) => { getMobile().sync(info); });
ipcMain.handle('apex:open-external', (_event, url) => { if (typeof url === 'string' && /^https:\/\/([a-z0-9-]+\.)*(tailscale\.com|telegram\.org|t\.me)\//i.test(url)) void shell.openExternal(url); });

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(async () => {
    // Atualizou o Apex: limpa o cache da tela, para nunca abrir a versao anterior guardada.
    try {
      const marker = path.join(app.getPath('userData'), 'ultima-versao.txt');
      const last = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : '';
      if (last !== app.getVersion()) {
        await session.defaultSession.clearCache();
        fs.mkdirSync(path.dirname(marker), { recursive: true });
        fs.writeFileSync(marker, app.getVersion());
      }
    } catch { /* sem cache para limpar */ }
    void createWindow();
    // Trava do dia: vigia todas as contas desde que o Apex abre.
    getKeeper().start();
    // Cada MT5 entra sozinho na conta dele (sem abrir o MT5 para logar).
    getAutoLogin().start();
    // Apex no celular ligado: abre o porteiro junto com o Apex.
    try { if (getMobile().enabled) void getMobile().start(); } catch { /* configuração ilegível */ }
    // Vídeos gravados antes desta versão (MP4 fragmentado): ajusta em segundo plano, uma vez.
    setTimeout(() => {
      const dir = mediaDir('video');
      const busy = new Set([...recordings.values()].map((r) => r.file));
      void fixFolder(dir, busy).then((n) => { if (n) console.log(`[apex] ${n} vídeo(s) antigo(s) ajustado(s)`); }).catch(() => undefined);
    }, 6000);
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) void createWindow();
    });
  });
}

// MT5 escondidos: antes de fechar, devolve os MT5 para a barra de tarefas (nunca ficam rodando
// invisiveis sem o Apex). Espera no maximo 2 s pelo conector.
function releaseHiddenMt5() {
  return new Promise((resolve) => {
    const req = http.request({ host: HOST, port: PORT, path: '/api/terminals/release', method: 'POST', timeout: 2000 }, (res) => { res.resume(); res.on('end', resolve); });
    req.on('timeout', () => { req.destroy(); resolve(); });
    req.on('error', () => resolve());
    req.end();
  });
}
let released = false;
app.on('before-quit', (event) => {
  quitting = true;
  try { mobile?.stop(); keeper?.stop(); autoLogin?.stop(); } catch { /* já fechado */ }
  if (!released) {
    released = true;
    event.preventDefault();
    releaseHiddenMt5().finally(() => { stopConnector(); app.quit(); });
    return;
  }
  stopConnector();
});
app.on('window-all-closed', () => {
  quitting = true;
  if (process.platform !== 'darwin') app.quit();
});
