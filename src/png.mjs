// Leitor de PNG mínimo (1 a 16 bits; tons de cinza, RGB, paleta, com ou sem transparência; sem entrelaçamento).
// Usado só para achar a cor principal do escudo do clube.
import { inflateSync } from 'node:zlib';

export function decodePng(buf) {
  const b = Buffer.from(buf);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error('not png');
  let p = 8, w, h, depth, type, interlace, pal = null, trns = null;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), t = b.toString('ascii', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; type = d[9]; interlace = d[12]; }
    else if (t === 'PLTE') pal = d;
    else if (t === 'tRNS') trns = d;
    else if (t === 'IDAT') idat.push(d);
    else if (t === 'IEND') break;
    p += 12 + len;
  }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!ch || interlace || ![1, 2, 4, 8, 16].includes(depth)) throw new Error('unsupported png');
  const raw = inflateSync(Buffer.concat(idat)), stride = Math.ceil(w * ch * depth / 8), out = Buffer.alloc(w * h * 4);
  const bpp = Math.max(1, ch * depth / 8);
  const max = (1 << Math.min(depth, 8)) - 1;
  // valor da amostra n da linha, já em 0..255 (ou índice da paleta)
  const sample = (line, n) => {
    if (depth === 8) return line[n];
    if (depth === 16) return line[n * 2];
    const bit = n * depth, v = (line[bit >> 3] >> (8 - depth - (bit & 7))) & max;
    return type === 3 ? v : Math.round(v * 255 / max);
  };
  let prev = Buffer.alloc(stride), q = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[q++], line = Buffer.from(raw.subarray(q, q + stride)); q += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      line[i] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, s = x * ch, v = k => sample(line, s + k);
      if (type === 6) { out[o] = v(0); out[o + 1] = v(1); out[o + 2] = v(2); out[o + 3] = v(3); }
      else if (type === 2) { out[o] = v(0); out[o + 1] = v(1); out[o + 2] = v(2); out[o + 3] = 255; }
      else if (type === 3) { const k = v(0); out[o] = pal[k * 3]; out[o + 1] = pal[k * 3 + 1]; out[o + 2] = pal[k * 3 + 2]; out[o + 3] = trns && k < trns.length ? trns[k] : 255; }
      else if (type === 0) { out[o] = out[o + 1] = out[o + 2] = v(0); out[o + 3] = 255; }
      else { out[o] = out[o + 1] = out[o + 2] = v(0); out[o + 3] = v(1); }
    }
    prev = line;
  }
  return { width: w, height: h, data: out };
}

// Cor mais frequente, ignorando transparente, branco e cinza (mesma regra do painel)
export function mainColor({ data }) {
  const bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const R = data[i], G = data[i + 1], B = data[i + 2], A = data[i + 3];
    if (A < 128) continue;
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    if (mn > 215 || (mx - mn < 25 && mx > 60)) continue;
    const k = (R >> 5) * 64 + (G >> 5) * 8 + (B >> 5);
    const e = bins.get(k) || bins.set(k, { n: 0, r: 0, g: 0, b: 0 }).get(k);
    e.n++; e.r += R; e.g += G; e.b += B;
  }
  const best = [...bins.values()].sort((a, b) => b.n - a.n)[0];
  if (!best || best.n < 20) return '';
  return '#' + [best.r, best.g, best.b].map(v => Math.round(v / best.n).toString(16).padStart(2, '0')).join('');
}
