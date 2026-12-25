import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; }
function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}
function roundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}
function rot(px, py, cx, cy, deg) {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const x = px - cx, y = py - cy;
  return [cx + x * c - y * s, cy + x * s + y * c];
}
function inDiamond(x, y, s) { return Math.abs(x) + Math.abs(y) < s; }
function inHeart(x, y) {
  const sx = x * 1.4, sy = (-y + 0.14) * 1.4;
  const a = sx * sx + sy * sy - 0.56;
  return (a * a * a - sx * sx * sy * sy * sy * 1.05) < 0;
}
function inSpade(x, y) {
  const sx = x * 1.4, sy = (y - 0.02) * 1.4;
  const a = sx * sx + sy * sy - 0.54;
  const inv = a * a * a - sx * sx * (-sy) * (-sy) * (-sy) * 1.1;
  const stem = Math.abs(sx) < 0.14 + Math.max(0, sy - 0.1) * 0.45 && sy > 0.08 && sy < 0.7;
  return inv < 0 || stem;
}

// Teen Patti iconic motif: 3 fanned cards (1 blind gold-lock back + 2 seen face-up red/black) + 3 golden trail dots
function renderPNG(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const bg = [0x2c, 0x52, 0x43];
  const bgDark = [0x18, 0x2e, 0x25];
  const ivory = [0xfb, 0xf9, 0xf4];
  const linen = [0xed, 0xe7, 0xda];
  const backCol = [0x34, 0x57, 0x47];
  const border = [0xc9, 0xc0, 0xae];
  const backBorder = [0xe8, 0xe2, 0xd4];
  const ink = [0x22, 0x20, 0x1d];
  const crimson = [0xc0, 0x39, 0x2b];
  const gold = [0xe5, 0xb8, 0x55];

  const cards = [
    { cx: 0.30, cy: 0.49, deg: -18, bg: backCol, down: true, suit: 'back', color: gold },
    { cx: 0.50, cy: 0.45, deg: 0, bg: linen, down: false, suit: 'heart', color: crimson },
    { cx: 0.70, cy: 0.49, deg: 18, bg: ivory, down: false, suit: 'spade', color: ink }
  ];

  const ss = 2;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const t = Math.min(1, Math.hypot(u - 0.5, v - 0.5) / 0.74);
          let col = [
            bg[0] + (bgDark[0] - bg[0]) * t * 0.65,
            bg[1] + (bgDark[1] - bg[1]) * t * 0.65,
            bg[2] + (bgDark[2] - bg[2]) * t * 0.65
          ];
          const od = Math.hypot((u - 0.5) / 0.45, (v - 0.5) / 0.41);
          if (Math.abs(od - 1) < 0.017) col = [col[0] + 20, col[1] + 24, col[2] + 16];

          for (const card of cards) {
            const [lx, ly] = rot(u, v, card.cx, card.cy, card.deg);
            const dSh = roundedRect(lx - 0.01, ly - 0.014, card.cx, card.cy, 0.145, 0.225, 0.032);
            const d = roundedRect(lx, ly, card.cx, card.cy, 0.145, 0.225, 0.032);
            if (dSh < 0 && d >= 0) col = [col[0] * 0.58, col[1] * 0.58, col[2] * 0.58];
            if (d < 0) {
              if (card.down) {
                col = d > -0.014 ? backBorder : card.bg;
                const px = (lx - card.cx) / 0.095;
                const py = (ly - card.cy) / 0.095;
                if (inDiamond(px, py, 0.85) && !inDiamond(px, py, 0.58)) col = gold;
                if (Math.hypot(px, py) < 0.24) col = gold;
              } else {
                col = d > -0.012 ? border : card.bg;
                const px = (lx - card.cx) / 0.10;
                const py = (ly - card.cy) / 0.10;
                const hit = card.suit === 'heart' ? inHeart(px, py) : inSpade(px, py);
                if (hit) col = card.color;
              }
            }
          }

          // Three golden dots representing the 3-card "Trail" motif
          const chipY = 0.81;
          for (const dx of [0.38, 0.50, 0.62]) {
            const dist = Math.hypot(u - dx, v - chipY);
            if (dist < 0.034) col = gold;
            else if (dist < 0.044) col = [0x1c, 0x26, 0x21];
          }

          rAcc += Math.min(255, Math.max(0, col[0]));
          gAcc += Math.min(255, Math.max(0, col[1]));
          bAcc += Math.min(255, Math.max(0, col[2]));
        }
      }
      const off = y * (size * 3 + 1) + 1 + x * 3;
      raw[off] = Math.round(rAcc / (ss * ss));
      raw[off + 1] = Math.round(gAcc / (ss * ss));
      raw[off + 2] = Math.round(bAcc / (ss * ss));
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(size), u32(size), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) writeFileSync(`icons/app-${n}.png`, renderPNG(n));
console.log('Generated teen-patti icons: 180, 192, 512');
