// Pure-Node PNG drawing for the ring icon (no Electron, so build scripts and tests can use it).
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, body) {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), body]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
  ]);
}

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

function colorFor(pct) {
  if (pct == null) return '#8a8f98';
  if (pct >= 85) return '#ef4444';
  if (pct >= 60) return '#f59e0b';
  return '#22c55e';
}

/**
 * Draws a progress ring as PNG bytes.
 * pct: 0-100, or null for the grey "no data" ring.
 * opts.dot: centre dot (weekly limit is leading). opts.color: override ring colour.
 * opts.bg: draw a rounded-square background of this colour (app icon).
 */
function ringPng(pct, { dot = false, size = 32, color, bg } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const fg = hex(color || colorFor(pct));
  const track = bg ? [70, 68, 64] : [128, 134, 142];
  const bgc = bg ? hex(bg) : null;
  const c = size / 2;
  const pad = bg ? size * 0.17 : 1;
  const rOut = size / 2 - pad, rIn = rOut - (bg ? size * 0.13 : size * 0.2), rDot = size * (bg ? 0.1 : 0.16);
  const corner = size * 0.22;
  const frac = pct == null ? 0 : Math.max(0, Math.min(1, pct / 100));
  const SS = 4;
  const inRoundRect = (x, y) => {
    const dx = Math.max(corner - x, x - (size - corner), 0), dy = Math.max(corner - y, y - (size - corner), 0);
    return dx * dx + dy * dy <= corner * corner;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const ax = x + (sx + 0.5) / SS, ay = y + (sy + 0.5) / SS;
          const px = ax - c, py = ay - c, d = Math.hypot(px, py);
          let col = null, alpha = 0;
          if (d >= rIn && d <= rOut) {
            let ang = Math.atan2(px, -py) / (2 * Math.PI); if (ang < 0) ang += 1;
            if (ang <= frac) { col = fg; alpha = 255; } else { col = track; alpha = bg ? 255 : 150; }
          } else if (dot && d <= rDot) { col = fg; alpha = 255; }
          else if (bgc && inRoundRect(ax, ay)) { col = bgc; alpha = 255; }
          if (col) { r += col[0] * alpha; g += col[1] * alpha; b += col[2] * alpha; a += alpha; }
        }
      }
      const i = (y * size + x) * 4, n = SS * SS;
      if (a > 0) { rgba[i] = r / a; rgba[i + 1] = g / a; rgba[i + 2] = b / a; rgba[i + 3] = a / n; }
    }
  }
  return encodePng(size, size, rgba);
}

// Packs PNG images into a .ico file (PNG-compressed entries, Vista and later).
function makeIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir[o] = size >= 256 ? 0 : size; dir[o + 1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(data.length, o + 8); dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.data)]);
}

module.exports = { ringPng, makeIco, colorFor };
