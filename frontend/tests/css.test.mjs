import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { auditStyles } from '../scripts/css-audit.mjs';

test('Project styles follow the cascade and theme conventions', async t => {
  const root = new URL('../css/', import.meta.url);
  const files = (await readdir(root, { recursive: true }))
    .filter(path => path.endsWith('.css')).map(path => path.replaceAll('\\', '/')).sort();
  const sources = await Promise.all(files.map(async file =>
    [file, await readFile(new URL(file, root), 'utf8')]));
  const { problems, ids, important, variables } = auditStyles(sources);
  const count = [...ids.values()].reduce((sum, n) => sum + n, 0);
  t.diagnostic(`${files.length} stylesheets, ${variables} custom properties, ${count} ID selectors, ${important} !important`);
  assert.deepEqual(problems, []);
});

test('CSS audit resolves cross-file variables, local fallbacks and the hidden safeguard', () => {
  const result = auditStyles([
    ['base/document.css', '[hidden] { display: none !important }'],
    ['settings/help.css', '.hint { color: var(--local, var(--text)); content: "#fff !important" }'],
    ['theme/colors/light.css', ':root { --text: #333 }']
  ]);
  assert.deepEqual(result.problems, []);
  assert.equal(result.important, 1);
  assert.equal(result.ids.size, 0);
});

test('CSS audit rejects ID selectors in shared components and layout but accepts color values', () => {
  const { problems } = auditStyles([
    ['layout/navigation.css', '.pane:is(#active, .selected) { display: block }'],
    ['components/fields.css', '#amount { color: var(--ink) }'],
    ['theme/colors/common.css', ':root { --ink: #abc }']
  ]);
  assert.equal(problems.length, 2);
  assert.ok(problems.some(message => message.includes('#active')));
  assert.ok(problems.some(message => message.includes('#amount')));
});

test('CSS audit reports violations inside nested rules with file and line', () => {
  const { problems } = auditStyles([['history/card.css', `@import "extra.css";
@media (max-width: 355px) {
  :is(.card, #legacy) { --ink: #fff; color: var(--ink, var(--missing)) !important }
}`]]);
  for (const expected of ['stylesheet link', '#legacy', 'theme variable', '--missing', '!important']) {
    assert.ok(problems.some(problem => problem.includes(expected)), expected);
  }
  assert.ok(problems.every(problem => /^css\/history\/card\.css:[13] /.test(problem)));
});
