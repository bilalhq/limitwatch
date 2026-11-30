const { app, BrowserWindow, Tray, Menu, ipcMain, globalShortcut, screen, shell, powerMonitor } = require('electron');
const fs = require('fs');
const path = require('path');
const log = require('./lib/log');
const store = require('./lib/store');
const usage = require('./lib/usage');
const { computeSpend } = require('./lib/spend');
const alerts = require('./lib/alerts');
const updater = require('./lib/updater');
const { ringIcon } = require('./lib/icon');

const APP_NAME = 'Limitwatch';
const REPO_URL = 'https://github.com/bilalhq/limitwatch';

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.setAppUserModelId('com.bilalhq.limitwatch');

log.init(path.join(app.getPath('userData'), 'logs'));
process.on('uncaughtException', (e) => log.error('uncaught', e));
process.on('unhandledRejection', (e) => log.error('unhandled rejection', e));

let tray = null, popup = null, widget = null, loginWin = null;
let pollTimer = null, refreshing = null, popupHiddenAt = 0;
const state = { status: 'loading', org: null, limits: [], updatedAt: null, error: null, spend: null, settings: null, update: null, version: app.getVersion() };

const PRELOAD = path.join(__dirname, 'preload.js');
const UI = path.join(__dirname, 'ui');
const SECURE_PREFS = { preload: PRELOAD, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false };

// ---------- security ----------
// Local UI windows may not navigate anywhere or open windows; https links go to the browser instead.
app.on('web-contents-created', (_e, wc) => {
  if (wc.getType() !== 'window') return;
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
});

function lockDown(win) {
  win.webContents.on('will-navigate', (ev, url) => { if (!url.startsWith('file://')) ev.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

const UI_URL = require('url').pathToFileURL(UI + path.sep).href.toLowerCase();
function fromOurUi(event) {
  const url = event.senderFrame && event.senderFrame.url;
  return typeof url === 'string' && url.toLowerCase().startsWith(UI_URL);
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromOurUi(event)) { log.warn('rejected IPC from', event.senderFrame && event.senderFrame.url); return null; }
    return fn(...args);
  });
}

// ---------- state ----------
function broadcast() {
  state.settings = store.all();
  state.update = updater.status();
  for (const w of [popup, widget]) if (w && !w.isDestroyed()) w.webContents.send('state', state);
  updateTray();
}

function leadLimit() {
  const s = state.limits.find((l) => l.key === 'five_hour');
  const w = state.limits.find((l) => l.key === 'seven_day');
  const mode = store.get('trayMetric');
  if (mode === 'weekly' && w) return { l: w, weekly: true };
  if (mode === 'auto' && w && (!s || w.pct > s.pct)) return { l: w, weekly: true };
  return { l: s || state.limits[0], weekly: false };
}

function fmtIn(ms) {
  if (ms == null) return '';
  ms = Math.max(0, ms);
  const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return h ? `${h}h ${m}m` : `${m}m`;
}

let lastIconKey = '';
function updateTray() {
  if (!tray || tray.isDestroyed()) return;
  let key, tip;
  if (state.status !== 'ok' || !state.limits.length) {
    key = 'none';
    tip = state.status === 'signed_out' ? `${APP_NAME}: signed out` : `${APP_NAME}: ${state.error || 'loading…'}`;
    if (key !== lastIconKey) tray.setImage(ringIcon(null));
  } else {
    const { l, weekly } = leadLimit();
    key = `${Math.round(l.pct)}|${weekly}`;
    if (key !== lastIconKey) tray.setImage(ringIcon(l.pct, { dot: weekly }));
    tip = state.limits.filter((x) => x.kind !== 'model')
      .map((x) => `${x.label}: ${Math.round(x.pct)}%${x.resetsAt ? ` · resets in ${fmtIn(x.resetsAt - Date.now())}` : ''}`).join('\n');
  }
  lastIconKey = key;
  tray.setToolTip(tip.slice(0, 127));
}

