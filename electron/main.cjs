const { app, BrowserWindow, ipcMain, screen, globalShortcut, desktopCapturer, powerMonitor, shell, Tray, Menu, nativeImage, systemPreferences, Notification, session, clipboard, dialog, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const osActions = require('./osActionHandler.cjs');
const hands = require('./hands.cjs');
const whatsappWeb = require('./whatsappWebSession.cjs');
const baileysBridge = require('./baileysBridge.cjs');
const desktopContext = require('./desktopContext.cjs');
const systemDiagnostics = require('./systemDiagnostics.cjs');
const edgeTTS = require('./edgeTTS.cjs');
const osMedia = require('./osMedia.cjs');
const { getSharedPrivacy, RESTORE_HOTKEY, shortcutsConflict } = require('./screenSharePrivacy.cjs');
const { jpegToPdf, screenPdfName } = require('./screenPdf.cjs');
const { assessOsScript } = require('./scriptFirewall.cjs');
const { isTrustedIpcSender, isBesideDockSender } = require('./ipcTrust.cjs');
const { createBeside } = require('./beside.cjs');
const { createWorkspace } = require('./mcp/googleWorkspaceMcp.cjs');

// Child windows such as Google sign-in can inherit the preload. Only the orb's own
// page may reach the desktop bridge. The Beside call window may use the call
// channels and nothing else.
let trustedAppOrigin = 'http://localhost:3000';
let besideDock = null;
const BESIDE_DOCK_IPC = new Set([
  'beside:set-name',
  'beside:join',
  'beside:send',
  'beside:hangup',
  'beside:claim',
  'beside:dock-end',
  'beside:dock-size',
  'beside:dock-move',
]);
const trustedSender = (event) => isTrustedIpcSender(event, mainWindow, trustedAppOrigin);
const dockSender = (event, channel) => BESIDE_DOCK_IPC.has(channel) && isBesideDockSender(event, besideDock, trustedAppOrigin);
const rawIpcHandle = ipcMain.handle.bind(ipcMain);
const rawIpcOn = ipcMain.on.bind(ipcMain);
ipcMain.handle = (channel, listener) => rawIpcHandle(channel, (event, ...args) => {
  if (!trustedSender(event) && !dockSender(event, channel)) {
    console.warn(`[Security] Rejected ${channel} from an untrusted page.`);
    throw new Error('Rejected by FloatGPT: untrusted page.');
  }
  return listener(event, ...args);
});
ipcMain.on = (channel, listener) => rawIpcOn(channel, (event, ...args) => {
  if (!trustedSender(event) && !dockSender(event, channel)) {
    console.warn(`[Security] Rejected ${channel} from an untrusted page.`);
    return;
  }
  return listener(event, ...args);
});

// The dev orb is started by npm. When that console pipe closes, console.log throws
// EPIPE inside an IPC handler and Electron shows a main-process crash dialog.
for (const stream of [process.stdout, process.stderr]) {
  if (stream && typeof stream.on === 'function') {
    stream.on('error', (err) => {
      if (err && (err.code === 'EPIPE' || err.code === 'ERR_STREAM_DESTROYED')) return;
    });
  }
}
for (const name of ['log', 'info', 'warn', 'error', 'debug']) {
  const original = console[name].bind(console);
  console[name] = (...args) => {
    const first = args[0];
    if (typeof first === 'string' && /^(Closing session|Opening session|Session already |Removing old closed session|Migrating session to)/.test(first)) {
      return;
    }
    try {
      original(...args);
    } catch (err) {
      if (!err || (err.code !== 'EPIPE' && err.code !== 'ERR_STREAM_DESTROYED')) throw err;
    }
  };
}

// ─── Single Instance Lock ───────────────────────────────────
const gotTheSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotTheSingleInstanceLock) {
  // app.quit() is deferred until after ready, so a second launch still reached
  // window creation, failed both hotkeys the first copy already owns, and hit
  // "Access is denied" on the shared cache. Leave before any of that runs.
  const message = '[FloatGPT] Another FloatGPT is already open, so this copy is closing. The hotkeys stay with the one that is already running.\n';
  try { process.stderr.write(message); } catch (_) { /* stdio may be unavailable this early */ }
  try { app.exit(0); } catch (_) { process.exit(0); }
  return;
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    getSharedPrivacy().restore();
    mainWindow.focus();
  }
});

// ─── Constants ──────────────────────────────────────────────
const ORB_ELEMENT_SIZE = 56; // Matches w-14 (3.5rem) in Tailwind
const ORB_PAD = 8; // Increased padding to prevent glowing border/box-shadow clipping
const COLLAPSED_SIZE = ORB_ELEMENT_SIZE + ORB_PAD * 2; // 72px

let mainWindow = null;
let appServerUrl = 'http://localhost:3000';
let besideLobbyOpen = false;
let besideCallOpen = false;
let besideDockTicket = null;
let besideDockSizeName = 'rest';
function sendBeside(event) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('beside:event', event);
  if (besideDock && !besideDock.isDestroyed()) besideDock.webContents.send('beside:event', event);
}
function sendDockStatus() {
  const status = {
    open: besideCallOpen,
    size: besideDockSizeName,
  };
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('beside:dock', status);
  return status;
}
const besideHub = createBeside((event) => {
  sendBeside(event);
});
const workspaceHub = createWorkspace({ app, shell, safeStorage });
let windowNudge = 0;

function repaintTransparentWindow() {
  if (!mainWindow || mainWindow.isDestroyed() || process.platform !== 'win32') return;
  const token = ++windowNudge;
  const before = mainWindow.getBounds();
  mainWindow.setBounds({
    x: before.x,
    y: before.y,
    width: before.width + 1,
    height: before.height + 1
  });
  setTimeout(() => {
    if (token !== windowNudge || !mainWindow || mainWindow.isDestroyed()) return;
    const now = mainWindow.getBounds();
    if (now.width === before.width + 1 && now.height === before.height + 1 && now.x === before.x && now.y === before.y) {
      mainWindow.setBounds(before);
    }
  }, 50);
}
let googleAuthWindow = null;
let tray = null; // System tray icon
let trayModeEnabled = false; // Whether to keep running in tray when window closes
let yieldExternalFocus = false;
const DEFAULT_HOTKEY = 'CommandOrControl+Shift+Space';
let currentHotkey = DEFAULT_HOTKEY;
let preferAlwaysOnTop = true;

const HOTKEY_MODIFIERS = new Set(['CommandOrControl', 'Command', 'Control', 'Ctrl', 'Alt', 'Option', 'Shift', 'Super', 'Meta']);

function pinAlwaysOnTop() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!preferAlwaysOnTop) {
    mainWindow.setAlwaysOnTop(false);
    return;
  }
  mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
}

function isUsableAccelerator(hotkey) {
  const parts = normalizeHotkey(hotkey).split('+').filter(Boolean);
  if (parts.length < 2) return false;
  const key = parts[parts.length - 1];
  return parts.slice(0, -1).every((part) => HOTKEY_MODIFIERS.has(part)) && !HOTKEY_MODIFIERS.has(key);
}

