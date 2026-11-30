// Tray icon images.
const { nativeImage } = require('electron');
const { ringPng } = require('./png');

function ringIcon(pct, { dot = false } = {}) {
  const img = nativeImage.createEmpty();
  // 16px at 100% scaling up to 32px at 200%, so the tray stays crisp on high-DPI screens.
  for (const scale of [1, 1.25, 1.5, 2]) {
    img.addRepresentation({ scaleFactor: scale, buffer: ringPng(pct, { dot, size: Math.round(16 * scale) }) });
  }
  return img;
}

module.exports = { ringIcon };
