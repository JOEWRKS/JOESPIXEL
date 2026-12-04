'use strict';
// blind-review-packet.cjs manifest.json outDir keyPath [seed]
// Builds a blinded A/B review packet so several independent reviewers can judge two conversions
// of the same source without knowing which converter made which side.
// manifest.json: [{ "case", "source", "palette", "ink", "A", "B" }] (palette.json path, ink hex)
//
// Items
// - change items: every 8-connected group of changed cells. Sides are shuffled per item (seeded),
//   so a reviewer cannot carry a side's style from one item to the next. (v1 joined cells within 2
//   cells; reviewers then had to net out several independent decisions in one verdict.)
// - shared items: groups of cells where both outputs agree on a gross error: a colour with no
//   source pixel nearest it and more than 60 (RGB distance) from the cell's source mean, or ink more
//   than one cell from the source ink centreline. (Zero support alone flags hundreds of shade-sibling
//   choices that are not defects.) A/B judging
//   cannot see defects both converters share; these are judged ok / defect, unshuffled.
//
// Views (sheets/*.png, fixed 3 px per source pixel so every item has the same scale; header shows
// the item number and the window origin in native cells):
//   S  source with a faint native grid
//   X  / Y  native colours; changed cells marked by magenta corner ticks only (full outlines hid
//      one-cell features)
//   X/S, Y/S  the source with that side's ink cells drawn as hollow cyan squares, so line position
//      reads at a glance (reviewers otherwise built their own overlays)
//
// items.json carries, per item, the full X and Y native grids over the window (not only the changed
// cells) and per-cell source measurements over the same window: block mean colour, inkShare
// (pixels whose nearest palette colour is the case ink), darkShare (pixels at most a quarter of the
// way from the ink luminance to the background luminance, which also catches near-black fills),
// and inkCentroid (sub-cell position of the ink pixels). Every reviewer measures with the same
// numbers, so disagreement reflects judgement rather than tooling. The nearest-of-two support vote
// used by compare-conversions is deliberately NOT given: the tally compares reviewers against it.
// The key goes to keyPath only, which must sit outside outDir. Tally with blind-review-tally.cjs.
const fs = require('fs'), path = require('path');
const { PNG } = require(require.resolve('pngjs', { paths: [__dirname, process.cwd()] }));
const { nearestMap, sourceCentreline } = require('./compare-conversions.cjs');
const [, , manP, out, keyP, seedArg] = process.argv;
if (!manP || !out || !keyP) throw Error('usage: blind-review-packet.cjs manifest.json outDir keyPath [seed]');
if (path.resolve(keyP).startsWith(path.resolve(out) + path.sep)) throw Error('keyPath must be outside the packet');
let seed = Number(seedArg ?? 1) >>> 0;
const rand = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const read = p => PNG.sync.read(fs.readFileSync(p));
const keyAt = (I, p) => (I.data[p * 4] << 16) | (I.data[p * 4 + 1] << 8) | I.data[p * 4 + 2];
const hex = v => '#' + v.toString(16).padStart(6, '0').toUpperCase();
const FONT = { 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111', S: '111100111001111', X: '101101010101101', Y: '101101010010010', '/': '001001010100100', ',': '000000000010100', O: '111101101101111', K: '101110100110101', D: '110101101101110', '-': '000000111000000' };
const text = (o, s, x, y, k, rgb) => { [...s].forEach((ch, i) => { const g = FONT[ch]; if (!g) return; for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r * 3 + c] === '1') for (let yy = 0; yy < k; yy++) for (let xx = 0; xx < k; xx++) { const X = x + i * 4 * k + c * k + xx, Y = y + r * k + yy; if (X >= 0 && Y >= 0 && X < o.width && Y < o.height) o.data.set([...rgb, 255], (Y * o.width + X) * 4); } }); };
const groups = (mask, W, H) => { const seen = new Uint8Array(W * H), out = []; for (let i = 0; i < W * H; i++) { if (!mask[i] || seen[i]) continue; const q = [i]; seen[i] = 1; for (let k = 0; k < q.length; k++) { const p = q[k], x = p % W, y = p / W | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const s = Y * W + X; if (mask[s] && !seen[s]) { seen[s] = 1; q.push(s); } } } out.push(q); } return out; };
const man = JSON.parse(fs.readFileSync(manP)), items = [], key = {}, tiles = [], K = 3, PAD = 4;
fs.mkdirSync(path.join(out, 'sheets'), { recursive: true }); fs.mkdirSync(path.join(out, 'context'), { recursive: true });
for (const c of man) {
  const S = read(c.source), A = read(c.A), B = read(c.B), W = A.width, H = A.height, cell = S.width / W, SW = S.width;
  if (B.width !== W || B.height !== H || !Number.isInteger(cell)) throw Error(c.case + ': grid mismatch');
  const paletteHex = JSON.parse(fs.readFileSync(c.palette)).colors, ink = parseInt(c.ink.slice(1), 16), nearest = nearestMap(S, paletteHex), line = sourceCentreline(nearest, SW, S.height, ink);
  const lum = j => .2126 * S.data[j] + .7152 * S.data[j + 1] + .0722 * S.data[j + 2];
  const bgHex = paletteHex.map(h => parseInt(h.slice(1), 16)).reduce((best, v) => { let n = 0; for (let x = 0; x < SW; x++) if (nearest[x] === v) n++; return n > best[1] ? [v, n] : best; }, [0, -1])[0];
  const inkL = .2126 * (ink >> 16) + .7152 * (ink >> 8 & 255) + .0722 * (ink & 255), bgL = .2126 * (bgHex >> 16) + .7152 * (bgHex >> 8 & 255) + .0722 * (bgHex & 255), darkL = inkL + (bgL - inkL) / 4;
  const measure = p => { const x0 = (p % W) * cell, y0 = (p / W | 0) * cell; let r = 0, g = 0, b = 0, ni = 0, nd = 0, cx = 0, cy = 0; for (let y = y0; y < y0 + cell; y++) for (let x = x0; x < x0 + cell; x++) { const j = (y * SW + x) * 4; r += S.data[j]; g += S.data[j + 1]; b += S.data[j + 2]; if (nearest[y * SW + x] === ink) { ni++; cx += x - x0 + .5; cy += y - y0 + .5; } if (lum(j) <= darkL) nd++; } const n = cell * cell;
    return { mean: hex((Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n)), inkShare: +(ni / n).toFixed(2), darkShare: +(nd / n).toFixed(2), inkCentroid: ni ? [+(cx / ni / cell).toFixed(2), +(cy / ni / cell).toFixed(2)] : null }; };
  fs.copyFileSync(c.source, path.join(out, 'context', c.case + '.png'));
  const changed = new Uint8Array(W * H), shared = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) { const a = keyAt(A, p), b = keyAt(B, p); if (a !== b) { changed[p] = 1; continue; }
    const x0 = (p % W) * cell, y0 = (p / W | 0) * cell; let sup = 0; for (let y = y0; y < y0 + cell && !sup; y++) for (let x = x0; x < x0 + cell; x++) if (nearest[y * SW + x] === a) { sup = 1; break; }
    const stray = a === ink && line.toRidge[(y0 + cell / 2) * SW + x0 + cell / 2] > cell;
    let far = false; if (!sup) { let r = 0, g = 0, bl = 0; for (let y = y0; y < y0 + cell; y++) for (let x = x0; x < x0 + cell; x++) { const j = (y * SW + x) * 4; r += S.data[j]; g += S.data[j + 1]; bl += S.data[j + 2]; } const n = cell * cell; far = Math.hypot(r / n - (a >> 16), g / n - (a >> 8 & 255), bl / n - (a & 255)) > 60; }
    if (far || stray) shared[p] = 1; }
  const make = (cells, kind) => {
    const swap = kind === 'change' && rand() < 0.5, X = swap ? B : A, Y = swap ? A : B, id = (kind === 'change' ? 'I' : 'U') + String(items.length + 1).padStart(3, '0');
    const xs = cells.map(p => p % W), ys = cells.map(p => p / W | 0), bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const x0 = Math.max(0, bbox[0] - PAD), y0 = Math.max(0, bbox[1] - PAD), x1 = Math.min(W - 1, bbox[2] + PAD), y1 = Math.min(H - 1, bbox[3] + PAD), mark = new Set(cells);
    const grid = I => { const rows = []; for (let y = y0; y <= y1; y++) { const row = []; for (let x = x0; x <= x1; x++) row.push(hex(keyAt(I, y * W + x))); rows.push(row); } return rows; };
    const source = []; for (let y = y0; y <= y1; y++) { const row = []; for (let x = x0; x <= x1; x++) row.push(measure(y * W + x)); source.push(row); }
    if (kind === 'change') key[id] = { case: c.case, X: swap ? 'B' : 'A', Y: swap ? 'A' : 'B', cells: cells.length };
    items.push({ id, kind, case: c.case, ink: c.ink, bbox, window: [x0, y0, x1, y1], cells: cells.map(p => kind === 'change' ? { x: p % W, y: p / W | 0, X: hex(keyAt(X, p)), Y: hex(keyAt(Y, p)) } : { x: p % W, y: p / W | 0, both: hex(keyAt(A, p)) }),
      grids: kind === 'change' ? { X: grid(X), Y: grid(Y) } : { both: grid(A) }, source });
    const cw = (x1 - x0 + 1) * cell * K, ch = (y1 - y0 + 1) * cell * K, gap = 6, head = 16, panels = kind === 'change' ? ['S', 'X', 'Y', 'X/S', 'Y/S'] : ['S', 'O', 'O/S'];
    const o = new PNG({ width: (cw + gap) * panels.length - gap, height: ch + head }); o.data.fill(255);
    text(o, id.slice(1) + '-' + x0 + ',' + y0, 2, 3, 2, [0, 0, 0]); panels.forEach((l, k) => text(o, l, k * (cw + gap) + cw - 4 * 2 * l.length - 2, 3, 2, [90, 90, 90]));
    const sides = kind === 'change' ? [X, Y] : [A], cs = cell * K, tick = Math.max(2, K * 2);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const sx = x0 * cell + Math.floor(x / K), sy = y0 * cell + Math.floor(y / K), np = Math.floor(sy / cell) * W + Math.floor(sx / cell), lx = x % cs, ly = y % cs, edge = lx === 0 || ly === 0;
      const j = (sy * SW + sx) * 4, src = [S.data[j], S.data[j + 1], S.data[j + 2]], put = (k, v) => o.data.set([...v, 255], ((y + head) * o.width + k * (cw + gap) + x) * 4);
      put(0, edge ? src.map(v => Math.round(v * .8 + 26)) : src);
      sides.forEach((I, k) => { let v = [I.data[np * 4], I.data[np * 4 + 1], I.data[np * 4 + 2]]; const corner = (lx < tick || lx >= cs - tick) && (ly < tick || ly >= cs - tick) && (lx < 1 + K || ly < 1 + K || lx >= cs - 1 - K || ly >= cs - 1 - K);
        if (mark.has(np) && corner) v = [255, 0, 255]; put(1 + k, v);
        const isInk = keyAt(I, np) === ink, rim = lx < Math.max(1, K - 1) || ly < Math.max(1, K - 1) || lx >= cs - Math.max(1, K - 1) || ly >= cs - Math.max(1, K - 1);
        put(1 + sides.length + k, isInk && rim ? [0, 220, 255] : src); });
    }
    tiles.push({ id, png: o });
  };
  for (const cells of groups(changed, W, H)) make(cells, 'change');
  for (const cells of groups(shared, W, H)) make(cells, 'shared');
}
// pack tiles into sheets (rows up to 1600 px wide, sheets up to 1600 px high); a tile wider than a
// row gets its own row, never a smaller scale
const sheets = []; let cur = [], rowW = 0, rowH = 0, rows = [], sheetH = 0; const MAXW = 1600, MAXH = 1600, G = 10;
const flushRow = () => { if (cur.length) { rows.push({ tiles: cur, h: rowH }); sheetH += rowH + G; } cur = []; rowW = 0; rowH = 0; };
const flushSheet = () => { flushRow(); if (rows.length) sheets.push(rows); rows = []; sheetH = 0; };
for (const t of tiles) { if (rowW + t.png.width > MAXW && cur.length) flushRow(); if (sheetH + Math.max(rowH, t.png.height) > MAXH && (rows.length || cur.length)) flushSheet(); cur.push(t); rowW += t.png.width + G; rowH = Math.max(rowH, t.png.height); }
flushSheet();
const sheetIndex = {};
sheets.forEach((rs, si) => { const wid = Math.max(...rs.map(r => r.tiles.reduce((s, t) => s + t.png.width + G, 0))), hei = rs.reduce((s, r) => s + r.h + G, 0);
  const o = new PNG({ width: wid, height: hei }); for (let i = 0; i < o.data.length; i += 4) o.data.set([200, 200, 200, 255], i); let y = 0; const name = 'sheets/s' + String(si + 1).padStart(2, '0') + '.png';
  for (const r of rs) { let x = 0; for (const t of r.tiles) { PNG.bitblt(t.png, o, 0, 0, t.png.width, t.png.height, x, y); sheetIndex[t.id] = name; x += t.png.width + G; } y += r.h + G; }
  fs.writeFileSync(path.join(out, name), PNG.sync.write(o)); });