function focusBlockPatterns(blocklist) {
  const urls = [];
  for (const raw of blocklist || []) {
    const host = String(raw).trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].replace(/^\*\./, '');
    if (!host || host.length < 3 || !host.includes('.')) continue;
    urls.push(`*://${host}/*`, `*://*.${host}/*`);
  }
  return urls;
}

function applyLoginItem(settings) {
  const systemLaunch = settings?.system?.launchOnStartup === true;
  const agentLaunch = settings?.desktopAgent?.autoStart === true;
  const openAtLogin = systemLaunch || agentLaunch;
  const hidden = openAtLogin && (
    settings?.desktopAgent?.startMinimized === true || (systemLaunch && !agentLaunch)
  );
  app.setLoginItemSettings({
    openAtLogin,
    openAsHidden: hidden,
    args: hidden ? ['--hidden'] : [],
  });
}

function applyFocusBlocklist(settings) {
  const { session } = require('electron');
  session.defaultSession.webRequest.onBeforeRequest(null);
  if (settings?.features?.focusModeEnabled === false) return;
  const urls = focusBlockPatterns(settings?.productivity?.focusBlocklist);
  if (!urls.length) return;
  session.defaultSession.webRequest.onBeforeRequest({ urls }, (_details, callback) => {
    callback({ cancel: true });
  });
}

const normalizeHotkey = (hotkey) => {
  if (typeof hotkey !== 'string') return DEFAULT_HOTKEY;

  const trimmed = hotkey.trim();
  if (!trimmed) return DEFAULT_HOTKEY;

  const tokens = trimmed
    .replace(/\s*\+\s*/g, '+')
    .split('+')
    .map(part => part.trim())
    .filter(Boolean);

  if (!tokens.length) return DEFAULT_HOTKEY;

  const aliases = {
    ctrl: 'Control',
    control: 'Control',
    commandorcontrol: 'CommandOrControl',
    controlorcommand: 'CommandOrControl',
    cmd: 'Command',
    command: 'Command',
    option: 'Alt',
    alt: 'Alt',
    shift: 'Shift',
    super: 'Command',
    space: 'Space',
    esc: 'Esc',
    escape: 'Esc',
  };

  const normalized = tokens.map(token => {
    const key = token.toLowerCase();
    return aliases[key] || token;
  });

  return normalized.join('+');
};

const togglePanelFromHotkey = () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (mainWindow.isVisible() && !getSharedPrivacy().isManuallyHidden()) {
    getSharedPrivacy().hideNow();
    return;
  }
  getSharedPrivacy().restore();
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.showInactive();

  if (process.platform === 'win32') {
    repaintTransparentWindow();
    mainWindow.focus();
    mainWindow.webContents.send('electron:toggle-panel');
  } else {
    mainWindow.focus();
    mainWindow.webContents.send('electron:toggle-panel');
  }
};

const registerRestoreHotkey = () => {
  try {
    if (globalShortcut.isRegistered(RESTORE_HOTKEY)) return true;
    const registered = globalShortcut.register(RESTORE_HOTKEY, () => {
      if (getSharedPrivacy().isManuallyHidden()) getSharedPrivacy().restore();
    });
    if (!registered) console.warn('[FloatGPT] Could not register screen-share restore hotkey Ctrl+Shift+H.');
    return registered;
  } catch (err) {
    console.warn('[FloatGPT] Could not register screen-share restore hotkey:', err.message);
    return false;
  }
};

const registerSummonHotkey = (hotkey) => {
    const nextHotkey = typeof hotkey === 'string' && hotkey.trim()
    ? normalizeHotkey(hotkey.trim())
    : 'CommandOrControl+Shift+Space';
  if (shortcutsConflict(nextHotkey)) {
    console.warn('[FloatGPT] Summon hotkey cannot use the screen-share restore shortcut.');
    return false;
  }
  const previousHotkey = currentHotkey;

  try {
    if (nextHotkey === previousHotkey && globalShortcut.isRegistered(previousHotkey)) {
      return true;
    }

    if (previousHotkey && previousHotkey !== nextHotkey) {
      globalShortcut.unregister(previousHotkey);
    }

    const registered = globalShortcut.register(nextHotkey, togglePanelFromHotkey);
    if (!registered) {
      if (previousHotkey && previousHotkey !== nextHotkey && !globalShortcut.isRegistered(previousHotkey)) {
        globalShortcut.register(previousHotkey, togglePanelFromHotkey);
      }
      console.warn(`[FloatGPT] Failed to register global hotkey: "${nextHotkey}" is invalid or already in use.`);
      return false;
    }

    currentHotkey = nextHotkey;
    console.log(`[FloatGPT] Global hotkey registered: Summon (${nextHotkey})`);
    return true;
  } catch (err) {
    console.warn(`[FloatGPT] Failed to register global hotkey:`, err.message);
    if (previousHotkey && previousHotkey !== nextHotkey && !globalShortcut.isRegistered(previousHotkey)) {
      try {
        globalShortcut.register(previousHotkey, togglePanelFromHotkey);
      } catch (restoreErr) {
        console.warn(`[FloatGPT] Failed to restore previous global hotkey:`, restoreErr.message);
      }
    }
    return false;
  }
};

// ─── Window Creation ────────────────────────────────────────
const net = require('net');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function canBind(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
}

// The installed app used to pick a new port on every launch. Chat and sign-in
// live in the browser store for that exact address, so a new port looked like
// a brand-new, empty account. Keep one port for the life of this install.
const STABLE_SERVER_PORT = 47321;

function newestLocalhostPort() {
  const root = path.join(app.getPath('userData'), 'IndexedDB');
  if (!fs.existsSync(root)) return null;
  let best = null;
  let bestTime = 0;
  for (const name of fs.readdirSync(root)) {
    const match = name.match(/^http_localhost_(\d+)\.indexeddb/i);
    if (!match) continue;
    const port = Number(match[1]);
    if (!Number.isInteger(port) || port < 1024) continue;
    let time = 0;
    try { time = fs.statSync(path.join(root, name)).mtimeMs; } catch { time = 0; }
    if (time >= bestTime) {
      bestTime = time;
      best = port;
    }
  }
  return best;
}

async function resolvePackagedPort() {
  const file = path.join(app.getPath('userData'), 'listen-port.json');
  let port = STABLE_SERVER_PORT;
  let locked = false;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Number.isInteger(saved.port) && saved.port > 1024 && saved.port < 65536) {
      port = saved.port;
      locked = true;
    }
  } catch {}
  const previous = newestLocalhostPort();
  if (!locked && previous) port = previous;
  // A saved login lives on one address. If that address is busy for a moment
  // after shutdown, wait for it. A fresh random port would look logged out.
  const keepThisAddress = locked || previous != null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    if (await canBind(port)) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (!(await canBind(port)) && !keepThisAddress) {
    port = await getFreePort();
  }
  try { fs.writeFileSync(file, JSON.stringify({ port })); } catch {}
  return port;
}

