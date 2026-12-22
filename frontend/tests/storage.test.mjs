import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { openApp, reload, snapshot } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';

async function preview(page, data) {
  await page.locator('#importFile').setInputFiles({
    name: 'backup.json', mimeType: 'application/json',
    buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data))
  });
}

async function restore(page, data) {
  await preview(page, data);
  await page.locator('#importReplaceBtn').click();
  await page.locator('#confirmYesBtn').click();
  return page.locator('#toastText').innerText();
}

for (const mode of ['indexeddb', 'localstorage']) {
  test(mode + ' — backup, full restore, reload and export round trip', async t => {
    const page = await openApp(t, { fallback: mode === 'localstorage' });
    assert.equal(await page.evaluate(() => getStorageMode()), mode);
    await page.locator('#newNotes').fill('До замены');
    await page.locator('#addEntryBtn').click();
    await page.waitForFunction(() => tracker.entries.length === 1);
    const previous = page.waitForEvent('download');
    assert.match(await restore(page, example), /восстановлена/);
    const old = JSON.parse(await readFile(await (await previous).path(), 'utf8'));
    assert.equal(old.entries[0].notes, 'До замены');
    await reload(page);
    const result = await snapshot(page);
    assert.deepEqual(result.trash, ['trash']);
    assert.equal(result.entries.length, 2);
    assert.equal(result.settings.currency, 'EUR');
    assert.equal(result.settings.theme, 'dark');
    assert.deepEqual(result.settings.salaryRarityThresholds, example.settings.salaryRarityThresholds);
    assert.equal(await page.locator('#newStart').inputValue(), '08:15');
    assert.deepEqual(await page.evaluate(() => tracker.entries.map(wtEntryEarnings)), [168, 750]);
    const file = page.waitForEvent('download');
    await page.evaluate(() => exportJson());
    const exported = JSON.parse(await readFile(await (await file).path(), 'utf8'));
    await page.evaluate(() => setTheme('light'));
    assert.match(await restore(page, exported), /восстановлена/);
    await reload(page);
    assert.deepEqual(await snapshot(page), result);
  });

  test(mode + ' — failed replacement keeps entries, settings and mirror', async t => {
    const page = await openApp(t, { fallback: mode === 'localstorage' });
    await page.evaluate(async () => {
      await setTheme('light');
      await handleAddEntry();
    });
    const before = await snapshot(page);
    const mirror = await page.evaluate(() => mirrorRead());
    await page.evaluate(async () => {
      if (await getStorageMode() === 'indexeddb') {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value) {
          if (this.name === STORE_SETTINGS) throw new DOMException('Injected', 'DataCloneError');
          return put.call(this, value);
        };
      } else {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === SINGLE_FILE_KEY) throw new DOMException('Injected', 'QuotaExceededError');
          set.call(this, key, value);
        };
      }
    });
    assert.match(await restore(page, example), /Не удалось/);
    assert.deepEqual(await snapshot(page), before);
    assert.deepEqual(await page.evaluate(() => mirrorRead()), mirror);
    await reload(page);
    assert.deepEqual(await snapshot(page), before);
  });
}

test('Malformed and partially damaged imports never offer replacement', async t => {
  const page = await openApp(t);
  await page.evaluate(() => handleAddEntry());
  const before = await snapshot(page);
  for (const data of ['{', [], { ...example, count: 3 }, { ...example, schemaVersion: 99 },
    { ...example, settings: { undoSeconds: 2 } },
    { ...example, settings: { autoCleanTrashDays: -1 } },
    [example.entries[0], example.entries[0]], [{ date: '2026-02-30' }], [{ date: ['2026-12-01'] }],
    [example.entries[0], { date: '2026-01-02', start: '27:85', end: 'bad' }]]) {
    await preview(page, data);
    await page.locator('#toastOkBtn').click();
    assert.equal(await page.locator('#importReplaceBtn').count(), 0);
    assert.deepEqual(await snapshot(page), before);
  }
});

test('Legacy merge preserves newer edits, settings and trash', async t => {
  const page = await openApp(t);
  await page.evaluate(() => setTheme('light'));
  await preview(page, [example.entries[0]]);
  await page.locator('#importMergeBtn').click();
  await page.locator('#toastOkBtn').click();
  await preview(page, { ...example, entries: [{ ...example.entries[0], updatedAt: 1, notes: 'Старая' }, example.entries[1]] });
  await page.locator('#importMergeBtn').click();
  await page.locator('#toastOkBtn').click();
  await reload(page);
  const state = await snapshot(page);
  assert.equal(state.entries[0].notes, 'Ночная смена');
  assert.equal(state.settings.theme, 'light');
  assert.deepEqual(state.trash, ['trash']);
});

