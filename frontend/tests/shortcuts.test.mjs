import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, reload, snapshot } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';

test('WT Open restores the offline draft and flags legacy rates until saved', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  assert.equal(await page.locator('#saveIndicator').innerText(), 'Не сохранено');
  await page.evaluate(() => handleFieldChange('night', 'notes', 'Изменено офлайн'));
  await reload(page);
  const state = await snapshot(page);
  assert.equal(state.entries[0].notes, 'Изменено офлайн');
  assert.equal(state.entries[0].compensation.hourlyRate, 42);
  assert.equal(await page.evaluate(() => wtFileDirty), true);
  assert.deepEqual(await page.evaluate(() => getAllEntries()), []);
});

test('WT SAVE uses text and clipboard without claiming a confirmed file write', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [] } });
  await page.evaluate(async () => {
    launchShortcut = url => { window.sentUrl = url; };
    await handleAddEntry();
  });
  await page.locator('#wtSaveShortcutBtn').click();
  const short = new URL(await page.evaluate(() => window.sentUrl));
  assert.equal(short.searchParams.get('name'), 'WT SAVE');
  assert.equal(short.searchParams.get('input'), 'text');
  assert.equal(JSON.parse(short.searchParams.get('text')).count, 1);
  assert.equal(await page.locator('#saveIndicator').innerText(), 'Проверь файл');
  await page.evaluate(async () => {
    wtCopyViaTextarea = data => { window.copied = data; return true; };
    await handleFieldChange(tracker.entries[0].id, 'notes', 'я'.repeat(2500));
  });
  assert.equal(await page.locator('#saveIndicator').innerText(), 'Не сохранено');
  await page.locator('#wtSaveShortcutBtn').click();
  const long = new URL(await page.evaluate(() => window.sentUrl));
  assert.equal(long.searchParams.get('input'), 'clipboard');
  assert.equal(await page.evaluate(() => JSON.parse(window.copied).entries[0].notes.length), 2500);
  await reload(page);
  assert.equal(await page.locator('#saveIndicator').innerText(), 'Проверь файл');
  assert.equal(await page.evaluate(() => wtFileDirty), true);
});

test('WT Open blocks saving over a damaged source', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [{ date: 'bad' }] } });
  assert.equal(await page.locator('#wtSaveShortcutBtn').isDisabled(), true);
  assert.match(await page.locator('#saveErrorBanner').innerText(), /Не удалось прочитать/);
});

test('Clipboard fallback selects the whole text offscreen and removes its field', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const result = await page.evaluate(() => {
    let source, selected;
    document.execCommand = command => {
      source = document.activeElement;
      selected = source.value.slice(source.selectionStart, source.selectionEnd);
      return command === 'copy' && source.getBoundingClientRect().right < 0;
    };
    const copied = wtCopyViaTextarea('work tracker');
    return [copied, selected, source.isConnected];
  });
  assert.deepEqual(result, [true, 'work tracker', false]);
});