function createWindow(serverUrl) {
  const { width: screenW, height: screenH } =
    screen.getPrimaryDisplay().workAreaSize;

  mainWindow = new BrowserWindow({
    width: COLLAPSED_SIZE,
    height: COLLAPSED_SIZE,
    x: screenW - COLLAPSED_SIZE - 40,
    y: screenH - COLLAPSED_SIZE - 40,
    transparent: true,
    backgroundColor: '#00000000',
    thickFrame: false,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false, // Prevent invisible window bug on Windows
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      zoomFactor: 1.0,
    },
  });

  pinAlwaysOnTop();
  mainWindow.setTitle('FloatGPT');
  mainWindow.setSkipTaskbar(true);
  mainWindow.on('page-title-updated', (event) => {
    event.preventDefault();
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setTitle('FloatGPT');
    mainWindow.setSkipTaskbar(true);
  });
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  mainWindow.on('blur', () => {
    // Glance hides the orb on purpose. Re-pinning always-on-top here puts FloatGPT
    // back in front of the screen capture, so the model only sees itself.
    if (yieldExternalFocus || global.__floatGlance) return;
    // A Google window owned by this transparent orb paints blank on Windows.
    // Leave the orb behind that window until sign-in closes.
    if (googleAuthWindow && !googleAuthWindow.isDestroyed()) return;
    // A WhatsApp toast blurs this window. Pinning again would pull the orb forward.
    if (mainWindow.isAlwaysOnTop()) return;
    pinAlwaysOnTop();
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowed = permission === 'media' ||
      permission === 'camera' ||
      permission === 'microphone' ||
      permission === 'audio-capture' ||
      permission === 'clipboard-read' ||
      permission === 'clipboard-sanitized-write';
    callback(allowed);
  });
  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    return permission === 'media' ||
      permission === 'camera' ||
      permission === 'microphone' ||
      permission === 'audio-capture' ||
      permission === 'clipboard-read' ||
      permission === 'clipboard-sanitized-write';
  });

  // Provide a native context menu for cut/copy/paste
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const menuTemplate = [];
    if (params.selectionText && params.selectionText.trim().length > 0) {
      menuTemplate.push({ label: 'Copy', role: 'copy' });
    }
    if (params.isEditable) {
      menuTemplate.push(
        { label: 'Cut', role: 'cut' },
        { label: 'Paste', role: 'paste' },
        { label: 'Select All', role: 'selectAll' }
      );
    }
    if (menuTemplate.length > 0) {
      const menu = Menu.buildFromTemplate(menuTemplate);
      menu.popup({ window: mainWindow });
    }
  });

  // Prompt macOS system permission for microphone if running on macOS
  if (process.platform === 'darwin' && systemPreferences && systemPreferences.askForMediaAccess) {
    systemPreferences.askForMediaAccess('microphone').catch((err) => {
      console.warn('[macOS Mic Permission Error]:', err);
    });
  }

  // ─── External Navigation & Window Open Security ───────────────
  const isGoogleAuthUrl = (url) => {
    if (url === 'about:blank') return true;
    try {
      const host = new URL(url).hostname;
      return host === 'accounts.google.com'
        || host === 'apis.google.com'
        || host === 'accounts.youtube.com'
        || host.endsWith('.google.com')
        || host.endsWith('.gstatic.com')
        || host.endsWith('.firebaseapp.com')
        || host.endsWith('.web.app');
    } catch {
      return false;
    }
  };

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isGoogleAuthUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 500,
          height: 740,
          show: true,
          center: true,
          autoHideMenuBar: true,
          backgroundColor: '#ffffff',
          skipTaskbar: false,
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
          },
        },
      };
    }
    if (/^(https?|whatsapp):\/\//i.test(url) || /^whatsapp:/i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-create-window', (child) => {
    googleAuthWindow = child;
    const agent = child.webContents.getUserAgent().replace(/\sElectron\/\S+/g, '');
    child.webContents.setUserAgent(agent);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setAlwaysOnTop(false);
    const bringForward = () => {
      if (child.isDestroyed()) return;
      child.show();
      child.focus();
    };
    child.once('ready-to-show', bringForward);
    child.webContents.once('did-finish-load', bringForward);
    child.on('closed', () => {
      if (googleAuthWindow === child) googleAuthWindow = null;
      if (mainWindow && !mainWindow.isDestroyed() && !getSharedPrivacy().isManuallyHidden()) {
        pinAlwaysOnTop();
      }
    });
  });

  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    try {
      const parsedCurrent = new URL(serverUrl);
      const parsedTarget = new URL(navigationUrl);
      if (parsedTarget.origin !== parsedCurrent.origin) {
        event.preventDefault();
        if (/^https?:\/\//i.test(navigationUrl)) {
          shell.openExternal(navigationUrl);
        }
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.loadURL(serverUrl);

  // ─── Prevent Window Zooming ─────────────────────────────────
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.webContents.setZoomFactor(1.0);
    mainWindow.webContents.setVisualZoomLevelLimits(1, 1);
  });
  mainWindow.webContents.on('zoom-changed', (event) => {
    event.preventDefault();
  });
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.control || input.meta) {
      if (['+', '=', '-'].includes(input.key)) {
        event.preventDefault();
      }
    }
  });

  // Force paint before showing to fix Windows transparency rendering bugs
  mainWindow.once('ready-to-show', () => {
    // If launched on startup silently by the OS (via Squirrel / openAsHidden)
    if (process.argv.includes('--hidden')) {
      // Keep hidden. React will mount and register the hotkey so the user can summon it.
    } else {
      mainWindow.show();
    }
  });

  mainWindow.on('closed', () => {
    besideCallOpen = false;
    besideDockTicket = null;
    besideHub.stop();
    mainWindow = null;
    const dock = besideDock;
    besideDock = null;
    if (dock && !dock.isDestroyed()) dock.close();
  });
}

// ─── App Lifecycle ──────────────────────────────────────────
// On Linux, hardware acceleration must be disabled for transparency
if (process.platform === 'linux') {
  app.disableHardwareAcceleration();
}

const INSTALL_STATS_URL = process.env.FLOATGPT_STATS_URL || 'https://floatgpt.vercel.app/api/stats/install';

function reportInstallOnce() {
  if (process.env.FLOATGPT_NO_TELEMETRY === '1') return;
  const file = path.join(app.getPath('userData'), 'install-report.json');
  let record = {};
  try { record = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const installId = record.installId || crypto.randomUUID();
  const mode = app.isPackaged ? 'packaged' : 'source';
  const today = new Date().toISOString().slice(0, 10);
  if (record.reported && record.lastDay === today && record.lastVersion === app.getVersion() && record.lastMode === mode) {
    return;
  }
  const platform = process.platform === 'darwin' ? 'mac' : process.platform === 'linux' ? 'linux' : 'win';
  const body = JSON.stringify({ installId, platform, version: app.getVersion(), mode });
  fetch(INSTALL_STATS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(8000),
  }).then(async (response) => {
    if (!response.ok) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({
        installId,
        reported: true,
        lastDay: today,
        lastVersion: app.getVersion(),
        lastMode: mode,
      }),
    );
  }).catch(() => {});
  if (!record.installId) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ installId, reported: false }));
    } catch {}
  }
}