test('Save errors roll back edits, settings and failed deletion', async t => {
  const page = await openApp(t);
  await page.evaluate(async () => {
    await handleAddEntry();
    await deleteJournalEntry(tracker.entries[0].id);
  });
  const before = await snapshot(page);
  await page.evaluate(async () => {
    writeChanges = async () => { throw Error('Injected'); };
    await setTheme('dark');
    tracker.entries[0].notes = 'failed';
    await persistEntry(tracker.entries[0]);
    hardDeleteFromTrash(tracker.entries[0].id);
  });
  await page.locator('#confirmYesBtn').click();
  await page.locator('#toastOkBtn').click();
  assert.deepEqual(await snapshot(page), before);
  await reload(page);
  assert.deepEqual(await snapshot(page), before);
});

test('Deletion time defaults to five seconds and survives reload and backup import', async t => {
  const page = await openApp(t);
  await page.evaluate(() => switchView('settings'));
  const select = page.getByLabel('Время удаления', { exact: true });
  assert.equal(await select.inputValue(), '5');
  assert.deepEqual(await select.locator('option').allTextContents(), ['Нет', '1 с', '3 с', '5 с', '10 с']);
  for (const seconds of [1, 3, 5, 10, 0]) {
    await select.selectOption(String(seconds));
    await page.evaluate(() => flushWrites());
    assert.equal(await page.evaluate(() => readBackup(wtMakeSnapshot()).settings.undoSeconds), seconds);
  }
  await reload(page);
  await page.evaluate(() => switchView('settings'));
  assert.equal(await select.inputValue(), '0');
});

test('Website Save downloads a readable JSON snapshot, including an empty journal', async t => {
  const page = await openApp(t);
  const event = page.waitForEvent('download');
  await page.locator('#wtSaveShortcutBtn').click();
  const copy = JSON.parse(await readFile(await (await event).path(), 'utf8'));
  assert.equal(copy.count, 0);
  assert.equal(copy.settings.lastBackupAt, null);
  await page.evaluate(() => handleAddEntry());
  assert.match(await restore(page, copy), /восстановлена/);
  await reload(page);
  assert.deepEqual((await snapshot(page)).entries, []);
});

test('Cancelling the system backup cancels replacement', async t => {
  const page = await openApp(t);
  await page.evaluate(async () => {
    await handleAddEntry();
    Object.defineProperties(navigator, {
      canShare: { value: () => true },
      share: { value: async () => { throw new DOMException('Cancel', 'AbortError'); } }
    });
  });
  const original = await snapshot(page);
  assert.match(await restore(page, example), /отменена/);
  await reload(page);
  assert.deepEqual(await snapshot(page), original);
});

test('A failed pending edit cannot roll back a later successful edit', async t => {
  const page = await openApp(t);
  const result = await page.evaluate(async () => {
    await handleAddEntry();
    const write = writeChanges;
    let attempts = 0;
    writeChanges = async change => {
      if (++attempts === 1) throw Error('Injected');
      return write(change);
    };
    const entry = tracker.entries[0];
    entry.notes = 'failed';
    const first = persistEntry(entry);
    entry.notes = 'success';
    const second = persistEntry(entry);
    return Promise.all([first, second]);
  });
  assert.deepEqual(result, [false, true]);
  assert.equal((await snapshot(page)).entries[0].notes, 'success');
  await reload(page);
  assert.equal((await snapshot(page)).entries[0].notes, 'success');
});

test('1,000 records survive validation, serialization and an IndexedDB transaction', async t => {
  const page = await openApp(t);
  const result = await page.evaluate(async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      id: String(i), date: addDaysLocal('2026-01-01', -i), start: '22:30', end: '02:30',
      deletedAt: i % 10 === 0 ? 123 : null
    }));
    const backup = readBackup(JSON.parse(JSON.stringify({ entries: rows, count: rows.length })));
    await writeChanges({ items: backup.entries, replace: true });
    const saved = await getAllEntries();
    return [saved.length, saved.filter(item => item.deletedAt).length,
      saved.reduce((total, item) => total + getMinutesWorked(item.start, item.end), 0)];
  });
  assert.deepEqual(result, [1000, 100, 240000]);
});

test('Failed auto-clean keeps expired trash and its mirror intact', async t => {
  const page = await openApp(t);
  await page.evaluate(async () => {
    await handleAddEntry();
    tracker.entries[0].deletedAt = 1;
    await persistEntry(tracker.entries[0]);
  });
  const result = await page.evaluate(async () => {
    const mirror = mirrorRead();
    tracker.settings.autoCleanTrashDays = 1;
    writeChanges = async () => { throw Error('Injected'); };
    await autoCleanTrashIfNeeded();
    return [trashEntries().length, JSON.stringify(mirror) === JSON.stringify(mirrorRead())];
  });
  assert.deepEqual(result, [1, true]);
});