items.forEach(i => { i.sheet = sheetIndex[i.id]; });
fs.writeFileSync(path.join(out, 'items.json'), JSON.stringify({ version: 2, note: 'Native cells. grids are row-major over window [x0,y0,x1,y1]; source is per-cell measurement over the same window. Change items (I) shuffle X and Y per item; shared items (U) show the cells both outputs agree on but the source does not support.', scale: K + ' screen px per source px', items }) + '\n');
fs.writeFileSync(path.join(out, 'verdict-template.json'), JSON.stringify(items.map(i => i.kind === 'change' ? { id: i.id, verdict: 'X|Y|tie|both-wrong|unsure', confidence: 0, basis: 'eye|measured', defect: '', reason: '' } : { id: i.id, verdict: 'ok|defect|unsure', confidence: 0, basis: 'eye|measured', defect: '', reason: '' }), null, 1) + '\n');
fs.mkdirSync(path.dirname(path.resolve(keyP)), { recursive: true });
fs.writeFileSync(keyP, JSON.stringify(key, null, 1) + '\n');
console.log(JSON.stringify({ changeItems: items.filter(i => i.kind === 'change').length, sharedItems: items.filter(i => i.kind === 'shared').length, sheets: sheets.length, changedCells: items.filter(i => i.kind === 'change').reduce((s, i) => s + i.cells.length, 0) }));