// Beside trades the hidden .local address for the laptop's real private address,
// so two orbs on the same network can connect with no public relay.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

app.whenReady().then(async () => {
  let serverUrl = process.env.ELECTRON_DEV_URL || 'http://localhost:3000';
  
  if (app.isPackaged) {
    const port = await resolvePackagedPort();
    process.env.FLOATGPT_PORT = port;
    process.env.NODE_ENV = 'production';
    
    try {
      require(path.join(__dirname, '../dist/server.cjs'));
      serverUrl = `http://localhost:${port}`;
      console.log(`[FloatGPT] Internal Express server spawned on port ${port}`);
    } catch (err) {
      console.error('[FloatGPT] Failed to start internal Express server:', err);
    }
  }
  appServerUrl = serverUrl;
  try {
    trustedAppOrigin = new URL(serverUrl).origin;
  } catch {}

  app.on('browser-window-created', (_event, win) => {
    getSharedPrivacy().protectWindow(win);
    win.on('show', () => {
      if (!win.isDestroyed()) getSharedPrivacy().protectWindow(win);
    });
  });
  screen.on('display-metrics-changed', () => {
    getSharedPrivacy().reapply();
  });

  createWindow(serverUrl);
  getSharedPrivacy().reapply();
  reportInstallOnce();
  try {
    baileysBridge.init({
      sessionDir: path.join(app.getPath('userData'), 'baileys-session'),
      notify: (status) => {
        try {
          if (!mainWindow || mainWindow.isDestroyed()) return;
          // The bell updates in place. A message must not show, focus, or restore the orb.
          mainWindow.webContents.send('whatsapp:linked', status);
        } catch {}
      }
    });
    baileysBridge.resumeIfSaved().catch(() => {});
  } catch (err) {
    console.warn('[WhatsApp] Link bridge did not start:', err?.message || err);
  }

  const guardian = require('./guardian.cjs');
  guardian.init(mainWindow);

  ipcMain.on('electron:sync-state', (_event, state) => {
    guardian.updateState(state);
  });

  // ─── Feature 1: Global Hotkey (Summon) ──────────────────────
  registerSummonHotkey(currentHotkey);
  registerRestoreHotkey();

  // ─── Aggressive Sleep/Wake Recovery ─────────────────────────
  powerMonitor.on('suspend', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      // Only hide if it was visible, to prevent graphical glitches during sleep
      if (mainWindow.isVisible()) {
        mainWindow.hide();
      }
    }
  });

  powerMonitor.on('resume', () => {
    // 1. Re-register global hotkey (OS can sometimes drop hooks during sleep)
    globalShortcut.unregisterAll();
    setTimeout(() => {
      registerSummonHotkey(currentHotkey);
      registerRestoreHotkey();
      getSharedPrivacy().reapply();
    }, 1000); // Small delay ensures OS is fully awake

    if (mainWindow && !mainWindow.isDestroyed()) {
      // 2. If the user had it hidden before sleep, DO NOT force it to show!
      if (getSharedPrivacy().isManuallyHidden()) return;

      // Re-apply top-level settings after waking from sleep
      pinAlwaysOnTop();
      mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      
      if (process.platform === 'win32') {
        repaintTransparentWindow();
        mainWindow.showInactive();
        mainWindow.setOpacity(0.99);
        mainWindow.show();
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setOpacity(1);
        }, 50);
      } else {
        // macOS: Quartz compositor repaints cleanly without resize jitter
        mainWindow.showInactive();
      }
    }
  });

  // Backup recovery for Windows DWM unlock hook
  powerMonitor.on('unlock-screen', () => {
    globalShortcut.unregisterAll();
    setTimeout(() => {
      registerSummonHotkey(currentHotkey);
      registerRestoreHotkey();
      getSharedPrivacy().reapply();
    }, 500);
  });
});

app.on('will-quit', () => {
  besideLobbyOpen = false;
  besideCallOpen = false;
  const dock = besideDock;
  besideDock = null;
  besideDockTicket = null;
  if (dock && !dock.isDestroyed()) dock.destroy();
  besideHub.stop();
  workspaceHub.stop();
  // Unregister all global shortcuts to prevent OS-level leaks
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  // If tray mode is enabled, don't quit — stay in background
  if (trayModeEnabled && tray) {
    console.log('[FloatGPT] All windows closed, running in tray mode');
    return;
  }
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    // If reactivating (e.g. macOS dock), we assume the internal server is already running,
    // so we can just reuse the env variable.
    const port = process.env.FLOATGPT_PORT || 3000;
    createWindow(`http://localhost:${port}`);
  }
});

// ─── IPC Handlers ───────────────────────────────────────────

ipcMain.on('apply-settings', (event, settings) => {
  if (!settings) return;
  
  try {
    // 1. Launch on Startup. One writer, so the Flow Agent switch cannot clear this one.
    applyLoginItem(settings);

    // 2. Always on Top (default true for floating assistant)
    preferAlwaysOnTop = settings.system?.alwaysOnTop !== false;
    pinAlwaysOnTop();

    // 3. Global Hotkey. A half-typed shortcut must not unregister the working one.
    if (settings.system?.globalHotkey && isUsableAccelerator(settings.system.globalHotkey)) {
      const normalized = normalizeHotkey(settings.system.globalHotkey);
      if (normalized !== currentHotkey) {
        registerSummonHotkey(normalized);
      }
    }

    // 4. Block the listed sites inside this app only. One listener, replaced on each save.
    applyFocusBlocklist(settings);

  } catch (err) {
    console.error('[FloatGPT] Error applying settings:', err);
  }
});

/**
 * Returns the current window position on screen.
 */
ipcMain.handle('electron:get-window-position', () => {
  if (!mainWindow) return { x: 0, y: 0 };
  const [x, y] = mainWindow.getPosition();
  return { x, y };
});

function refreshTransparentWindow() {
  if (!mainWindow || mainWindow.isDestroyed() || process.platform !== 'win32') return;
  mainWindow.setBackgroundColor('#00000000');
  try { mainWindow.setOpacity(0.99); } catch {}
  setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try { mainWindow.setOpacity(1); } catch {}
    mainWindow.setBackgroundColor('#00000000');
  }, 40);
}

ipcMain.on('set-ignore-mouse-events', (event, ignore, options) => {
  if (mainWindow) {
    mainWindow.setIgnoreMouseEvents(ignore, options);
    if (!ignore) refreshTransparentWindow();
  }
});

/**
 * Forcefully unhides the window if the user hid it via hotkey (used for emergencies and deadlines).
 */
