'use strict';
// compare-conversions.cjs source.png palette.json A.native.png B.native.png [inkHex]
// Objective dimensions for an A/B conversion comparison (no visual judgement). Each one sees a
// different failure, and none is the whole truth, so read them next to a blind visual review
// (blind-review-packet.cjs / blind-review-tally.cjs), never instead of it.
// 1. support: for every changed cell, the share of its source pixels whose nearest palette entry is
//    A's colour vs B's colour. Unsupported = the arm's colour has no source pixel in the cell.
//    Blind spot: majority vote; a one-dot line may rightly sit on a minority cell.
// 2. shape (ink only, source-free): 2x2 ink blocks (doubled lines), isolated ink cells, ink
//    8-components, elbows (L-shaped staircase steps).
// 3. inkGeometry (ink only, against the source ink centreline rather than cell majority):
//    the centreline is the ridge of the source ink (ink pixels at least as far from non-ink as
//    their row or column neighbours). meanOffset = mean distance, in source pixels, from each
//    output ink cell's centre to that centreline; strayInk = ink cells more than one cell from it;
//    lostLine = share of centreline pixels farther than one cell from any output ink;
//    changedOffset = meanOffset over the ink cells that differ between A and B only.
const fs = require('fs'), { PNG } = require(require.resolve('pngjs', { paths: [__dirname, process.cwd()] }));
const key = (I, p) => (I.data[p * 4] << 16) | (I.data[p * 4 + 1] << 8) | I.data[p * 4 + 2];
const hexKey = h => parseInt(h.slice(1, 7), 16);

function nearestMap(S, paletteHex) {
  const pal = paletteHex.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))), palKey = paletteHex.map(hexKey);
  const out = new Int32Array(S.width * S.height), cache = new Map();
  for (let p = 0; p < out.length; p++) { const r = S.data[p * 4], g = S.data[p * 4 + 1], b = S.data[p * 4 + 2], k = (r << 16) | (g << 8) | b; let v = cache.get(k);
    if (v === undefined) { let bd = Infinity; for (let i = 0; i < pal.length; i++) { const d = (r - pal[i][0]) ** 2 + (g - pal[i][1]) ** 2 + (b - pal[i][2]) ** 2; if (d < bd) { bd = d; v = palKey[i]; } } cache.set(k, v); }
    out[p] = v; }
  return out;
}
const shareOf = (nearest, sw, w, cell) => (p, colour) => { const x0 = (p % w) * cell, y0 = Math.floor(p / w) * cell; let n = 0; for (let y = y0; y < y0 + cell; y++) for (let x = x0; x < x0 + cell; x++) if (nearest[y * sw + x] === colour) n++; return n / (cell * cell); };

