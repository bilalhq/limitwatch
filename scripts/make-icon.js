// Generates build/icon.ico and build/icon.png (the app icon) from the ring renderer.
const fs = require('fs');
const path = require('path');
const { ringPng, makeIco } = require('../src/lib/png');

const out = path.join(__dirname, '..', 'build');
fs.mkdirSync(out, { recursive: true });
const opts = { color: '#e07a55', bg: '#1f1e1c', dot: true };
const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = sizes.map((size) => ({ size, data: ringPng(68, { ...opts, size }) }));
fs.writeFileSync(path.join(out, 'icon.ico'), makeIco(pngs));
fs.writeFileSync(path.join(out, 'icon.png'), ringPng(68, { ...opts, size: 512 }));
console.log('Wrote build/icon.ico and build/icon.png');