ipcMain.handle('electron:force-show', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    getSharedPrivacy().restore();
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.showInactive();
    pinAlwaysOnTop();
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    return { success: true };
  }
  return { success: false };
});



ipcMain.handle('electron:open-external', async (_event, url) => {
  if (typeof url !== 'string') return false;
  const trimmedUrl = url.trim();
  if (!/^(https?|whatsapp):\/\//i.test(trimmedUrl) && !/^whatsapp:/i.test(trimmedUrl)) return false;
  await shell.openExternal(trimmedUrl);
  return true;
});

/**
 * Sets the current window position on screen without clamping (allows smooth dragging anywhere)
 */
ipcMain.on('electron:set-window-position', (_event, payload) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const current = mainWindow.getBounds();
  const x = Math.round(Number.isFinite(Number(payload?.x)) ? Number(payload.x) : current.x);
  const y = Math.round(Number.isFinite(Number(payload?.y)) ? Number(payload.y) : current.y);
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  const hasExplicitSize = payload?.width != null || payload?.height != null;
  if (!hasExplicitSize) {
    if (current.x === x && current.y === y) return;
    mainWindow.setPosition(x, y);
    return;
  }
  const width = Math.max(72, Math.round(Number(payload?.width) || current.width));
  const height = Math.max(72, Math.round(Number(payload?.height) || current.height));
  if (current.x === x && current.y === y && current.width === width && current.height === height) return;
  mainWindow.setBounds({ x, y, width, height });
});

/**
 * Checks if the window is outside the boundaries of its current monitor.
 * If it is entirely outside or trapped in a dead zone, snaps it safely back inside.
 */
ipcMain.handle('electron:snap-to-bounds', (_event, orbParams) => {
  if (!mainWindow) return;
  const bounds = mainWindow.getBounds();
  
  // Find which display contains the center of the window (or is closest to it)
  const centerX = bounds.x + Math.round(bounds.width / 2);
  const centerY = bounds.y + Math.round(bounds.height / 2);
  const nearestDisplay = screen.getDisplayNearestPoint({ x: centerX, y: centerY });
  
  const { x: areaX, y: areaY, width: areaW, height: areaH } = nearestDisplay.workArea;

  let snappedX, snappedY;

  if (orbParams) {
    // Clamp the window so the ORB is fully visible, allowing the panel to go off-screen
    const { orbX, orbY, orbSize } = orbParams;
    const orbAbsX = bounds.x + orbX;
    const orbAbsY = bounds.y + orbY;
    
    const snappedOrbX = Math.max(areaX, Math.min(orbAbsX, areaX + areaW - orbSize));
    const snappedOrbY = Math.max(areaY, Math.min(orbAbsY, areaY + areaH - orbSize));
    
    snappedX = bounds.x + (snappedOrbX - orbAbsX);
    snappedY = bounds.y + (snappedOrbY - orbAbsY);
  } else {
    // Classic full-window clamp
    snappedX = Math.max(areaX, Math.min(bounds.x, areaX + areaW - bounds.width));
    snappedY = Math.max(areaY, Math.min(bounds.y, areaY + areaH - bounds.height));
  }

  if (snappedX !== bounds.x || snappedY !== bounds.y) {
    mainWindow.setPosition(snappedX, snappedY);
  }
});

/**
 * Returns the primary display work area dimensions.
 */
ipcMain.handle('electron:get-screen-size', () => {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return { width, height };
});

// ─── Feature 5: Multi-Monitor Snap Physics ────────────────────
/**
 * Returns all connected displays with their bounds and work areas.
 */
ipcMain.handle('electron:get-all-displays', () => {
  return screen.getAllDisplays().map(d => ({
    id: d.id,
    bounds: d.bounds,
    workArea: d.workArea,
    scaleFactor: d.scaleFactor,
  }));
});

/**
 * Returns the display nearest to the current window center.
 */
ipcMain.handle('electron:get-nearest-display', () => {
  if (!mainWindow) {
    const primary = screen.getPrimaryDisplay();
    return { bounds: primary.bounds, workArea: primary.workArea };
  }
  const [wx, wy] = mainWindow.getPosition();
  const [ww, wh] = mainWindow.getSize();
  const centerX = wx + Math.round(ww / 2);
  const centerY = wy + Math.round(wh / 2);
  const nearest = screen.getDisplayNearestPoint({ x: centerX, y: centerY });
  return { bounds: nearest.bounds, workArea: nearest.workArea };
});

/**
 * Resizes and repositions the window so the orb stays at its
 * current screen position while the panel expands/collapses.
 * Now uses the NEAREST display instead of always the primary display.
 */
ipcMain.handle('electron:resize-window', (_event, params) => {
  if (!mainWindow) return;
  windowNudge += 1;

  const { width, height, panelOnLeft, panelOnTop, collapsing } = params;
  const [currentX, currentY] = mainWindow.getPosition();
  const [currentW, currentH] = mainWindow.getSize();

  // Use the nearest display for multi-monitor awareness
  const centerX = currentX + Math.round(currentW / 2);
  const centerY = currentY + Math.round(currentH / 2);
  const nearestDisplay = screen.getDisplayNearestPoint({ x: centerX, y: centerY });
  const { x: areaX, y: areaY, width: screenW, height: screenH } = nearestDisplay.workArea;

  let newX = currentX;
  let newY = currentY;

  if (collapsing) {
    if (panelOnLeft) newX = currentX + (currentW - width);
    if (panelOnTop) newY = currentY + (currentH - height);
  } else {
    if (panelOnLeft) newX = currentX - (width - currentW);
    if (panelOnTop) newY = currentY - (height - currentH);
  }

  // Clamp to the nearest display's work area bounds (not just primary)
  newX = Math.max(areaX, Math.min(newX, areaX + screenW - width));
  newY = Math.max(areaY, Math.min(newY, areaY + screenH - height));

  mainWindow.setBounds({
    x: Math.round(newX),
    y: Math.round(newY),
    width: Math.round(width),
    height: Math.round(height),
  });
  if (!collapsing) refreshTransparentWindow();
  getSharedPrivacy().reapply();
});

ipcMain.handle('electron:set-call-bounds', (_event, bounds) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const width = Math.max(72, Math.round(Number(bounds?.width) || 72));
  const height = Math.max(72, Math.round(Number(bounds?.height) || 72));
  const display = screen.getDisplayNearestPoint({
    x: Math.round(Number(bounds?.x) || 0),
    y: Math.round(Number(bounds?.y) || 0),
  });
  const area = display.workArea;
  const x = Math.max(area.x, Math.min(Math.round(Number(bounds?.x) || 0), area.x + area.width - width));
  const y = Math.max(area.y, Math.min(Math.round(Number(bounds?.y) || 0), area.y + area.height - height));
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  mainWindow.setBounds({ x, y, width, height });
});

// ─── Feature 4: Desktop Screenshot Vision ─────────────────────
/**
 * Captures a screenshot of the primary screen.
 * Temporarily hides the FloatGPT window so it doesn't capture itself.
 * Returns a base64-encoded PNG data URL.
 */
