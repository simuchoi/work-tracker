import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webkit } from 'playwright';
import { capture } from './capture.mjs';

const revision = process.argv[2];
if (!revision || process.argv.length !== 3) throw Error('Usage: npm run compare:visual -- <git-revision>');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
const commit = git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}').trim();
const template = 'iphone/Work_Tracker_TEMPLATE.txt';
const baseline = git('show', commit + ':' + template);
const current = await readFile(new URL('../../../' + template, import.meta.url), 'utf8');
if (baseline.replaceAll('\r\n', '\n') === current.replaceAll('\r\n', '\n')) {
  throw Error('Identical templates. Build the working tree or choose an earlier revision.');
}

function differences(before, after) {
  const changes = [];
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const a = before[i], b = after[i];
    if (!a || !b) {
      changes.push({ index: i, node: a ? 'removed' : 'added' });
      continue;
    }
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (a[key] !== b[key]) changes.push({ index: i, property: key, before: a[key], after: b[key] });
    }
  }
  return changes;
}

const browser = await webkit.launch();
let output, total = 0, changed = 0;
try {
  for (const width of [320, 355, 365, 390, 430]) {
    for (const theme of ['light', 'dark']) {
      const [before, after] = await Promise.all([baseline, current].map(html => capture(browser, html, width, theme)));
      for (const [component, a] of before) {
        const b = after.get(component);
        total++;
        const changes = differences(a.layout, b.layout).map(change => ({
          ...change, element: b.nodes[change.index] ?? a.nodes[change.index]
        }));
        const pixelsChanged = !a.pixels.equals(b.pixels);
        if (!pixelsChanged && !changes.length) continue;
        changed++;
        output ??= await mkdtemp(join(tmpdir(), 'work-tracker-visual-'));
        const name = [component, width, theme].join('-');
        const file = join(output, name);
        await Promise.all([
          writeFile(file + '.before.png', a.pixels),
          writeFile(file + '.after.png', b.pixels),
          writeFile(file + '.json', JSON.stringify({ commit, component, width, theme, pixelsChanged, changes }, null, 2))
        ]);
        console.log(name, pixelsChanged ? 'pixels changed' : 'same pixels', changes.length, 'style/layout changes');
      }
    }
  }
} finally {
  await browser.close();
}
console.log(`${total} comparisons against ${commit.slice(0, 8)}, ${changed} differences`);
if (changed) {
  console.log('Artifacts:', output);
  process.exitCode = 1;
}
