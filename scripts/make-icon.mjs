// Generates media/icon.png (128×128) without external dependencies: anti-aliased via 4×4 supersampling.
import fs from 'fs';
import zlib from 'zlib';

const S = 128, SS = 4;
const px = new Float64Array(S * S * 4);

const mix = (a, b, t) => a + (b - a) * t;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

function roundRect(x, y, w, h, r, px_, py_) {
  const cx = Math.min(Math.max(px_, x + r), x + w - r);
  const cy = Math.min(Math.max(py_, y + r), y + h - r);
  return (px_ - cx) ** 2 + (py_ - cy) ** 2 <= r * r && px_ >= x && px_ <= x + w && py_ >= y && py_ <= y + h;
}

const bars = [
  { y: 34, fill: 0.78, c1: '#2ecc71', c2: '#1abc9c' },
  { y: 58, fill: 0.52, c1: '#f1c40f', c2: '#e67e22' },
  { y: 82, fill: 0.3, c1: '#e74c3c', c2: '#ff7675' },
];

function sample(x, y) {
  // Background: rounded square with a diagonal gradient
  if (!roundRect(4, 4, 120, 120, 26, x, y)) return null;
  const t = (x + y) / 256;
  let c = [mix(0x2b, 0x14, t), mix(0x1f, 0x10, t), mix(0x4f, 0x2a, t)];
  for (const b of bars) {
    const bx = 22, bw = 84, bh = 14;
    if (roundRect(bx, b.y, bw, bh, 7, x, y)) {
      c = [70, 62, 100];
      if (x <= bx + bw * b.fill && roundRect(bx, b.y, Math.max(bh, bw * b.fill), bh, 7, x, y)) {
        const k = (x - bx) / (bw * b.fill);
        const [a1, a2] = [hex(b.c1), hex(b.c2)];
        c = a1.map((v, i) => mix(v, a2[i], k));
        if (y < b.y + bh * 0.45) c = c.map((v) => mix(v, 255, 0.25)); // gloss
      }
    }
  }
  return c;
}

for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const c = sample(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
        if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
      }
    }
    const i = (y * S + x) * 4;
    px[i] = a ? r / a : 0; px[i + 1] = a ? g / a : 0; px[i + 2] = a ? b / a : 0; px[i + 3] = (a / (SS * SS)) * 255;
  }
}

const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0;
  for (let x = 0; x < S * 4; x++) raw[y * (S * 4 + 1) + 1 + x] = Math.round(px[y * S * 4 + x]);
}
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
fs.mkdirSync('media', { recursive: true });
fs.writeFileSync('media/icon.png', png);
console.log(`media/icon.png (${png.length} Bytes)`);
