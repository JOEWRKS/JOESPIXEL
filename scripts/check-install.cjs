'use strict';
// Install check for any host (Codex, Claude Code, other agents): same Node floor, same locked
// dependency, every shipped script parses, PNG I/O round-trips. Prints READY or NOT READY.
// It proves the code runs identically; it says nothing about artwork quality.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const problems = [];
const ok = [];

const major = Number(process.versions.node.split('.')[0]);
const floor = Number((require(path.join(root, 'package.json')).engines.node.match(/\d+/) || ['20'])[0]);
if (major < floor) problems.push(`Node ${process.versions.node} is below the required ${floor}. Install Node.js ${floor} or newer.`);
else ok.push(`node ${process.versions.node}`);

const locked = require(path.join(root, 'package-lock.json')).packages;
for (const [key, entry] of Object.entries(locked)) {
  if (!key.startsWith('node_modules/') || key.split('node_modules/').length > 2) continue;
  const name = key.slice('node_modules/'.length);
  let installed;
  try { installed = require(path.join(root, key, 'package.json')).version; } catch { installed = null; }
  if (installed !== entry.version) problems.push(`${name}: locked ${entry.version}, found ${installed || 'none'}. Run "npm ci --ignore-scripts" in ${root}.`);
  else ok.push(`${name} ${installed}`);
}

if (!problems.length) {
  try {
    const { PNG } = require(path.join(root, 'node_modules', 'pngjs'));
    const png = new PNG({ width: 2, height: 2 });
    png.data.set([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0]);
    const back = PNG.sync.read(PNG.sync.write(png));
    if (Buffer.compare(back.data, png.data) !== 0) problems.push('PNG round-trip changed pixels.');
    else ok.push('png round-trip');
  } catch (error) { problems.push('PNG round-trip failed: ' + error.message); }
}

const scripts = fs.readdirSync(__dirname).filter(name => name.endsWith('.cjs')).sort();
for (const name of scripts) {
  const result = spawnSync(process.execPath, ['--check', path.join(__dirname, name)], { encoding: 'utf8' });
  if (result.status !== 0) problems.push(`${name} does not parse on Node ${process.versions.node}: ${(result.stderr || '').trim().split(/\r?\n/)[0]}`);
}
if (!problems.some(p => p.includes('does not parse'))) ok.push(`${scripts.length} scripts parse`);

for (const line of ok) console.log('ok   ' + line);
for (const line of problems) console.error('FAIL ' + line);
console.log(problems.length ? 'NOT READY' : 'READY (code runs; artwork quality still needs visual review)');
process.exitCode = problems.length ? 1 : 0;
