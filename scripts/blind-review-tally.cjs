'use strict';
// blind-review-tally.cjs manifest.json packetDir keyPath verdicts1.json verdicts2.json ...
// Unblinds the verdicts of independent reviewers on a blind-review-packet.cjs packet and puts
// them next to the source-support metric of compare-conversions.cjs.
// Output (JSON): per-reviewer counts in arm terms (A, B, tie, both-wrong, unsure, missing);
// agreement (pairwise exact agreement and Fleiss' kappa over A / B / tie / both-wrong / unsure);
// consensus per item (a strict majority of reviewers on one category, else "split");
// consensus totals by items and by changed cells; the metric's winner per item (summed source
// support over the item's cells) against the consensus, with every disagreement listed; and
// the item lists a developer acts on: consensus A wins (B regressions), both-wrong (defects
// common to both arms) and splits (items needing a closer look).
// Also: agreement on decisive items vs sub-cell coin flips (support margin < 0.15), metric agreement split
// by verdict basis (eye vs measured), and the shared-defect items (v2 packets) by majority.
// Reviewer agreement is evidence, not truth: reviewers of one model family share blind spots.
const fs = require('fs'), path = require('path');
const { PNG } = require(require.resolve('pngjs', { paths: [__dirname, process.cwd()] }));
const { nearestMap, shareOf } = require('./compare-conversions.cjs');
const [, , manP, packet, keyP, ...vPaths] = process.argv;
if (!vPaths.length) throw Error('usage: blind-review-tally.cjs manifest.json packetDir keyPath verdicts.json...');
const man = JSON.parse(fs.readFileSync(manP)), key = JSON.parse(fs.readFileSync(keyP)), allItems = JSON.parse(fs.readFileSync(path.join(packet, 'items.json'))).items, items = allItems.filter(i => (i.kind ?? 'change') === 'change'), sharedItems = allItems.filter(i => i.kind === 'shared');
const CATS = ['A', 'B', 'tie', 'both-wrong', 'unsure'];
const toArm = (id, v) => v === 'X' || v === 'Y' ? key[id][v] : v;
const reviewers = vPaths.map(p => { const list = JSON.parse(fs.readFileSync(p)), by = new Map(list.map(e => [e.id, e])); return { name: path.basename(path.dirname(p)), by }; });
const basisOf = (r, id) => r.by.get(id)?.basis === 'eye' ? 'eye' : 'measured';
const verdictOf = (r, id) => { const e = r.by.get(id); if (!e || !['X', 'Y', 'tie', 'both-wrong', 'unsure'].includes(e.verdict)) return 'missing'; return toArm(id, e.verdict); };
const counts = reviewers.map(r => { const c = Object.fromEntries([...CATS, 'missing'].map(k => [k, 0])); for (const it of items) c[verdictOf(r, it.id)]++; return { reviewer: r.name, ...c }; });
// agreement
let pairs = 0, agree = 0; const n = reviewers.length, P = [], colTot = Object.fromEntries(CATS.map(k => [k, 0])); let full = 0;
for (const it of items) { const vs = reviewers.map(r => verdictOf(r, it.id)); if (vs.includes('missing')) continue; full++;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { pairs++; if (vs[i] === vs[j]) agree++; }
  const cnt = CATS.map(k => vs.filter(v => v === k).length); cnt.forEach((c, i) => { colTot[CATS[i]] += c; }); if (n > 1) P.push((cnt.reduce((s, c) => s + c * c, 0) - n) / (n * (n - 1))); }
const Pbar = P.reduce((s, v) => s + v, 0) / Math.max(1, P.length), Pe = CATS.reduce((s, k) => s + (colTot[k] / Math.max(1, full * n)) ** 2, 0);
const kappa = n > 1 && Pe < 1 ? +((Pbar - Pe) / (1 - Pe)).toFixed(3) : null;
// metric per item
const cache = new Map(), metricOf = it => { let c = cache.get(it.case); if (!c) { const m = man.find(x => x.case === it.case), S = PNG.sync.read(fs.readFileSync(m.source)), A = PNG.sync.read(fs.readFileSync(m.A)); c = { share: shareOf(nearestMap(S, JSON.parse(fs.readFileSync(m.palette)).colors), S.width, A.width, S.width / A.width), w: A.width }; cache.set(it.case, c); }
  let a = 0, b = 0; for (const cl of it.cells) { const p = cl.y * c.w + cl.x, colour = { X: parseInt(cl.X.slice(1), 16), Y: parseInt(cl.Y.slice(1), 16) }; const ka = key[it.id].X === 'A' ? colour.X : colour.Y, kb = key[it.id].X === 'A' ? colour.Y : colour.X; a += c.share(p, ka); b += c.share(p, kb); }
  return { winner: Math.abs(a - b) < 0.05 ? 'tie' : a > b ? 'A' : 'B', margin: +(Math.abs(a - b) / it.cells.length).toFixed(3) }; };