// exact Euclidean distance to the nearest set pixel (Felzenszwalb & Huttenlocher)
function edt(mask, W, H) {
  const INF = 1e12, f = new Float64Array(W * H); for (let i = 0; i < W * H; i++) f[i] = mask[i] ? 0 : INF;
  const n = Math.max(W, H), v = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n), d = new Float64Array(n);
  const line = len => { let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < len; q++) { let s = ((g[q] + q * q) - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); while (s <= z[k]) { k--; s = ((g[q] + q * q) - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); } k++; v[k] = q; z[k] = s; z[k + 1] = Infinity; }
    k = 0; for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + g[v[k]]; } };
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) g[y] = f[y * W + x]; line(H); for (let y = 0; y < H; y++) f[y * W + x] = d[y]; }
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) g[x] = f[y * W + x]; line(W); for (let x = 0; x < W; x++) f[y * W + x] = Math.sqrt(d[x]); }
  return f;
}
function sourceCentreline(nearest, SW, SH, ink) {
  const isInk = new Uint8Array(SW * SH), non = new Uint8Array(SW * SH); for (let p = 0; p < SW * SH; p++) { if (nearest[p] === ink) isInk[p] = 1; else non[p] = 1; }
  const inner = edt(non, SW, SH), ridge = new Uint8Array(SW * SH);
  for (let y = 1; y < SH - 1; y++) for (let x = 1; x < SW - 1; x++) { const p = y * SW + x; if (!isInk[p]) continue; const v = inner[p]; if ((v >= inner[p - 1] && v >= inner[p + 1]) || (v >= inner[p - SW] && v >= inner[p + SW])) ridge[p] = 1; }
  return { ridge, toRidge: edt(ridge, SW, SH) };
}
function inkGeometry(I, other, line, SW, SH, cell, ink) {
  const w = I.width, h = I.height; let cells = 0, sum = 0, stray = 0, ch = 0, chSum = 0; const block = new Uint8Array(SW * SH);
  for (let p = 0; p < w * h; p++) { if (key(I, p) !== ink) continue; const x = p % w, y = Math.floor(p / w), c = cell / 2;
    const off = Math.min(...[[c - 1, c - 1], [c, c - 1], [c - 1, c], [c, c]].map(([dx, dy]) => line.toRidge[(y * cell + dy) * SW + x * cell + dx]));
    cells++; sum += off; if (off > cell) stray++; if (key(other, p) !== ink) { ch++; chSum += off; }
    for (let yy = y * cell; yy < (y + 1) * cell; yy++) block.fill(1, yy * SW + x * cell, yy * SW + (x + 1) * cell); }
  const toInk = edt(block, SW, SH); let rp = 0, lost = 0; for (let p = 0; p < SW * SH; p++) if (line.ridge[p]) { rp++; if (toInk[p] > cell) lost++; }
  return { inkCells: cells, meanOffset: +(sum / Math.max(1, cells)).toFixed(2), strayInk: stray, lostLine: +(lost / Math.max(1, rp)).toFixed(4), changedInkCells: ch, changedOffset: +(chSum / Math.max(1, ch)).toFixed(2) };
}
function shape(I, ink) {
  const w = I.width, h = I.height, isInk = p => key(I, p) === ink; let blocks = 0, isolated = 0, comps = 0, elbows = 0; const seen = new Uint8Array(w * h);
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const p = y * w + x; if (isInk(p) && isInk(p + 1) && isInk(p + w) && isInk(p + w + 1)) blocks++; }
  for (let p = 0; p < w * h; p++) { if (!isInk(p)) continue; const x = p % w, y = Math.floor(p / w); let nb = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && isInk(Y * w + X)) nb++; } if (!nb) isolated++;
    if (!seen[p]) { comps++; const q = [p]; seen[p] = 1; while (q.length) { const c = q.pop(), cx = c % w, cy = Math.floor(c / w); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = cx + dx, Y = cy + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const n = Y * w + X; if (!seen[n] && isInk(n)) { seen[n] = 1; q.push(n); } } } }
    const L = x > 0 && isInk(p - 1), R = x < w - 1 && isInk(p + 1), U = y > 0 && isInk(p - w), D = y < h - 1 && isInk(p + w); if ((L || R) && (U || D) && (L + R + U + D) === 2) elbows++; }
  return { blocks2x2: blocks, isolatedInk: isolated, inkComponents: comps, elbows };
}
function compare(S, paletteHex, A, B, inkHex) {
  const w = A.width, h = A.height, cell = S.width / w, nearest = nearestMap(S, paletteHex), share = shareOf(nearest, S.width, w, cell);
  let changed = 0, aWins = 0, bWins = 0, ties = 0, aShare = 0, bShare = 0, aUnsupported = 0, bUnsupported = 0;
  for (let p = 0; p < w * h; p++) { const ca = key(A, p), cb = key(B, p); if (ca === cb) continue; changed++; const sa = share(p, ca), sb = share(p, cb); aShare += sa; bShare += sb; if (sa > sb + 1e-9) aWins++; else if (sb > sa + 1e-9) bWins++; else ties++; if (sa === 0) aUnsupported++; if (sb === 0) bUnsupported++; }
  const out = { changed, aWins, bWins, ties, aMeanShare: +(aShare / Math.max(1, changed)).toFixed(3), bMeanShare: +(bShare / Math.max(1, changed)).toFixed(3), aUnsupported, bUnsupported };
  if (inkHex) { const ink = hexKey(inkHex), line = sourceCentreline(nearest, S.width, S.height, ink);
    Object.assign(out, { aShape: shape(A, ink), bShape: shape(B, ink), aInk: inkGeometry(A, B, line, S.width, S.height, cell, ink), bInk: inkGeometry(B, A, line, S.width, S.height, cell, ink) }); }
  return out;
}
module.exports = { nearestMap, shareOf, edt, sourceCentreline, inkGeometry, shape, compare };
if (require.main === module) {
  const [, , srcP, palP, aP, bP, inkHex] = process.argv; const read = p => PNG.sync.read(fs.readFileSync(p));
  console.log(JSON.stringify(compare(read(srcP), JSON.parse(fs.readFileSync(palP)).colors, read(aP), read(bP), inkHex)));
}