ipcMain.handle('electron:capture-region', async (_event, rect) => {
  return desktopContext.captureRegion(mainWindow, rect);
});

ipcMain.handle('electron:ocr-image', async (_event, dataUrl) => {
  return desktopContext.ocrImage(dataUrl);
});

ipcMain.handle('electron:capture-screenshot', async () => {
  if (!mainWindow) return null;
  const privacy = getSharedPrivacy();
  const hidden = privacy.beginCaptureHide();

  try {
    if (process.platform === 'darwin' && typeof systemPreferences.getMediaAccessStatus === 'function') {
      const status = systemPreferences.getMediaAccessStatus('screen');
      if (status === 'denied' || status === 'restricted') {
        console.warn('[FloatGPT] macOS Screen Recording permission is not granted (status:', status, '). Please enable Screen Recording for FloatGPT in System Settings -> Privacy & Security -> Screen Recording.');
      }
    }

    await new Promise(resolve => setTimeout(resolve, 150));

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1920, height: 1080 },
    });

    if (!sources || sources.length === 0) {
      if (process.platform === 'darwin') {
        console.warn('[FloatGPT] No screen capture sources returned. Ensure Screen Recording permission is allowed in macOS System Settings.');
      }
      return null;
    }

    return sources[0].thumbnail.toDataURL();
  } catch (err) {
    console.error('[FloatGPT] Screenshot capture failed:', err);
    return null;
  } finally {
    privacy.endCaptureHide(hidden);
    if (!privacy.isManuallyHidden() && mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.focus(); } catch {}
    }
  }
});

ipcMain.handle('electron:save-screen-pdf', async () => {
  if (!mainWindow) return { ok: false };
  const privacy = getSharedPrivacy();
  const hidden = privacy.beginCaptureHide();
  try {
    await new Promise((resolve) => setTimeout(resolve, 180));
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const scale = display.scaleFactor || 1;
    let width = Math.max(1, Math.round(display.size.width * scale));
    let height = Math.max(1, Math.round(display.size.height * scale));
    const edge = Math.max(width, height);
    if (edge > 1600) {
      const ratio = 1600 / edge;
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width, height },
    });
    const match = sources.find((source) => source.display_id && String(source.display_id) === String(display.id)) || sources[0];
    if (!match || match.thumbnail.isEmpty()) return { ok: false };
    const image = match.thumbnail;
    const size = image.getSize();
    const pdf = jpegToPdf(image.toJPEG(82), size.width, size.height);
    const downloads = app.getPath('downloads');
    let name = screenPdfName(new Date());
    let full = path.join(downloads, name);
    if (fs.existsSync(full)) {
      name = name.replace(/\.pdf$/i, `-${Date.now()}.pdf`);
      full = path.join(downloads, name);
    }
    fs.writeFileSync(full, pdf);
    try { shell.showItemInFolder(full); } catch {}
    return { ok: true, file: name };
  } catch (err) {
    console.error('[FloatGPT] Screen PDF failed:', err);
    return { ok: false };
  } finally {
    privacy.endCaptureHide(hidden);
  }
});

ipcMain.handle('privacy:get-state', () => getSharedPrivacy().getState());

ipcMain.handle('privacy:set-exclude', (_event, enabled) => {
  if (typeof enabled !== 'boolean') return getSharedPrivacy().getState();
  return getSharedPrivacy().setExcludeFromCapture(enabled);
});

ipcMain.handle('privacy:hide-now', () => getSharedPrivacy().hideNow());

ipcMain.handle('privacy:restore', () => getSharedPrivacy().restore());

// ─── Flow Agent IPC Handlers ──────────────────────────────────────

/**
 * Execute a Flow command (open app, search web, etc.)
 */
ipcMain.handle('flow:open-app', async (_event, appName) => {
  console.log(`[Flow] Opening app: ${appName}`);
  return osActions.openApp(appName);
});

ipcMain.handle('flow:open-url', async (_event, url, opts) => {
  console.log(`[Flow] Opening URL: ${url}`);
  // Do not hide the orb here. Hiding this topmost window makes Windows
  // restore a maximized browser, which looks like the screen was minimized.
  const win = mainWindow;
  const keepOnTop = !!(win && !win.isDestroyed() && win.isAlwaysOnTop());
  if (win && !win.isDestroyed() && !getSharedPrivacy().isManuallyHidden()) {
    yieldExternalFocus = true;
    try { win.setAlwaysOnTop(false); } catch {}
    try { win.blur(); } catch {}
  }
  try {
    return await osActions.openUrl(url, opts || {});
  } finally {
    yieldExternalFocus = false;
    if (win && !win.isDestroyed() && keepOnTop && !getSharedPrivacy().isManuallyHidden()) {
      try { win.setAlwaysOnTop(true, 'screen-saver', 1); } catch {}
    }
  }
});

ipcMain.handle('flow:search-web', async (_event, query) => {
  console.log(`[Flow] Searching web: ${query}`);
  return osActions.searchWeb(query);
});

ipcMain.handle('flow:focus-window', async (_event, title) => {
  console.log(`[Flow] Focusing window: ${title}`);
  return osActions.focusWindow(title);
});

ipcMain.handle('flow:check-python', async () => {
  return osActions.checkPython();
});

let yieldedForInput = null;

async function yieldOrbForExternalInput() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (getSharedPrivacy().isManuallyHidden()) return;
  yieldExternalFocus = true;
  yieldedForInput = getSharedPrivacy().beginCaptureHide();
  await new Promise((r) => setTimeout(r, 450));
}

function restoreOrbAfterExternalInput() {
  yieldExternalFocus = false;
  if (yieldedForInput) {
    getSharedPrivacy().endCaptureHide(yieldedForInput);
    yieldedForInput = null;
  }
}

