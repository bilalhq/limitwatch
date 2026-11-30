// Small file logger: %APPDATA%\Limitwatch\logs\main.log, rotated at 1 MB. Never logs cookies or usage bodies.
const fs = require('fs');
const path = require('path');

let file = null;
const MAX = 1024 * 1024;

function init(dir) {
  fs.mkdirSync(dir, { recursive: true });
  file = path.join(dir, 'main.log');
  try { if (fs.statSync(file).size > MAX) fs.renameSync(file, file + '.old'); } catch {}
}

function write(level, args) {
  const line = `[${new Date().toISOString()}] [${level}] ${args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`;
  if (!require('electron').app.isPackaged) { try { process.stdout.write(line); } catch {} }
  if (file) fs.appendFile(file, line, () => {});
}

module.exports = {
  init,
  path: () => file,
  info: (...a) => write('info', a),
  warn: (...a) => write('warn', a),
  error: (...a) => write('error', a)
};
