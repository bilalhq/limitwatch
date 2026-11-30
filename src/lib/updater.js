// Auto-update from GitHub Releases (installer build only; the portable exe can't update itself).
const { app } = require('electron');
const log = require('./log');

const status = { state: 'disabled', version: null, progress: 0, error: null };
let onChange = () => {};
let updater = null;
let timer = null;

function set(patch) { Object.assign(status, patch); onChange(status); }

function supported() {
  return app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR && process.platform === 'win32';
}

function init(enabled, cb) {
  onChange = cb;
  if (!supported()) { set({ state: 'unsupported' }); return; }
  ({ autoUpdater: updater } = require('electron-updater'));
  updater.logger = { info: log.info, warn: log.warn, error: log.error, debug: () => {} };
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => set({ state: 'checking', error: null }));
  updater.on('update-not-available', () => set({ state: 'none' }));
  updater.on('update-available', (i) => set({ state: 'downloading', version: i.version, progress: 0 }));
  updater.on('download-progress', (p) => set({ state: 'downloading', progress: Math.round(p.percent || 0) }));
  updater.on('update-downloaded', (i) => set({ state: 'ready', version: i.version }));
  updater.on('error', (e) => { log.warn('update error', e && e.message); set({ state: 'error', error: 'Update check failed' }); });
  setEnabled(enabled);
}

function check() {
  if (!updater) return;
  updater.checkForUpdates().catch((e) => log.warn('update check failed', e.message));
}

function setEnabled(enabled) {
  if (!updater) return;
  clearInterval(timer);
  if (!enabled) { set({ state: 'off' }); return; }
  if (status.state === 'off' || status.state === 'disabled') set({ state: 'idle' });
  setTimeout(check, 30e3);
  timer = setInterval(check, 6 * 3600e3);
}

function install() {
  if (updater && status.state === 'ready') updater.quitAndInstall(true, true);
}

module.exports = { init, check, setEnabled, install, status: () => status };