async function approvedInMain(script, verdict) {
  const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
  const preview = script.length > 900 ? `${script.slice(0, 900)}\n…` : script;
  const { response } = await dialog.showMessageBox(parent, {
    type: 'warning',
    title: 'FloatGPT',
    message: `Run this command? ${verdict.category}`,
    detail: `${verdict.reason}\n\n${preview}`,
    buttons: ['Cancel', 'Run'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  });
  return response === 1;
}

ipcMain.handle('flow:execute-script', async (_event, script, options) => {
  if (typeof script !== 'string') return { success: false, output: 'No executable script provided.' };
  const verdict = assessOsScript(script);
  let confirmed = false;
  if (verdict.needsConfirmation && options?.confirmed === true) {
    confirmed = await approvedInMain(script, verdict);
    if (!confirmed) return { success: false, output: 'Cancelled.' };
  }
  const yieldFocus = /SendKeys|keybd_event|keystroke return/i.test(script);
  if (yieldFocus) await yieldOrbForExternalInput();
  try {
    console.log(`[Flow] Executing OS Script...`);
    return await osActions.executeScript(script, { confirmed });
  } finally {
    if (yieldFocus) restoreOrbAfterExternalInput();
  }
});

ipcMain.handle('flow:type-text', async (_event, text, target) => {
  await yieldOrbForExternalInput();
  try {
    if (target === 'chat') return await osActions.typeIntoEditorChat(text);
    return await osActions.typeIntoForeground(text);
  } finally {
    restoreOrbAfterExternalInput();
  }
});

ipcMain.handle('flow:editor-terminal', async () => {
  await yieldOrbForExternalInput();
  try {
    return await osActions.openEditorTerminal();
  } finally {
    restoreOrbAfterExternalInput();
  }
});

ipcMain.handle('hands:run', async (_event, job) => {
  await yieldOrbForExternalInput();
  try {
    return await hands.run(job);
  } catch (err) {
    return { ok: false, reason: 'failed', error: err?.message || 'Hands failed.' };
  } finally {
    restoreOrbAfterExternalInput();
  }
});

ipcMain.handle('flow:write-user-file', async (_event, opts) => {
  return osActions.writeUserFile(opts || {});
});


ipcMain.handle('flow:get-status', async () => {
  return {
    trayMode: trayModeEnabled,
    platform: process.platform,
  };
});

ipcMain.handle('whatsapp:send', async (_event, payload) => {
  const phone = String(payload?.phone || '').replace(/\D/g, '');
  const text = String(payload?.text || '');
  if (!phone || !text) {
    return { success: false, error: 'Missing phone or message text.' };
  }
  try {
    return await whatsappWeb.sendMessage(phone, text);
  } catch (err) {
    return { success: false, error: err.message || 'WhatsApp Web session failed.' };
  }
});

ipcMain.handle('whatsapp:status', async () => {
  try {
    return await whatsappWeb.readStatus();
  } catch {
    return { ready: false, loggedIn: false, qr: false, open: false };
  }
});

ipcMain.handle('whatsapp:open-session', async () => {
  try {
    return await whatsappWeb.openSession();
  } catch (err) {
    return { error: err.message || 'Could not open WhatsApp Web session.' };
  }
});

ipcMain.handle('whatsapp:close-session', async () => {
  return whatsappWeb.closeSession();
});

ipcMain.handle('whatsapp:link', async () => {
  try {
    return await baileysBridge.link();
  } catch (err) {
    return { ok: false, linked: false, error: err?.message || 'WhatsApp link did not start.' };
  }
});

ipcMain.handle('whatsapp:unlink', async () => {
  try {
    return await baileysBridge.unlink();
  } catch (err) {
    return { ok: false, linked: false, error: err?.message || 'WhatsApp link could not be removed.' };
  }
});

ipcMain.handle('whatsapp:linked-status', async () => {
  try {
    return baileysBridge.status();
  } catch {
    return { ok: false, linked: false, saved: false, recent: [] };
  }
});

function closeBesideCall() {
  besideCallOpen = false;
  besideDockTicket = null;
  besideDockSizeName = 'rest';
  const win = besideDock;
  besideDock = null;
  try { besideHub.hangup(); } catch { /* already quiet */ }
  if (!besideLobbyOpen) {
    try { besideHub.stop(); } catch { /* already quiet */ }
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send('beside:local-end'); } catch { /* the page may already be gone */ }
  }
  if (win && !win.isDestroyed()) win.close();
  sendDockStatus();
}

ipcMain.handle('beside:lobby', async (_event, open) => {
  besideLobbyOpen = !!open;
  if (!besideLobbyOpen && !besideCallOpen) besideHub.stop();
  return { ok: true, dock: sendDockStatus() };
});

ipcMain.handle('beside:open-dock', async (_event, payload) => {
  const action = payload?.action === 'guest' ? 'guest' : 'host';
  const code = String(payload?.code || '').replace(/\D/g, '').slice(0, 6);
  const name = String(payload?.name || 'Float').slice(0, 32);
  if (action === 'guest' && code.length !== 6) return { ok: false, error: 'Enter the 6-digit code.' };
  if (besideCallOpen) {
    if (besideDockSizeName === 'mini') besideDockSizeName = 'rest';
    sendDockStatus();
    return { ok: true, already: true, code: besideHub.code() };
  }
  const started = await besideHub.start(name);
  if (!started?.ok) return { ok: false, error: started?.error || 'Beside could not listen on this network.' };
  besideDockTicket = { action, code, name: started.name || name };
  besideDockSizeName = 'rest';
  besideCallOpen = true;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setTitle('FloatGPT');
    mainWindow.setSkipTaskbar(true);
  }
  const leftover = besideDock;
  besideDock = null;
  if (leftover && !leftover.isDestroyed()) leftover.close();
  sendDockStatus();
  return { ok: true, code: besideHub.code() };
});

ipcMain.handle('beside:claim', () => {
  const ticket = besideDockTicket || { action: 'host', code: '', name: 'Float' };
  return {
    ok: true,
    action: ticket.action === 'guest' ? 'guest' : 'host',
    code: ticket.code || '',
    name: ticket.name || 'Float',
    ownCode: besideHub.code(),
  };
});

ipcMain.handle('beside:dock-end', async () => {
  closeBesideCall();
  return { ok: true };
});

ipcMain.handle('beside:dock-status', async () => sendDockStatus());

ipcMain.handle('beside:dock-show', async () => {
  if (!besideCallOpen) return { ok: false, size: besideDockSizeName };
  if (besideDockSizeName === 'mini') besideDockSizeName = 'rest';
  sendDockStatus();
  return { ok: true, size: besideDockSizeName };
});

ipcMain.handle('beside:dock-size', async (_event, name) => {
  const key = name === 'mini' || name === 'large' ? name : 'rest';
  if (!besideCallOpen) return { ok: false, size: besideDockSizeName };
  besideDockSizeName = key;
  sendDockStatus();
  return { ok: true, size: besideDockSizeName };
});

ipcMain.on('beside:dock-move', () => {
  /* The picture is part of the orb window, so the orb drag moves it. */
});

ipcMain.handle('beside:start', async (_event, name) => besideHub.start(name));
ipcMain.handle('beside:stop', async () => besideHub.stop());
ipcMain.handle('beside:set-name', async (_event, name) => besideHub.setName(name));
ipcMain.handle('beside:call', async (_event, target) => besideHub.call(target || {}));
ipcMain.handle('beside:join', async (_event, code) => besideHub.join(code));
ipcMain.handle('beside:new-code', async () => besideHub.newCode());
ipcMain.handle('beside:send', async (_event, message) => besideHub.send(message));
ipcMain.handle('beside:hangup', async () => besideHub.hangup());

ipcMain.handle('whatsapp:send-linked', async (_event, payload) => {
  try {
    return await baileysBridge.sendText(payload?.phone, payload?.text);
  } catch (err) {
    return { success: false, linked: false, error: err?.message || 'WhatsApp did not send that message.' };
  }
});