async function refresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const r = await usage.fetchUsage();
      Object.assign(state, { status: 'ok', org: r.org, limits: r.limits, updatedAt: Date.now(), error: null });
      alerts.check(r.limits);
    } catch (e) {
      if (e instanceof usage.SignedOutError) {
        Object.assign(state, { status: 'signed_out', limits: [], org: null, error: null });
      } else {
        log.warn('refresh failed:', e.message);
        state.status = state.limits.length ? 'ok' : 'error';
        state.error = e.message;
        if (e.raw) {
          // Only the shape (keys and value types) is saved, never account data, so it is safe to attach to a bug report.
          const shape = (v) => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v);
          try { fs.writeFileSync(path.join(app.getPath('userData'), 'last-usage-shape.json'), JSON.stringify(shape(e.raw), null, 2)); } catch {}
        }
      }
    }
    broadcast();
    buildMenu();
  })().finally(() => { refreshing = null; });
  return refreshing;
}

async function refreshSpend() {
  try { state.spend = await computeSpend(7); } catch (e) { log.warn('spend failed', e.message); state.spend = { available: false }; }
  broadcast();
}

function schedule() {
  clearInterval(pollTimer);
  pollTimer = setInterval(() => { refresh(); refreshSpend(); }, store.get('refreshMinutes') * 60e3);
}

// ---------- windows ----------
function createPopup() {
  popup = new BrowserWindow({
    width: 380, height: 600, show: false, frame: false, resizable: false, skipTaskbar: true,
    alwaysOnTop: true, fullscreenable: false, minimizable: false, maximizable: false,
    backgroundColor: '#00000000', transparent: true, title: APP_NAME, webPreferences: SECURE_PREFS
  });
  lockDown(popup);
  popup.loadFile(path.join(UI, 'popup.html'));
  popup.on('blur', () => { if (!popup.webContents.isDevToolsOpened()) { popup.hide(); popupHiddenAt = Date.now(); } });
}

function positionPopup() {
  const tb = tray.getBounds();
  const [w, h] = popup.getSize();
  const wa = screen.getDisplayNearestPoint({ x: tb.x, y: tb.y }).workArea;
  let x = Math.round(tb.x + tb.width / 2 - w / 2);
  let y = tb.y > wa.y + wa.height / 2 ? wa.y + wa.height - h - 8 : wa.y + 8;
  if (tb.width === 0) { x = wa.x + wa.width - w - 8; y = wa.y + wa.height - h - 8; }
  x = Math.min(Math.max(x, wa.x + 8), wa.x + wa.width - w - 8);
  popup.setPosition(x, Math.max(y, wa.y));
}

function showPopup() {
  positionPopup();
  popup.show(); popup.focus();
  if (!state.updatedAt || Date.now() - state.updatedAt > 30e3) refresh();
}

function togglePopup() {
  if (popup.isVisible()) { popup.hide(); return; }
  if (Date.now() - popupHiddenAt < 250) return; // the tray click that caused the blur
  showPopup();
}

function onScreen(b) {
  return b && screen.getAllDisplays().some(({ workArea: a }) =>
    b.x + 40 > a.x && b.x < a.x + a.width - 40 && b.y + 20 > a.y && b.y < a.y + a.height - 20);
}

function createWidget() {
  let b = store.get('widget').bounds;
  if (!onScreen(b)) { // monitor gone or first run: bottom-right of the primary screen
    const wa = screen.getPrimaryDisplay().workArea;
    b = { width: 260, height: 120, x: wa.x + wa.width - 280, y: wa.y + wa.height - 140 };
  }
  widget = new BrowserWindow({
    ...b, minWidth: 140, minHeight: 60, frame: false, transparent: true, resizable: true,
    alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, fullscreenable: false,
    minimizable: false, maximizable: false, title: `${APP_NAME} widget`, webPreferences: SECURE_PREFS
  });
  lockDown(widget);
  widget.setAlwaysOnTop(true, 'screen-saver');
  widget.loadFile(path.join(UI, 'widget.html'));
  widget.once('ready-to-show', () => widget.showInactive());
  let t;
  const saveBounds = () => { clearTimeout(t); t = setTimeout(() => { if (widget && !widget.isDestroyed()) store.patch({ widget: { bounds: widget.getBounds() } }); }, 400); };
  widget.on('moved', saveBounds);
  widget.on('resized', saveBounds);
  widget.on('closed', () => { widget = null; });
}

function setWidgetVisible(v) {
  store.patch({ widget: { visible: v } });
  if (v && !widget) createWidget();
  else if (!v && widget) widget.close();
  buildMenu(); broadcast();
}

function signIn() {
  if (loginWin && !loginWin.isDestroyed()) { loginWin.focus(); return; }
  popup.hide();
  loginWin = usage.openLogin((ok) => { loginWin = null; log.info('sign-in window closed, signed in:', ok); refresh(); });
}

