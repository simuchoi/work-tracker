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
  const { problems, ids, important, variables, rules, declarations, repeatedBlocks } = auditStyles(sources);
  const count = [...ids.values()].reduce((sum, n) => sum + n, 0);
  t.diagnostic(`${files.length} stylesheets, ${variables} custom properties, ${count} ID selectors, ${important} !important`);
  t.diagnostic(`${rules} rules, ${declarations} declarations, ${repeatedBlocks.length} matching block groups`);
  for (const group of repeatedBlocks) t.diagnostic('Review matching declarations in ' + group.join(', '));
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

test('CSS audit distinguishes redundant declarations from fallbacks and scoped matches', () => {
  const { problems, repeatedBlocks } = auditStyles([
    ['one.css', '.a { display: block; display: flex }'],
    ['two.css', '.b { display:block; display:flex }'],
    ['three.css', '@media (max-width: 355px) { .c { display: block; display: flex } }'],
    ['four.css', '.d { margin: 0;\n margin: 0 }']
  ]);
  assert.deepEqual(problems, ['css/four.css:2 Repeated declaration of margin']);
  assert.deepEqual(repeatedBlocks, [['one.css:1', 'two.css:1']]);
});

test('CSS audit keeps fixed text sizes in the theme and permits responsive sizing', () => {
  const { problems } = auditStyles([
    ['theme/appearance/typography.css', ':root { --icon: 22px }'],
    ['components/example.css', '.icon { font-size: var(--icon) } .title { font-size: min(1rem, 20px) }'],
    ['settings/help.css', '@media (max-width: 355px) { .hint { font-size: 12px } }']
  ]);
  assert.deepEqual(problems, ['css/settings/help.css:1 Use a typography token for a fixed font size']);
});