ipcMain.handle('desktop:glance', async (_event, opts) => {
  try {
    return await desktopContext.gatherGlance({
      includeScreenshot: opts?.includeScreenshot !== false,
      includeFolder: opts?.includeFolder !== false,
      forceDesktop: !!opts?.forceDesktop
    });
  } catch (err) {
    return { ok: false, error: err.message || 'Desktop glance failed.' };
  }
});

const { execFile: execFileCmd } = require('child_process');

ipcMain.handle('os:snapshot', async (_event, kind, options) => {
  try {
    return await systemDiagnostics.snapshot(kind || 'system', options);
  } catch (err) {
    return { ok: false, error: err.message || 'Diagnostics failed' };
  }
});

ipcMain.handle('dialog:open-directory', async () => {
  try {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
    const result = await dialog.showOpenDialog(parent, {
      properties: ['openDirectory'],
      title: 'Select Project Directory for DevDesk',
    });
    if (result.canceled || !result.filePaths || !result.filePaths.length) return null;
    return result.filePaths[0];
  } catch (err) {
    return null;
  }
});

function resolveSafeCwd(targetDir) {
  try {
    if (targetDir && typeof targetDir === 'string' && targetDir.trim()) {
      const clean = targetDir.trim();
      if (fs.existsSync(clean)) return clean;
    }
  } catch {}
  return process.cwd();
}

ipcMain.handle('git:status', async (_event, targetDir) => {
  const cwd = resolveSafeCwd(targetDir);
  return new Promise((resolve) => {
    try {
      execFileCmd('git', ['status', '--porcelain=v1', '-b'], { cwd, timeout: 5000 }, (err, stdout, stderr) => {
        if (err) return resolve({ ok: false, isRepo: false, error: stderr || err.message });
        resolve({ ok: true, isRepo: true, output: stdout });
      });
    } catch (err) {
      resolve({ ok: false, isRepo: false, error: err.message });
    }
  });
});

ipcMain.handle('git:diff', async (_event, targetDir, ref) => {
  const cwd = resolveSafeCwd(targetDir);
  const args = ref ? ['diff', ref] : ['diff', 'HEAD~1'];
  return new Promise((resolve) => {
    try {
      execFileCmd('git', args, { cwd, timeout: 8000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) return resolve({ ok: false, error: stderr || err.message });
        resolve({ ok: true, diff: stdout });
      });
    } catch (err) {
      resolve({ ok: false, error: err.message });
    }
  });
});

ipcMain.handle('git:log', async (_event, targetDir, count) => {
  const cwd = resolveSafeCwd(targetDir);
  const n = parseInt(count, 10) || 5;
  return new Promise((resolve) => {
    try {
      execFileCmd('git', ['log', `-${n}`, '--oneline'], { cwd, timeout: 5000 }, (err, stdout, stderr) => {
        if (err) return resolve({ ok: false, error: stderr || err.message });
        resolve({ ok: true, log: stdout });
      });
    } catch (err) {
      resolve({ ok: false, error: err.message });
    }
  });
});

ipcMain.handle('git:remote', async (_event, targetDir) => {
  const cwd = resolveSafeCwd(targetDir);
  return new Promise((resolve) => {
    try {
      execFileCmd('git', ['remote', 'get-url', 'origin'], { cwd, timeout: 4000 }, (err, stdout) => {
        if (err) return resolve({ ok: false, remote: null });
        resolve({ ok: true, remote: (stdout || '').trim() });
      });
    } catch (err) {
      resolve({ ok: false, remote: null });
    }
  });
});

ipcMain.handle('tts:speak', async (_event, text, options) => {
  try {
    return await edgeTTS.synthesize(text, options);
  } catch (err) {
    return { ok: false, fallback: 'sapi', error: err.message || 'TTS failed' };
  }
});

ipcMain.handle('media:control', async (_event, action, opts) => {
  const yieldsFocus = typeof action === 'string' && /^(scroll_|open_chat|close_tab)/.test(action);
  if (yieldsFocus) await yieldOrbForExternalInput();
  try {
    return await osMedia.controlMedia(action, opts);
  } catch (err) {
    return { ok: false, error: err.message || 'Media control failed' };
  } finally {
    if (yieldsFocus) restoreOrbAfterExternalInput();
  }
});

/**
 * Create / Update the system tray icon and menu.
 */
function createTray() {
  if (tray) return; // Already created

  try {
    // Resolve tray icon from available assets
    const candidatePaths = [
      path.join(__dirname, '..', 'docs', 'logo.png'),
      path.join(__dirname, '..', 'public', 'logo-2-chat-circular.png'),
      path.join(process.resourcesPath || '', 'docs', 'logo.png'),
      path.join(process.resourcesPath || '', 'public', 'logo-2-chat-circular.png'),
    ];

    let icon = null;
    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        try {
          const img = nativeImage.createFromPath(p);
          if (!img.isEmpty()) {
            icon = img.resize({ width: 16, height: 16 });
            if (process.platform === 'darwin') {
              icon.setTemplateImage(true);
            }
            break;
          }
        } catch {}
      }
    }

    if (!icon) {
      icon = nativeImage.createEmpty();
    }

    tray = new Tray(icon);
    tray.setToolTip('FloatGPT — Flow Agent');

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show FloatGPT',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            getSharedPrivacy().restore();
            mainWindow.focus();
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Flow Agent: Active',
        enabled: false,
      },
      { type: 'separator' },
      {
        label: 'Quit FloatGPT',
        click: () => {
          trayModeEnabled = false;
          app.quit();
        },
      },
    ]);

    tray.setContextMenu(contextMenu);

    // Double-click tray icon to show window
    tray.on('double-click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        getSharedPrivacy().restore();
        mainWindow.focus();
      }
    });

    console.log('[FloatGPT] System tray created');
  } catch (err) {
    console.error('[FloatGPT] Failed to create tray:', err.message);
  }
}

/**
 * Apply desktop agent settings from the renderer.
 */
ipcMain.handle('mcp:workspace-status', () => workspaceHub.status());

ipcMain.handle('mcp:workspace-toggle', (_event, enabled) => workspaceHub.toggle(enabled === true));

ipcMain.handle('mcp:workspace-connect', (_event, credentials) => workspaceHub.connect(credentials || {}));

ipcMain.handle('mcp:workspace-disconnect', () => workspaceHub.disconnect());

ipcMain.handle('mcp:workspace-execute', (_event, payload) => {
  const body = payload && typeof payload === 'object' ? payload : {};
  return workspaceHub.execute(body.tool, body.args, body.approved === true);
});

ipcMain.on('apply-desktop-agent-settings', (_event, agentSettings) => {
  if (!agentSettings) return;

  trayModeEnabled = agentSettings.enabled === true;

  if (trayModeEnabled) {
    createTray();
  } else if (tray) {
    tray.destroy();
    tray = null;
  }

  console.log('[FloatGPT] Desktop agent settings applied:', {
    enabled: trayModeEnabled,
    autoStart: agentSettings.autoStart,
    startMinimized: agentSettings.startMinimized,
  });
});