const rows = items.map(it => { const vs = reviewers.map(r => verdictOf(r, it.id)), tally = CATS.map(k => [k, vs.filter(v => v === k).length]).sort((x, y) => y[1] - x[1]);
  const consensus = tally[0][1] * 2 > n ? tally[0][0] : 'split';
  const reasons = Object.fromEntries(reviewers.map(r => { const e = r.by.get(it.id); return [r.name, e ? (e.verdict === 'X' || e.verdict === 'Y' ? key[it.id][e.verdict] : e.verdict) + ' c' + e.confidence + ' ' + (e.defect || '') + ': ' + (e.reason || '').replace(/\b(X|Y)\b/g, s => '[' + key[it.id][s] + ']') : 'missing']; }));
  const m = metricOf(it); return { id: it.id, case: it.case, bbox: it.bbox, cells: it.cells.length, votes: vs, bases: reviewers.map(r => basisOf(r, it.id)), consensus, metric: m.winner, margin: m.margin, reasons }; });
// Items whose mean per-cell support margin is under 0.15 are sub-cell coin flips (a line centred on a
// cell boundary): reviewers split on them at random. Agreement is reported on the rest separately.
const decisiveRows = rows.filter(r => r.margin >= 0.15), agreeOn = rs => { let pr = 0, ag = 0; for (const r of rs) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { pr++; if (r.votes[i] === r.votes[j]) ag++; } return +(ag / Math.max(1, pr)).toFixed(3); };
// Agreement with the metric split by how the reviewer decided: an eye verdict is evidence independent
// of the metric; a measured one may reuse the same per-pixel colour vote.
const byBasis = { eye: [0, 0], measured: [0, 0] }; for (const r of rows) r.votes.forEach((v, i) => { if ((v === 'A' || v === 'B') && r.metric !== 'tie') { const b = byBasis[r.bases[i]]; b[0]++; if (v === r.metric) b[1]++; } });
const sharedRows = sharedItems.map(it => { const vs = reviewers.map(r => r.by.get(it.id)?.verdict ?? 'missing'), defect = vs.filter(v => v === 'defect').length; return { id: it.id, case: it.case, bbox: it.bbox, cells: it.cells.length, votes: vs.join('/'), consensus: defect * 2 > n ? 'defect' : vs.filter(v => v === 'ok').length * 2 > n ? 'ok' : 'split', reasons: Object.fromEntries(reviewers.map(r => { const e = r.by.get(it.id); return [r.name, e ? e.verdict + ' ' + (e.defect || '') + ': ' + (e.reason || '') : 'missing']; })) }; });
const by = k => rows.filter(r => r.consensus === k);
const totals = Object.fromEntries([...CATS, 'split'].map(k => [k, { items: by(k).length, cells: by(k).reduce((s, r) => s + r.cells, 0) }]));
const decided = rows.filter(r => r.consensus === 'A' || r.consensus === 'B');
const metricAgree = decided.filter(r => r.metric === r.consensus).length;
const brief = r => ({ id: r.id, case: r.case, bbox: r.bbox, cells: r.cells, votes: r.votes.join('/'), metric: r.metric, reasons: r.reasons });
console.log(JSON.stringify({
  reviewers: counts, agreement: { itemsAllJudged: full, pairwiseExact: +(agree / Math.max(1, pairs)).toFixed(3), fleissKappa: kappa, decisiveItems: decisiveRows.length, pairwiseOnDecisive: agreeOn(decisiveRows), pairwiseOnCoinFlips: agreeOn(rows.filter(r => r.margin < 0.15)) },
  metricAgreementByBasis: Object.fromEntries(Object.entries(byBasis).map(([k, [t, a]]) => [k, { verdicts: t, agreeWithMetric: a }])),
  shared: { items: sharedRows.length, defect: sharedRows.filter(r => r.consensus === 'defect').map(r => ({ ...r })), split: sharedRows.filter(r => r.consensus === 'split').map(r => r.id) },
  consensus: totals,
  metricVsConsensus: { decided: decided.length, agree: metricAgree, metricTieOnDecided: decided.filter(r => r.metric === 'tie').length, disagreements: decided.filter(r => r.metric !== r.consensus && r.metric !== 'tie').map(brief) },
  aWins: by('A').map(brief), bothWrong: by('both-wrong').map(brief), splits: by('split').map(brief)
}, null, 1));
