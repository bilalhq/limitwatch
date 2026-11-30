// Talks to claude.ai using the session from the app's own sign-in window.
const { session, BrowserWindow } = require('electron');
const { parseUsage, addPace, pickOrg, planName } = require('./parse');
const log = require('./log');

const PARTITION = 'persist:claude';
const BASE = 'https://claude.ai';
const UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
const REQUEST_TIMEOUT = 20000;

class SignedOutError extends Error {}
class OfflineError extends Error {}

function ses() {
  const s = session.fromPartition(PARTITION);
  s.setUserAgent(UA);
  return s;
}

// The claude.ai session never needs camera, microphone, notifications etc.
function hardenSession() {
  ses().setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses().setPermissionCheckHandler(() => false);
}

async function hasSessionCookie() {
  const cookies = await ses().cookies.get({ url: BASE, name: 'sessionKey' });
  return cookies.length > 0;
}

function withTimeout(p, ms, msg) {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new OfflineError(msg)), ms); })]).finally(() => clearTimeout(t));
}

// Fallback: a hidden claude.ai page runs the request, which also passes any Cloudflare check.
let hiddenWin = null;
async function fetchViaPage(path) {
  if (!hiddenWin || hiddenWin.isDestroyed()) {
    hiddenWin = new BrowserWindow({ show: false, webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true } });
    hiddenWin.webContents.setUserAgent(UA);
    hiddenWin.webContents.setAudioMuted(true);
    await withTimeout(hiddenWin.loadURL(BASE + '/api/account').catch(() => {}), 30000, 'claude.ai did not respond');
  }
  return withTimeout(hiddenWin.webContents.executeJavaScript(
    `fetch(${JSON.stringify(path)}, { credentials: 'include', headers: { accept: 'application/json' } })
      .then(async r => ({ status: r.status, text: await r.text() }))`
  ), REQUEST_TIMEOUT, 'claude.ai did not respond');
}

async function getJSON(path) {
  let status, text;
  try {
    const r = await withTimeout(ses().fetch(BASE + path, { headers: { accept: 'application/json' } }), REQUEST_TIMEOUT, 'claude.ai did not respond');
    status = r.status; text = await r.text();
  } catch (e) {
    log.warn('direct fetch failed', path, e.message);
    status = 0; text = String(e);
  }
  const looksBlocked = status === 403 && /cloudflare|challenge|<html/i.test(text);
  if (looksBlocked) log.info('direct fetch blocked by a challenge, using page fallback');
  if (status === 0 || looksBlocked) {
    try { ({ status, text } = await fetchViaPage(path)); } catch (e) {
      throw new OfflineError("Can't reach claude.ai. Check your internet connection.");
    }
  }
  if (status === 401 || status === 403) throw new SignedOutError('Signed out');
  if (status === 429) throw new Error('claude.ai is rate limiting requests. Will retry later.');
  if (status < 200 || status >= 300) throw new Error(`claude.ai returned HTTP ${status}`);
  try { return JSON.parse(text); } catch { throw new Error('claude.ai returned an unexpected response'); }
}

let cachedOrg = null;

async function fetchUsage() {
  if (!(await hasSessionCookie())) throw new SignedOutError('Signed out');
  if (!cachedOrg) cachedOrg = pickOrg(await getJSON('/api/organizations'));
  let raw;
  try {
    raw = await getJSON(`/api/organizations/${encodeURIComponent(cachedOrg.uuid)}/usage`);
  } catch (e) {
    if (!(e instanceof OfflineError)) cachedOrg = null;
    throw e;
  }
  const now = Date.now();
  const limits = parseUsage(raw).map((l) => addPace(l, now));
  if (limits.length === 0) {
    const err = new Error('claude.ai changed its usage format. Check for an app update.');
    err.raw = raw; throw err;
  }
  return { org: { name: cachedOrg.name || 'Claude', plan: planName(cachedOrg) }, limits };
}

const ALLOWED_LOGIN_HOSTS = /(^|\.)(claude\.ai|anthropic\.com|google\.com|googleusercontent\.com|gstatic\.com|apple\.com|cloudflare\.com|challenges\.cloudflare\.com)$/i;

function openLogin(onDone) {
  const s = ses();
  const win = new BrowserWindow({
    width: 480, height: 720, title: 'Sign in to Claude', autoHideMenuBar: true,
    webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true }
  });
  win.setMenu(null);
  win.webContents.setUserAgent(UA);
  // Sign-in providers may open a popup. Allow those that belong to known sign-in hosts, send anything else to the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (ALLOWED_LOGIN_HOSTS.test(new URL(url).hostname)) {
        return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { partition: PARTITION, sandbox: true } } };
      }
    } catch {}
    require('electron').shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadURL(BASE + '/login');
  let finished = false;
  const finish = () => {
    if (finished) return; finished = true;
    s.cookies.removeListener('changed', onCookie);
    setTimeout(() => { if (!win.isDestroyed()) win.close(); onDone(true); }, 1500);
  };
  const onCookie = (_e, cookie, _cause, removed) => {
    if (cookie.name === 'sessionKey' && !removed && /(^|\.)claude\.ai$/.test(cookie.domain.replace(/^\./, ''))) finish();
  };
  s.cookies.on('changed', onCookie);
  win.on('closed', () => { s.cookies.removeListener('changed', onCookie); if (!finished) onDone(false); });
  return win;
}

async function signOut() {
  cachedOrg = null;
  if (hiddenWin && !hiddenWin.isDestroyed()) hiddenWin.destroy();
  hiddenWin = null;
  await ses().clearStorageData();
  await ses().clearCache();
}

module.exports = { fetchUsage, openLogin, signOut, hardenSession, SignedOutError, OfflineError };