async function signOut() {
  await usage.signOut();
  Object.assign(state, { status: 'signed_out', limits: [], org: null, error: null });
  broadcast(); buildMenu();
}

function buildMenu() {
  if (!tray || tray.isDestroyed()) return;
  const s = store.all();
  const up = updater.status();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open', click: showPopup },
    { label: 'Refresh now', click: () => { refresh(); refreshSpend(); } },
    { label: 'Floating widget', type: 'checkbox', checked: !!s.widget.visible, accelerator: 'Ctrl+Shift+U', click: (i) => setWidgetVisible(i.checked) },
    { type: 'separator' },
    state.status === 'signed_out'
      ? { label: 'Sign in to claude.ai…', click: signIn }
      : { label: 'Sign out', click: signOut },
    { label: 'Start with Windows', type: 'checkbox', checked: !!s.startAtLogin, click: (i) => applySettings({ startAtLogin: i.checked }) },
    ...(up.state === 'ready' ? [{ label: `Restart to update to ${up.version}`, click: () => updater.install() }] : []),
    { type: 'separator' },
    { label: `${APP_NAME} ${app.getVersion()}`, enabled: false },
    { label: 'Quit', click: () => app.quit() }
  ]));
}

function syncLoginItem() {
  if (!app.isPackaged) return;
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  app.setLoginItemSettings({ openAtLogin: !!store.get('startAtLogin'), path: exe });
}

function applySettings(patch) {
  const prev = store.all();
  const next = store.patch(patch);
  if (next.startAtLogin !== prev.startAtLogin) syncLoginItem();
  if (next.refreshMinutes !== prev.refreshMinutes) schedule();
  if (next.autoUpdate !== prev.autoUpdate) updater.setEnabled(next.autoUpdate);
  if (next.widget.visible !== prev.widget.visible) setWidgetVisible(next.widget.visible);
  buildMenu(); broadcast();
  return next;
}

// ---------- IPC ----------
handle('get-state', () => { state.settings = store.all(); state.update = updater.status(); return state; });
handle('refresh', async () => { await Promise.all([refresh(), refreshSpend()]); return state; });
handle('sign-in', () => signIn());
handle('sign-out', () => signOut());
handle('set-settings', (patch) => applySettings(patch));
handle('test-alert', () => alerts.test());
handle('toggle-widget', () => setWidgetVisible(!store.get('widget').visible));
handle('open-external', (url) => { if (typeof url === 'string' && /^https:\/\/(claude\.ai|github\.com)\//.test(url)) shell.openExternal(url); });
handle('open-logs', () => shell.openPath(path.dirname(log.path())));
handle('check-update', () => updater.check());
handle('install-update', () => updater.install());
handle('hide-popup', () => popup.hide());
handle('open-popup', () => { if (!popup.isVisible()) showPopup(); });
handle('quit', () => app.quit());

// ---------- lifecycle ----------
app.whenReady().then(() => {
  store.load(app.getPath('userData'));
  log.info(`${APP_NAME} ${app.getVersion()} starting (packaged: ${app.isPackaged})`);
  usage.hardenSession();
  syncLoginItem();
  tray = new Tray(ringIcon(null));
  tray.setToolTip(APP_NAME);
  tray.on('click', togglePopup);
  createPopup();
  buildMenu();
  if (store.get('widget').visible) createWidget();
  if (!globalShortcut.register('CommandOrControl+Shift+U', () => setWidgetVisible(!store.get('widget').visible))) {
    log.warn('Ctrl+Shift+U is already used by another app');
  }
  updater.init(store.get('autoUpdate'), () => { broadcast(); buildMenu(); });
  refresh();
  refreshSpend();
  schedule();
  setInterval(updateTray, 60e3);
  // After sleep or unlock, refresh straight away instead of waiting for the next tick.
  for (const ev of ['resume', 'unlock-screen']) powerMonitor.on(ev, () => setTimeout(() => { refresh(); refreshSpend(); }, 5000));
  // First run: open the popup so people can find the app and sign in.
  if (!store.getState('welcomed')) { store.setState('welcomed', true); setTimeout(showPopup, 800); }
});

app.on('second-instance', () => { if (popup) showPopup(); });
app.on('window-all-closed', () => {}); // keep running in the tray
app.on('will-quit', () => globalShortcut.unregisterAll());
