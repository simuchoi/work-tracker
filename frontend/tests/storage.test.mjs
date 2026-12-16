import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFile, readdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { webkit } from 'playwright';
import { cardSeed, cardText, tiers } from './fixtures/cards.mjs';

const root = new URL('../', import.meta.url);
const template = await readFile(new URL('../iphone/Work_Tracker_TEMPLATE.txt', root), 'utf8');
const example = {
  app: 'work-tracker', schemaVersion: 2, count: 2,
  settings: { theme: 'dark', currency: 'EUR', hourlyRate: 42, defaultStart: '08:15',
    salaryRarityThresholds: { week: [100, null, null, null, 50000], month: null, year: null } },
  entries: [
    { id: 'night', date: '2026-02-28', start: '22:30', end: '02:30', notes: 'Ночная смена', updatedAt: 12 },
    { id: 'trash', date: '2026-02-27', orderCount: 2, orderShiftCount: 3, deletedAt: 25,
      compensation: { hourlyRate: 0, orderPrice: 125, currency: 'RUB', orderShiftsEnabled: true } }
  ],
  trash: ['trash']
};

let browser;
before(async () => { browser = await webkit.launch(); });
after(async () => { await browser?.close(); });

async function openApp(t, { fallback = false, seed, standalone = false } = {}) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce'
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  let address = 'https://tracker.test/index.html';
  let directory;
  t.after(async () => {
    await page.close();
    if (directory) await rm(directory, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });
  if (fallback) await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }));
  if (standalone) {
    directory = await mkdtemp(join(tmpdir(), 'wt-test-'));
    const file = join(directory, 'Work_Tracker_RUN.html');
    const html = seed === undefined ? template :
      template.replace('WT_SEED_BASE64_REPLACE_ME', Buffer.from(JSON.stringify(seed)).toString('base64'));
    await writeFile(file, html);
    address = pathToFileURL(file).href;
    await page.context().setOffline(true);
  } else {
    await page.route('https://tracker.test/**', route => {
      const file = new URL(route.request().url()).pathname.slice(1);
      return route.fulfill({ path: fileURLToPath(new URL(file, root)) });
    });
  }
  await page.goto(address);
  await page.waitForFunction(() => wtFileInitialized || $('wtSaveShortcutBtn').disabled);
  return page;
}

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

async function reload(page) {
  await page.reload();
  await page.waitForFunction(() => wtFileInitialized);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const { entries, settings, trash } = wtMakeSnapshot();
    return { entries, settings, trash };
  });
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
    await handleSoftDelete(tracker.entries[0].id);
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

test('Web and offline builds load every stylesheet once in the same order', async t => {
  const web = await openApp(t);
  const offline = await openApp(t, { standalone: true, seed: example });
  const files = await readdir(new URL('css/', root), { recursive: true });
  const paths = files.filter(path => path.endsWith('.css')).map(path => 'css/' + path.replaceAll('\\', '/'));
  const links = await web.locator('link[rel="stylesheet"]').evaluateAll(nodes =>
    nodes.map(node => node.getAttribute('href')));
  assert.deepEqual([...links].sort(), paths.sort());

  const styles = page => page.evaluate(() => Array.from(document.styleSheets, sheet =>
    Array.from(sheet.cssRules, rule => rule.cssText)));
  const rules = await styles(web);
  assert.equal(rules.length, links.length);
  assert.ok(rules.every(sheet => sheet.length > 0));
  assert.deepEqual(await styles(offline), rules);
  const version = await web.locator('.version-mark').textContent();
  for (const page of [web, offline]) {
    assert.equal(await page.locator('.version-mark').textContent(), version);
    assert.ok((await page.locator('.footer-note').textContent()).startsWith('Версия ' + version + ' ·'));
  }
});

test('Settings actions and help keep their layout without dialog styles', async t => {
  const page = await openApp(t);
  await page.locator('#tabBtnSettings').click();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeinstallprompt'));
    document.querySelectorAll('#viewSettings details > summary').forEach(summary => summary.click());
  });
  const install = page.locator('#androidInstallBtn');
  await install.waitFor();
  const snapshot = () => page.evaluate(() => {
    const selectors = ['#exportJsonBtn', '#clearAllBtn', '#androidInstallBtn', '#viewSettings details p'];
    return selectors.map(selector => {
      const element = document.querySelector(selector);
      const style = getComputedStyle(element);
      return [element.offsetWidth, element.offsetHeight, style.display, style.marginBottom,
        style.padding, style.border, style.borderRadius, style.backgroundColor, style.color,
        style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight, style.overflowWrap];
    });
  });
  const toggleSheets = disabled => page.evaluate(disabled => {
    const sheets = Array.from(document.styleSheets).filter(sheet => sheet.href?.includes('/css/dialogs/'));
    for (const sheet of sheets) sheet.disabled = disabled;
    return sheets.length;
  }, disabled);
  for (const width of [320, 355, 356, 365, 366, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const before = await snapshot();
    assert.equal(await install.evaluate(el => getComputedStyle(el).marginBottom), '9px');
    assert.ok(await toggleSheets(true));
    assert.deepEqual(await snapshot(), before, 'Settings depend on dialog styles at ' + width);
    await toggleSheets(false);
  }
});

test('Banners and panels restore the layout of their visible state', async t => {
  const page = await openApp(t);
  const display = selector => page.locator(selector).evaluate(el => getComputedStyle(el).display);
  await page.evaluate(() => setSaveIndicator('error'));
  assert.equal(await display('#saveErrorBanner'), 'flex');
  await page.evaluate(() => setSaveIndicator('ok'));
  assert.equal(await display('#saveErrorBanner'), 'none');
  await page.locator('#tabBtnPeriods').click();
  assert.equal(await display('#summaryGrid'), 'none');
  await page.locator('#periodBtnMonthly').click();
  assert.equal(await display('#viewWeekly'), 'none');
  assert.equal(await display('#viewMonthly'), 'block');
  await page.locator('#tabBtnMain').click();
  assert.equal(await display('#summaryGrid'), 'grid');
  assert.equal(await page.locator('[role="tabpanel"]:visible').count(), 1);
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

test('Cancelling a sheet drag keeps the background locked until dismissal', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => showActionsSheet());
  const sheet = page.locator('.modal-content');
  await sheet.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  const handle = page.locator('.wt-sheet-grabber');
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  for (const distance of [25, 82]) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + distance, { steps: 4 });
    assert.equal(await sheet.evaluate(el => getComputedStyle(el).willChange), 'transform');
    await page.mouse.up();
    if (distance === 25) {
      await sheet.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).position), 'fixed');
      assert.equal(await sheet.evaluate(el => getComputedStyle(el).transform), 'none');
    }
  }
  await sheet.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).position), 'static');
  assert.equal(await page.locator('.container').evaluate(el => el.inert), false);
});

test('Compact and typed confirmations keep their layout and disabled feedback', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.evaluate(() => showConfirm({
    title: 'Удалить запись?', text: 'Подтвердите действие', compact: true, danger: true, onConfirm() {}
  }));
  const yes = page.locator('#confirmYesBtn');
  const no = page.locator('#confirmNoBtn');
  const left = await yes.boundingBox();
  const right = await no.boundingBox();
  assert.equal(left.y, right.y);
  assert.equal(left.height, 46);
  assert.equal(right.height, 46);
  assert.equal(right.x - left.x - left.width, 9);
  await no.click();
  await page.locator('.modal-overlay').waitFor({ state: 'detached' });

  await page.evaluate(() => showConfirm({
    title: 'Удалить запись?', text: 'Подтвердите действие', requireTypedWord: 'ДА', onConfirm() {}
  }));
  const input = page.locator('#confirmTypedInput');
  const labelColor = () => yes.evaluate(el => getComputedStyle(el).color);
  const inactiveColor = await labelColor();
  for (const [value, disabled] of [['Д', true], ['да', false], ['', true]]) {
    await input.fill(value);
    assert.equal(await yes.isDisabled(), disabled);
    assert.equal(await labelColor() === inactiveColor, disabled);
  }
  await no.click();
});

test('Journal form and history match the offline build in both themes', async t => {
  const web = await openApp(t);
  const offline = await openApp(t, { standalone: true, seed: { entries: [] } });
  for (const page of [web, offline]) {
    await page.evaluate(async () => {
      resetAddForm('2026-03-15');
      await handleAddEntry();
      wtClearAddConfirmation();
      document.activeElement?.blur();
    });
  }
  for (const width of [320, 390, 430]) {
    for (const page of [web, offline]) await page.setViewportSize({ width, height: 1100 });
    for (const theme of ['light', 'dark']) {
      for (const page of [web, offline]) await page.evaluate(theme => setTheme(theme), theme);
      for (const selector of ['.new-entry-card', '#daysListContainer']) {
        const shots = await Promise.all([web, offline].map(page =>
          page.locator(selector).screenshot({ animations: 'disabled' })));
        assert.ok(shots[0].equals(shots[1]), selector + ' ' + theme + ' ' + width);
      }
    }
  }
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

test('Journal and all report tabs share a single editor state in the iPhone build', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.locator('#daysListContainer .entry-summary').first().click();
  await page.locator('#daysListContainer [data-step-field="start"][data-time-direction="1"]').click();
  await page.waitForFunction(() => $('totalHoursDisplay').textContent === '3ч 30м');
  await page.locator('#tabBtnPeriods').click();
  for (const id of ['Weekly', 'Monthly', 'Yearly', 'AllTime']) {
    const button = page.locator('#periodBtn' + id);
    if (id !== 'Weekly') await page.keyboard.press('ArrowRight');
    assert.equal(await button.getAttribute('aria-selected'), 'true');
    const report = page.locator('#view' + id);
    assert.equal(await report.locator('.wt-period-summary .hours').textContent(), '3ч 30м');
    await report.locator('.wt-period-summary').click();
    assert.equal(await report.locator('[data-field="start"]').inputValue(), '23:00');
    await button.focus();
  }
  await page.locator('#viewAllTime [data-step-field="end"][data-time-direction="-1"]').click();
  await page.waitForFunction(() => $('totalHoursDisplay').textContent === '3ч 00м');
  await page.locator('#tabBtnMain').click();
  assert.equal(await page.locator('#daysListContainer [data-field="end"]').inputValue(), '02:00');
  assert.equal(await page.evaluate(() => wtEntryEarnings(activeEntries()[0])), 126);
});

test('Typing a new rate preserves history nodes and existing compensation', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.locator('#tabBtnSettings').click();
  const result = await page.evaluate(() => {
    const card = document.querySelector('#daysListContainer .day-card');
    const input = $('hourlyRateInput');
    for (const value of ['1', '12', '123']) {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    return [card.isConnected, tracker.settings.hourlyRate, wtEntryEarnings(activeEntries()[0])];
  });
  assert.deepEqual(result, [true, 123, 168]);
});

async function populateHistory(page, loadAll = true) {
  await page.evaluate(loadAll => {
    tracker.entries = Array.from({ length: 1000 }, (_, i) => ({
      id: String(i), date: addDaysLocal('2026-03-15', -i),
      start: '09:00', end: '18:00', orderCount: 1, hasOrder: true
    }));
    renderMain();
    if (!loadAll) return;
    const root = $('daysListContainer');
    while (root.childElementCount < tracker.entries.length) {
      const count = root.childElementCount;
      root.lastElementChild.querySelector('.entry-summary').focus({ preventScroll: true });
      if (root.childElementCount <= count) throw Error('Keyboard navigation stalled');
    }
  }, loadAll);
}

test('Scrolling appends days without losing a draft, and filtering resets the range', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [] } });
  await populateHistory(page, false);
  const initial = await page.evaluate(() => {
    const list = $('daysListContainer');
    list.querySelector('.entry-summary').click();
    const input = list.querySelector('[data-field="notes"]');
    input.focus();
    input.value = 'draft';
    return list.childElementCount;
  });
  // Let the viewport finish bringing the focused field into view before scrolling.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
    $('daysListContainer').lastElementChild.scrollIntoView();
    resolve();
  })));
  await page.waitForFunction(count => $('daysListContainer').childElementCount > count, initial);
  const result = await page.evaluate(() => {
    const list = $('daysListContainer');
    const draft = document.activeElement.value;
    const dates = [...list.children].map(row => row.dataset.date);
    updateMonthFilterOptions();
    $('monthFilterSelect').value = '2026-03';
    renderMain();
    const filtered = list.childElementCount;
    $('monthFilterSelect').value = 'all';
    renderMain();
    return [draft, dates.every((date, i) => date === tracker.entries[i].date), filtered, list.childElementCount];
  });
  assert.deepEqual(result, ['draft', true, 15, initial]);
});

test('Inserting a new day keeps the last mounted row and deleted days stay out of later batches', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [] } });
  await populateHistory(page, false);
  const result = await page.evaluate(() => {
    const list = $('daysListContainer');
    const edge = list.lastElementChild;
    const removed = tracker.entries[list.childElementCount];
    const added = { ...tracker.entries[0], id: 'new', date: '2026-03-16' };
    tracker.entries.push(added);
    renderMain(added.date);
    const retained = edge === list.lastElementChild;
    removed.deletedAt = Date.now();
    renderMain(removed.date);
    edge.querySelector('.entry-summary').focus({ preventScroll: true });
    const dates = [...list.children].map(row => row.dataset.date);
    return [retained, dates[0], dates.includes(removed.date), dates.includes(addDaysLocal(removed.date, -1)),
      dates.length === new Set(dates).size];
  });
  assert.deepEqual(result, [true, '2026-03-16', false, true, true]);
});

test('Reports reuse unchanged weeks and load all-time editors beyond the first batch', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [] } });
  await populateHistory(page, false);
  const result = await page.evaluate(async () => {
    switchView('periods');
    const weeks = $('weeklyListContainer');
    const first = weeks.firstElementChild;
    const limited = weeks.childElementCount < 143;
    switchView('main');
    switchView('periods');
    const reused = first === weeks.firstElementChild;
    switchView('main');
    await handleFieldChange('0', 'notes', 'updated');
    switchView('periods');
    const refreshed = !first.isConnected;
    weeks.querySelector('.wt-period-summary').click();
    switchPeriod('alltime');
    const list = $('allTimeListContainer');
    list.querySelector('.wt-period-summary').click();
    const inner = list.querySelector('.wt-period-days-inner');
    const count = inner.childElementCount;
    inner.lastElementChild.querySelector('button').focus();
    const next = inner.children[count];
    next.querySelector('button').click();
    await handleFieldChange(String(count), 'notes', 'late');
    const editor = list.querySelector('[data-wt-period-entry="' + count + '"] [data-field="notes"]');
    const mirrored = editor.closest('.entry-details').querySelector('.wt-value-shell input[type="time"]');
    return [limited, reused, refreshed, count < 1000, editor.value, !!mirrored];
  });
  assert.deepEqual(result, [true, true, true, true, 'late', true]);
});

test('Deep journal scrolling keeps editor position and restores compact summaries on focus and return', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [] } });
  await populateHistory(page, false);
  const first = page.locator('#daysListContainer > :first-child .entry-summary');
  const label = await first.innerText();
  const height = (await first.boundingBox()).height;
  for (let i = 0; i < 4; i++) {
    const size = await page.evaluate(() => {
      const root = $('daysListContainer');
      root.lastElementChild.scrollIntoView();
      return root.childElementCount;
    });
    await page.waitForFunction(n => $('daysListContainer').childElementCount > n, size);
  }
  await page.waitForFunction(() => !$('daysListContainer').querySelector('.entry-summary').childElementCount);
  assert.ok(await first.getAttribute('aria-label'));
  assert.ok(Math.abs((await first.boundingBox()).height - height) < 1);

  const shift = await page.evaluate(async () => {
    const list = $('daysListContainer');
    const row = () => list.children[220];
    const field = () => row().querySelector('[data-field="notes"]');
    const top = () => field().getBoundingClientRect().top;
    row().querySelector('.entry-summary').click();
    field().scrollIntoView({ block: 'center' });
    const before = top();
    await handleFieldChange('220', 'notes', 'A new line in the summary');
    const edited = top();
    switchView('settings');
    switchView('main');
    return [edited - before, top() - edited];
  });
  assert.ok(shift.every(delta => Math.abs(delta) <= 1), JSON.stringify(shift));

  await first.evaluate(button => button.focus({ preventScroll: true }));
  assert.equal(await first.innerText(), label);
  assert.equal(await first.getAttribute('aria-label'), null);
  await page.evaluate(() => $('daysListContainer').children[1].scrollIntoView());
  await page.locator('#daysListContainer > :nth-child(2) .entry-summary-metrics').waitFor();
  assert.equal(await first.innerText(), label);
});

test('All-time note edits preserve the mounted report, position, drafts and export revision', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [] } });
  await populateHistory(page, false);
  const result = await page.evaluate(async () => {
    switchView('periods');
    switchPeriod('alltime');
    const list = $('allTimeListContainer');
    list.querySelector('.wt-period-summary').click();
    const inner = list.querySelector('.wt-period-days-inner');
    for (let i = 0; i < 4; i++) inner.lastElementChild.querySelector('button').focus({ preventScroll: true });
    const open = i => {
      const row = inner.children[i];
      row.querySelector('button').click();
      return row.querySelector('[data-field="notes"]');
    };
    const draft = open(210);
    draft.value = 'unfinished';
    const input = open(220);
    input.scrollIntoView({ block: 'center' });
    const top = input.getBoundingClientRect().top;
    const revision = tracker.renderRevision;
    await handleFieldChange('220', 'notes', 'saved');
    switchView('settings');
    switchView('periods');
    return [input.isConnected, input.value, draft.isConnected, draft.value, tracker.renderRevision > revision,
      Math.abs(input.getBoundingClientRect().top - top) <= 1];
  });
  assert.deepEqual(result, [true, 'saved', true, 'unfinished', true, true]);
});

test('Collapsed history creates no editors and reopening does not duplicate handlers', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [] } });
  await populateHistory(page);
  const result = await page.evaluate(() => {
    const root = $('daysListContainer');
    const editors = () => root.querySelectorAll('.entry-details-inner').length;
    const before = [root.querySelectorAll('.entry-summary').length, editors()];
    const head = root.querySelector('.entry-summary');
    head.click();
    head.click();
    head.click();
    let changes = 0;
    adjustEntryTime = () => { changes++; };
    root.querySelector('[data-step-field="start"]').click();
    return [...before, editors(), changes];
  });
  assert.deepEqual(result, [1000, 0, 1, 1]);
});

test('Editing one day preserves the other 999 rows and their open controls', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [] } });
  await populateHistory(page);
  const result = await page.evaluate(async () => {
    const root = $('daysListContainer');
    const before = [...root.children];
    before[1].querySelector('.entry-summary').click();
    const input = before[1].querySelector('[data-field="notes"]');
    input.value = 'draft';
    await handleFieldChange('0', 'notes', 'changed');
    return [before.filter(row => row.isConnected).length, input.isConnected,
      root.querySelector('[data-field="notes"]').value, root.querySelector('.entry-summary-note').textContent];
  });
  assert.deepEqual(result, [999, true, 'draft', 'changed']);
});

test('Moving, grouping, deleting and restoring entries preserves date order and the filter', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [
    { id: 'a', date: '2026-03-03', start: '09:00', end: '12:00' },
    { id: 'b', date: '2026-03-02', start: '12:00', end: '15:00' },
    { id: 'c', date: '2026-02-01', orderCount: 2 }
  ] } });
  const result = await page.evaluate(async () => {
    const root = $('daysListContainer');
    const dates = () => [...root.children].map(row => row.dataset.date);
    const other = root.lastElementChild;
    root.querySelector('.entry-summary').click();
    const move = date => setEntryDate(root.querySelector('[data-date-input="a"]'), date);
    await move('2026-03-02');
    const merged = [dates(), root.querySelector('.wt-day-group-head .hours').textContent];
    await move('2026-03-01');
    const split = [dates(), other.isConnected, !!root.querySelector('.wt-day-group')];
    await handleSoftDelete('a');
    const afterDelete = dates();
    $('undoDeleteBtn').click();
    await writeQueue;
    await new Promise(resolve => requestAnimationFrame(resolve));
    const restored = dates();
    $('monthFilterSelect').value = '2026-02';
    $('monthFilterSelect').dispatchEvent(new Event('change'));
    return [merged, split, afterDelete, restored, dates()];
  });
  const all = ['2026-03-02', '2026-03-01', '2026-02-01'];
  const pair = ['2026-03-02', '2026-02-01'];
  assert.deepEqual(result, [[pair, '6ч 00м'], [all, true, false], pair, all, ['2026-02-01']]);
});

test('iPhone fields stay in sync and period captions replace previous dates', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const result = await page.evaluate(() => {
    wtInitializeValueFields();
    wtInitializeValueFields();
    const start = $('newStart');
    start.value = '10:15';
    start.dispatchEvent(new Event('input', { bubbles: true }));
    const counts = ['day', 'week', 'all', 'day'].map(unit => {
      tracker.settings.salaryPeriodUnit = unit;
      wtUpdateSalarySummary();
      return [$('salaryPeriodSummaryLabel').querySelectorAll('time').length, $('salaryNextBtn').disabled];
    });
    return {
      nested: !!start.closest('.wt-value-shell .wt-value-shell'),
      text: start.parentElement.querySelector('.wt-value-ghost').textContent,
      counts
    };
  });
  assert.deepEqual(result, {
    nested: false, text: '10:15', counts: [[1, false], [2, false], [0, true], [1, false]]
  });
});

test('Palette, shadow and corner changes leave the journal layout intact', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const card = page.locator('.new-entry-card');
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => setTheme(theme), theme);
    const before = await card.boundingBox();
    const preview = await page.addStyleTag({ content: `
      html[data-theme="${theme}"] {
        --card: rgb(250 230 210);
        --wt-panel-shade: rgb(26 47 89 / 12%);
        --panel-shadow: 0 6px 20px var(--wt-panel-shade);
        --radius: 17px;
      }
    ` });
    const style = await card.evaluate(el => {
      const css = getComputedStyle(el);
      return [css.backgroundColor, css.boxShadow, css.borderRadius];
    });
    assert.deepEqual(style, ['rgb(250, 230, 210)', 'rgba(26, 47, 89, 0.12) 0px 6px 20px 0px', '17px']);
    assert.deepEqual(await card.boundingBox(), before);
    await preview.evaluate(el => el.remove());
  }
});

test('Editor date and quantity buttons follow the active theme while held', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    entries: [{ id: 'one', date: '2026-03-15', start: '08:15', end: '16:30', hasOrder: true, orderCount: 2 }]
  } });
  await page.locator('#daysListContainer .entry-summary').click();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => setTheme(theme), theme);
    for (const selector of ['.date-stepper-btn', '.counter-btn']) {
      const button = page.locator('#daysListContainer .entry-details ' + selector).first();
      // Keep the hold target clear of the fixed bottom dock.
      await button.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await button.hover();
      await page.mouse.down();
      const state = await button.evaluate(el => {
        for (const animation of el.getAnimations()) animation.finish();
        const reference = document.createElement('span');
        reference.style.backgroundColor = document.documentElement.dataset.theme === 'dark'
          ? 'var(--wt-neutral-button-active)' : 'var(--wt-input-bg)';
        document.body.append(reference);
        const expected = getComputedStyle(reference).backgroundColor;
        reference.remove();
        return { pressed: el.matches(':active'), color: getComputedStyle(el).backgroundColor, expected };
      });
      await page.mouse.move(1, 1);
      await page.mouse.up();
      assert.ok(state.pressed, theme + ' ' + selector);
      assert.equal(state.color, state.expected, theme + ' ' + selector);
    }
  }
});

test('Period cards inherit the press tint of the selected theme', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const tints = await page.evaluate(() => {
    switchView('periods');
    const card = document.querySelector('#weeklyListContainer .swipe-row');
    return ['dark', 'light', 'dark'].map(theme => {
      setTheme(theme);
      return getComputedStyle(card).getPropertyValue('--wt-pressed-tint').replace(/\s/g, '');
    });
  });
  assert.equal(tints[0], tints[2]);
  assert.notEqual(tints[0], tints[1]);
  assert.ok(tints.every(Boolean));
});

test('Time and both counters keep equal tracks in the form, history and periods', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { orderShiftsEnabled: true },
    entries: [{ id: 'one', date: '2026-03-15', start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 12, orderShiftCount: 2 }]
  } });
  await page.locator('#newHasOrder').check({ force: true });
  await page.locator('#daysListContainer .entry-summary').click();

  await page.locator('#daysListContainer .wt-card-pressed').waitFor({ state: 'detached' });

  async function checkRows(selector, side) {
    const rows = page.locator(selector + ' :is(.time-stepper, .counter-wrap)');
    const metrics = await rows.evaluateAll(nodes => nodes.map(row => {
      const [left, shell, right] = [...row.children].map(node => node.getBoundingClientRect());
      const field = row.querySelector('input');
      const input = field.getBoundingClientRect();
      if (getComputedStyle(field).borderRadius !== getComputedStyle(field.parentElement).borderRadius ||
          getComputedStyle(row).backgroundColor !== 'rgba(0, 0, 0, 0)') throw Error('Stepper frame mismatch');
      return [left.width, right.width, left.height, right.height, input.height,
        input.left - left.right, right.left - input.right,
        input.width === shell.width && input.width > 0, input.y === left.y && input.y === right.y];
    }));
    assert.deepEqual(metrics, Array(4).fill([side, side, 46, 46, 46, 10, 10, true, true]), selector);
  }

  for (const width of [320, 355, 365, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const side = width <= 355 ? 46 : 53;
    await checkRows('.new-entry-card', side);
    await checkRows('#daysListContainer .entry-details', side);
  }
  await page.locator('#tabBtnPeriods').click();
  await page.locator('#viewWeekly .wt-period-summary').click();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await checkRows('#viewWeekly .entry-details', 44);
  }
});

test('Editing swaps the value overlay for the native field without moving its buttons', async t => {
  const page = await openApp(t);
  await page.locator('#newHasOrder').check({ force: true });
  for (const [id, value] of [['newStart', '10:15'], ['newOrderCount', '37']]) {
    const input = page.locator('#' + id);
    const row = page.locator('.time-stepper, .counter-wrap').filter({ has: input });
    const ghost = row.locator('.wt-value-ghost');
    const bounds = () => row.locator('button').evaluateAll(buttons =>
      buttons.map(button => button.getBoundingClientRect().toJSON()));
    await input.scrollIntoViewIfNeeded();
    const before = await bounds();
    await input.focus();
    await input.fill(value);
    assert.equal(await ghost.evaluate(el => getComputedStyle(el).opacity), '0');
    await input.blur();
    assert.equal(await ghost.innerText(), value);
    assert.equal(await ghost.evaluate(el => getComputedStyle(el).opacity), '1');
    assert.deepEqual(await bounds(), before);
  }
  await page.locator('label[for="newHasOrder"]').click();
  await page.locator('#newOrderCount').waitFor({ state: 'hidden' });
  await page.locator('label[for="newHasOrder"]').click();
  assert.equal(await page.locator('#newOrderCount').inputValue(), '37');
});

test('Switch hit areas cover the track and captions fit narrow journal and report rows', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 320, height: 844 });

  async function checkSwitches(selector, count, height) {
    const switches = page.locator(selector + ' .ios-switch');
    await switches.first().waitFor();
    assert.equal(await switches.count(), count);
    for (const control of await switches.all()) {
      const track = await control.locator('.slider').boundingBox();
      assert.deepEqual(await control.locator('input').boundingBox(), track, selector);
      assert.equal(track.width, 50);
      assert.equal(track.height, 28);
      const frame = await control.evaluate(el => {
        const caption = el.nextElementSibling;
        return {
          height: el.parentElement.offsetHeight,
          fits: !caption || caption.scrollWidth <= caption.clientWidth
        };
      });
      assert.deepEqual(frame, { height, fits: true }, selector);
    }
  }

  await checkSwitches('.inline-toggle-row', 2, 48);
  await page.locator('#daysListContainer .entry-summary').click();
  await page.locator('#daysListContainer .wt-card-pressed').waitFor({ state: 'detached' });
  await checkSwitches('#daysListContainer .entry-edit-switches', 2, 48);
  await page.locator('#tabBtnPeriods').click();
  await page.locator('#viewWeekly .wt-period-summary').click();
  await checkSwitches('#viewWeekly .entry-edit-switches', 2, 46);
  await page.locator('#tabBtnSettings').click();
  await checkSwitches('.settings-toggle-row', 4, 50);
});

test('Journal panels reverse without shrinking rows or leaving a gap above the Add button', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    ...example, settings: { ...example.settings, orderShiftsEnabled: true }
  } });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.evaluate(() => {
    if (!$('newHasOrder').checked) $('newHasOrder').click();
    if (!$('newTrackTime').checked) $('newTrackTime').click();
  });
  const button = page.locator('#addEntryBtn');
  const initial = await button.boundingBox();
  assert.equal(initial.height, 50);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => wtMotionReady);
  const frames = await page.evaluate(async () => {
    const panels = [$('newTimeReveal'), $('newOrderFieldsReveal')];
    const toggle = () => {
      $('newTrackTime').click();
      $('newHasOrder').click();
    };
    toggle();
    await new Promise(resolve => requestAnimationFrame(resolve));
    const heights = panels.map(panel => [...panel.querySelectorAll('.compact-step-row')]
      .map(row => row.getBoundingClientRect().height));
    toggle();
    await Promise.all(panels.map(panel => wtVisibilityAnimations.get(panel).finished));
    return { heights, restored: panels.map(panel => [
      panel.offsetHeight, getComputedStyle(panel).marginBottom, panel.style.height, panel.style.opacity
    ]) };
  });
  assert.deepEqual(frames.heights, [[46, 46], [46, 46]]);
  assert.deepEqual(frames.restored, [[102, '10px', '', ''], [102, '10px', '', '']]);
  assert.deepEqual(await button.boundingBox(), initial);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => {
    $('newTrackTime').click();
    $('newHasOrder').click();
  });
  const notes = await page.locator('#newNotes').boundingBox();
  const collapsed = await button.boundingBox();
  assert.equal(collapsed.y, notes.y + notes.height + 10);
  assert.equal(initial.y - collapsed.y, 224);
});

test('Button, date and switch overlays share press timing and respect reduced motion', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const targets = ['#qtyPlusBtn', '.new-entry-card .date-stepper-center', '.inline-toggle-row > label'];
  for (const reducedMotion of ['no-preference', 'reduce']) {
    await page.emulateMedia({ reducedMotion });
    for (const selector of targets) {
      const timing = await page.locator(selector).first().evaluate(el => {
        const style = () => getComputedStyle(el, '::after');
        const release = style().transitionDuration;
        el.classList.add('wt-pressed');
        const press = style().transitionDuration;
        const visible = style().opacity;
        el.classList.remove('wt-pressed');
        return { press, release, visible };
      });
      assert.equal(timing.press, reducedMotion === 'reduce' ? '0s' : '0.07s', selector);
      assert.equal(timing.release, reducedMotion === 'reduce' ? '0s' : '0.23s', selector);
      if (reducedMotion === 'reduce') assert.equal(timing.visible, '1', selector);
    }
  }
});

test('Add feedback keeps the journal press overlay and a stable button size', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 320, height: 844 });
  const button = page.locator('#addEntryBtn');
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const overlay = await button.evaluate(el => {
    const style = getComputedStyle(el, '::after');
    return [parseFloat(style.width) > el.offsetWidth, parseFloat(style.height) > el.offsetHeight];
  });
  assert.deepEqual(overlay, [true, true]);
  await page.mouse.move(1, 1);
  await page.mouse.up();
  for (const error of [false, true]) {
    const feedback = await button.evaluate((el, error) => {
      if (error) wtShowAddError('Укажите время работы');
      else wtShowAddConfirmation();
      const label = el.querySelector('.wt-press-label');
      return [label.textContent, label.scrollWidth <= el.clientWidth, el.offsetHeight];
    }, error);
    assert.deepEqual(feedback, [error ? 'Укажите время работы' : 'Добавлено', true, 50]);
    assert.deepEqual(await button.boundingBox(), box);
  }
});

test('Settings keep the amount and currency aligned and highlight only the focused field', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.locator('#tabBtnSettings').click();
  const enabled = page.locator('#hourlyRateEnabledCheckbox');
  if (!await enabled.isChecked()) await enabled.evaluate(el => el.click());
  await page.locator('#hourlyRateInput').waitFor();

  for (const selector of ['.hourly-rate-row', '.wt-order-price-row']) {
    const row = page.locator(selector);
    const fields = row.locator('.rate-entry-fields > :is(input, select)');
    for (const active of [0, 1]) {
      await fields.nth(active).focus();
      const state = await fields.evaluateAll(elements => elements.map(el => {
        for (const animation of el.getAnimations()) animation.finish();
        const style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        const row = el.closest('.settings-inline-row').getBoundingClientRect();
        return {
          height: box.height,
          inset: box.top - row.top,
          fits: box.right <= row.right - 5,
          size: style.fontSize,
          glow: style.boxShadow !== 'none'
        };
      }));
      assert.deepEqual(state, [0, 1].map(index => ({
        height: 50, inset: 5, fits: true, size: '16px', glow: active === index
      })), selector);
    }
  }

  await enabled.evaluate(el => el.click());
  await page.locator('#hourlyRateReveal').waitFor({ state: 'hidden' });
  await page.locator('#salaryPeriodReveal').waitFor({ state: 'hidden' });
  await enabled.evaluate(el => el.click());
  await page.locator('#orderPriceInput').waitFor();
  await page.locator('#salaryPeriodUnitSelect').waitFor();
});

test('Switches respect reduced motion and keyboard focus takes precedence over checked state', async t => {
  const page = await openApp(t);
  const input = page.locator('#newHasOrder');
  const label = page.locator('label[for="newHasOrder"]');
  const durations = () => label.locator('.slider').evaluate(track =>
    [getComputedStyle(track).transitionDuration, getComputedStyle(track, '::before').transitionDuration]);
  const edge = () => label.evaluate(el => getComputedStyle(el).borderColor);

  assert.deepEqual(await durations(), ['0s', '0s']);
  await input.check({ force: true });
  await input.blur();
  const checked = await edge();
  await page.locator('#newTrackTime').focus();
  await page.keyboard.press('Tab');
  assert.ok(await input.evaluate(el => el.matches(':focus-visible')));
  const focused = await edge();
  assert.notEqual(focused, checked);
  await page.keyboard.press('Space');
  assert.equal(await input.isChecked(), false);
  assert.equal(await edge(), focused);
  await input.blur();
  assert.notEqual(await edge(), checked);
  assert.notEqual(await edge(), focused);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.deepEqual(await durations(), ['0.18s', '0.28s']);
});

test('Changing the date keeps both switch frames and their contents in place', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const row = page.locator('.inline-toggle-row');
  const measure = () => row.evaluate(el => [...el.children].map(label => {
    const style = getComputedStyle(label);
    const boxes = [label, ...label.children].map(node => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return [x, y, width, height];
    });
    return { boxes, width: style.borderWidth, edge: style.borderColor };
  }));
  for (const width of [320, 355, 365, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const before = await measure();
    assert.deepEqual(before.map(frame => frame.width), ['1px', '1px']);
    const edges = await row.evaluate(el => [...el.children].map(label => {
      const style = getComputedStyle(label);
      const tint = getComputedStyle(label, '::after');
      return [style.overflow, parseFloat(style.borderRadius) - parseFloat(tint.borderRadius)];
    }));
    assert.deepEqual(edges, [['visible', 1], ['visible', 1]]);
    for (const button of ['#dateNextBtn', '#datePrevBtn']) {
      await page.locator(button).evaluate(el => el.click());
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
      assert.deepEqual(await measure(), before, String(width));
    }
  }
});

test('Salary and calendar navigation stay aligned across widths and period changes', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.clock.setFixedTime(new Date('2026-03-15T12:00:00Z'));
  await page.evaluate(() => {
    tracker.settings.hourlyRateEnabled = true;
    tracker.settings.salaryPeriodUnit = 'week';
    wtUpdateSalarySummary();
  });

  for (const width of [320, 355, 365, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const [salary, date] = await page.evaluate(() => {
      const tracks = selector => [...document.querySelector(selector).children].map(el => {
        const { x, width, height } = el.getBoundingClientRect();
        return { x, width, height };
      });
      return [tracks('#salarySummaryTile .journal-nav'), tracks('.new-entry-card .journal-nav')];
    });
    assert.deepEqual(salary, date);
    const [left, center, right] = salary;
    assert.equal(left.width, width <= 355 ? 46 : 53);
    assert.equal(left.width, right.width);
    assert.equal(center.x - left.x - left.width, 10);
    assert.equal(right.x - center.x - center.width, 10);
    assert.ok(salary.every(track => track.height === 68));
  }

  const result = await page.evaluate(() => {
    const start = $('newDate').value;
    const caption = $('salaryPeriodSummaryLabel');
    const original = caption.dataset.periodKey;
    $('salaryPrevBtn').click();
    const previous = caption.dataset.periodKey;
    $('dateNextBtn').click();
    const independent = caption.dataset.periodKey === previous && $('newDate').value !== start;
    $('datePrevBtn').click();
    $('salaryNextBtn').click();
    const restored = caption.dataset.periodKey === original && $('newDate').value === start;
    tracker.settings.salaryPeriodUnit = 'all';
    wtUpdateSalarySummary();
    const disabled = $('salaryPrevBtn').disabled && $('salaryNextBtn').disabled;
    tracker.settings.hourlyRateEnabled = false;
    wtUpdateSalarySummary();
    return [previous !== original, independent, restored, disabled, $('salarySummaryTile').offsetHeight];
  });
  assert.deepEqual(result, [true, true, true, true, 0]);
});

test('Large totals and rates remain readable at narrow widths and enlarged text sizes', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { hourlyRateEnabled: true, salaryPeriodUnit: 'all', orderShiftsEnabled: true,
      hourlyRate: 9999999.99, orderPrice: 9999999.99 },
    entries: [13, 14, 15].map(day => ({
      id: String(day), date: '2026-09-' + day, start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 54321, orderShiftCount: 12
    }))
  } });
  for (const [width, scale] of [[320, 100], [320, 150], [356, 130], [390, 150], [430, 100]]) {
    await page.setViewportSize({ width, height: 900 });
    const failures = await page.evaluate(scale => {
      document.documentElement.style.fontSize = scale + '%';
      switchView('main');
      const failures = [];
      const fits = el => {
        if (!el.clientWidth || el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
          failures.push(el.id || el.className);
        }
      };
      for (const id of ['totalHoursDisplay', 'totalOrdersDisplay', 'totalOrderShiftsDisplay', 'totalEarningsDisplay']) {
        fits($(id));
      }
      switchView('settings');
      const context = document.createElement('canvas').getContext('2d');
      const fields = document.querySelectorAll('#viewSettings select, .rate-entry-fields input');
      for (const el of fields) {
        if (!el.clientWidth) continue;
        const style = getComputedStyle(el);
        context.font = [style.fontWeight, style.fontSize, style.fontFamily].join(' ');
        const values = el.options ? [...el.options].map(option => option.textContent) : [el.value];
        const space = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        for (const text of values) {
          if (!text || context.measureText(text).width > space + 1) failures.push([el.id, text]);
        }
      }
      return failures;
    }, scale);
    assert.deepEqual(failures, [], [width, scale].join(' / '));
  }
});

test('Enlarged period headings leave space for disclosure and editor controls', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    entries: [{ id: 'one', date: '2026-09-15', start: '08:15', end: '16:30', hasOrder: true, orderCount: 54321 }]
  } });
  await page.setViewportSize({ width: 320, height: 900 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
  await page.locator('#tabBtnPeriods').click();
  for (const period of ['weekly', 'monthly', 'yearly', 'alltime']) {
    await page.evaluate(period => switchPeriod(period), period);
    await page.locator('.wt-period-summary:visible').first().click();
    const entry = page.locator('.wt-period-entry-head:visible').first();
    if (await entry.getAttribute('aria-expanded') === 'false') await entry.click();
    const pane = page.locator('.wt-period-pane:visible');
    await pane.locator('.entry-details:visible').first().waitFor();
    const failures = await pane.evaluate(root => {
      const failures = [];
      for (const heading of root.querySelectorAll('.entry-summary-main')) {
        const title = heading.querySelector('.day-date-text');
        const edge = heading.querySelector('.wt-history-disclosure');
        if (title.getBoundingClientRect().right > edge.getBoundingClientRect().left ||
            title.scrollWidth > title.clientWidth + 1) failures.push(title.textContent);
      }
      for (const el of root.querySelectorAll('.date-stepper-center, .wt-value-ghost, .ios-switch + span')) {
        if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) failures.push(el.textContent);
      }
      return failures;
    });
    assert.deepEqual(failures, [], period);
  }
});

test('Mixed-currency salary remains scrollable between fixed arrows on a narrow screen', async t => {
  const entries = ['RUB', 'EUR', 'USD'].map((currency, index) => ({
    id: String(index), date: '2026-03-0' + (index + 1), start: '08:00', end: '16:00',
    compensation: { hourlyRate: 12345, orderPrice: 0, currency }
  }));
  const page = await openApp(t, { standalone: true, seed: {
    settings: { hourlyRateEnabled: true, salaryPeriodUnit: 'all' }, entries
  } });
  await page.setViewportSize({ width: 320, height: 844 });
  const result = await page.evaluate(() => {
    const panel = document.querySelector('.journal-salary-value');
    const range = document.createRange();
    range.selectNodeContents($('totalEarningsDisplay'));
    const bounds = panel.getBoundingClientRect();
    const first = range.getBoundingClientRect().left >= bounds.left;
    panel.scrollLeft = panel.scrollWidth;
    const last = range.getBoundingClientRect().right <= bounds.right;
    return {
      first, last, scrolled: panel.scrollLeft > 0,
      neutral: !$('salarySummaryTile').hasAttribute('data-dominant-tier'),
      framed: $('salaryPrevBtn').getBoundingClientRect().right < bounds.left &&
        $('salaryNextBtn').getBoundingClientRect().left > bounds.right
    };
  });
  assert.deepEqual(result, { first: true, last: true, scrolled: true, neutral: true, framed: true });
});

test('Grouped journal entries preserve off-day colors and fit narrow time intervals', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [
    { id: 'early', date: '2026-03-15', start: '08:15', end: '16:30' },
    { id: 'late', date: '2026-03-15', start: '17:00', end: '18:30' },
    { id: 'off1', date: '2026-03-14' },
    { id: 'off2', date: '2026-03-14' }
  ] } });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.locator('.wt-day-group:not(.wt-day-group-off) .wt-day-group-head').first().click();
  const interval = page.locator('.wt-subentry-interval').first();
  await interval.waitFor();
  assert.ok(await interval.evaluate(el => {
    const row = el.parentElement;
    return row.scrollWidth <= row.clientWidth && el.scrollWidth <= el.clientWidth;
  }));

  for (const [theme, count, label] of [
    ['light', 'rgb(82, 55, 115)', 'rgb(255, 193, 206)'],
    ['dark', 'rgb(231, 204, 255)', 'rgb(84, 37, 46)']
  ]) {
    await page.evaluate(theme => setTheme(theme), theme);
    const head = page.locator('.wt-day-group-off .wt-day-group-head').first();
    assert.deepEqual(await head.evaluate(el => ({
      count: getComputedStyle(el.querySelector('.wt-group-count')).color,
      label: getComputedStyle(el.querySelector('.wt-day-off-label')).backgroundColor
    })), { count, label });
  }
});

test('Only period summaries shrink individual values on press and respect reduced motion', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const pressedScales = locator => locator.evaluate(async el => {
    el.classList.add('wt-pressed');
    const values = [...el.querySelectorAll('.day-badge, .day-date-text, .wt-card-time-value, .entry-chip')];
    for (const value of values) {
      for (const animation of value.getAnimations()) animation.finish();
    }
    const scales = values.map(value => {
      const { transform } = getComputedStyle(value);
      return transform === 'none' ? 1 : new DOMMatrixReadOnly(transform).a;
    });
    el.classList.remove('wt-pressed');
    return scales;
  });
  const journal = await pressedScales(page.locator('#daysListContainer .entry-summary').first());
  assert.ok(journal.length >= 4 && journal.every(scale => scale === 1));
  await page.evaluate(() => switchView('periods'));
  const summary = page.locator('#viewWeekly .wt-period-summary').first();
  const periods = await pressedScales(summary);
  assert.ok(periods.length >= 4 && periods.every(scale => Math.abs(scale - .9) < .001));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.ok((await pressedScales(summary)).every(scale => scale === 1));
});

async function dragSummary(page, row, distance) {
  const summary = row.locator(':scope > .day-card > .entry-summary');
  await summary.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const rect = await summary.boundingBox();
  const x = rect.x + rect.width * .75;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - distance, y, { steps: 5 });
}

test('A nested swipe keeps the parent still and deletes only the selected entry', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [
    { id: 'early', date: '2026-03-15', start: '08:15', end: '12:00' },
    { id: 'late', date: '2026-03-15', start: '13:00', end: '16:00' }
  ] } });
  await page.locator('.wt-day-group-head').click();
  const row = page.locator('.wt-day-subentry[data-entry-id="early"]');
  await row.waitFor();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.wt-day-group')).transform === 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await dragSummary(page, row, 160);
  await page.waitForFunction(() => {
    const row = document.querySelector('.wt-day-subentry.swipe-ready');
    return row && getComputedStyle(row.querySelector('.entry-summary'), '::after').opacity === '1' &&
      Math.abs(new DOMMatrixReadOnly(getComputedStyle(row).transform).a - .98) < .001;
  });
  const result = await row.evaluate(el => {
    const frame = getComputedStyle(el, '::after');
    const card = el.querySelector('.day-card');
    const parent = el.closest('.wt-day-group');
    return {
      parent: getComputedStyle(parent.querySelector('.day-card')).transform,
      parentAction: getComputedStyle(parent.querySelector('.swipe-back')).visibility,
      action: getComputedStyle(el.querySelector('.swipe-back')).visibility,
      outline: [frame.borderTopWidth, frame.borderBottomWidth, frame.borderRadius],
      aboveCard: Number(frame.zIndex) > Number(getComputedStyle(card).zIndex),
      capped: Math.abs(new DOMMatrixReadOnly(getComputedStyle(card).transform).e + el.offsetWidth / 3) < 1
    };
  });
  assert.deepEqual(result, {
    parent: 'none', parentAction: 'hidden', action: 'visible',
    outline: ['1px', '1px', '19px'], aboveCard: true, capped: true
  });
  const timings = await row.evaluateHandle(el => {
    const durations = {};
    const observer = new MutationObserver(() => {
      if (!el.classList.contains('swipe-completing')) return;
      durations.dismiss = getComputedStyle(el.querySelector('.day-card')).transitionDuration;
      durations.collapse = getComputedStyle(el).transitionDuration;
      observer.disconnect();
    });
    observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    return durations;
  });
  await page.mouse.up();
  await row.waitFor({ state: 'detached' });
  assert.deepEqual(await timings.jsonValue(), { dismiss: '0.22s', collapse: '0.065s, 0.065s' });
  assert.deepEqual(await page.evaluate(() => activeEntries().map(entry => entry.id)), ['late']);
  await page.locator('#undoDeleteBtn').click();
  await page.waitForFunction(() => activeEntries().length === 2);
  assert.deepEqual(await page.evaluate(() => activeEntries().map(entry => entry.id).sort()), ['early', 'late']);
});

test('Cancelled swipes return the frame and face together without overshooting', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const selector of ['#daysListContainer', '#viewWeekly']) {
    if (selector === '#viewWeekly') await page.evaluate(() => switchView('periods'));
    const row = page.locator(selector + ' .swipe-row').first();
    const resting = await row.evaluate(el => el.getBoundingClientRect().width);
    await dragSummary(page, row, 160);
    await page.waitForFunction(selector => document.querySelector(selector + ' .swipe-ready'), selector);
    const samples = await row.evaluate(async el => {
      const face = el.querySelector(':scope > .day-card');
      await Promise.allSettled(el.getAnimations().map(a => a.finished));
      el.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'mouse', isPrimary: true }));
      const transitions = [...el.getAnimations(), ...face.getAnimations()].filter(a => a.transitionProperty === 'transform');
      const frames = [];
      for (const progress of [0, .25, .5, .65, .9, 1]) {
        for (const animation of transitions) {
          animation.pause();
          animation.currentTime = animation.effect.getTiming().duration * progress;
        }
        const rect = el.getBoundingClientRect();
        frames.push([rect.width, face.getBoundingClientRect().left - rect.left - el.clientLeft]);
      }
      for (const animation of transitions) animation.finish();
      return { frames, durations: transitions.map(a => a.effect.getTiming().duration) };
    });
    await page.mouse.up();
    assert.equal(samples.durations.length, selector === '#daysListContainer' ? 2 : 1);
    assert.equal(new Set(samples.durations).size, 1);
    assert.ok(samples.frames[0][1] < -50);
    for (const [i, [width, offset]] of samples.frames.entries()) {
      assert.ok(width <= resting + .01 && offset <= .01, JSON.stringify(samples));
      if (i) assert.ok(offset >= samples.frames[i - 1][1] - .01, JSON.stringify(samples));
    }
    await page.waitForFunction(selector => !document.querySelector(selector + ' .wt-swipe-returning'), selector);
    assert.equal(await row.evaluate(el => el.getBoundingClientRect().width), resting);
  }
});

test('A fresh tap opens a period immediately after a cancelled swipe', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.evaluate(() => switchView('periods'));
  const row = page.locator('#viewWeekly .swipe-row').first();
  await dragSummary(page, row, 65);
  await page.mouse.up();
  const summary = row.locator('.wt-period-summary');
  assert.equal(await summary.getAttribute('aria-expanded'), 'false');
  await summary.click();
  assert.equal(await summary.getAttribute('aria-expanded'), 'true');
});

test('Cancelling a ready swipe resets journal and period cards without deleting data', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  for (const selector of ['#daysListContainer', '#viewWeekly']) {
    if (selector === '#viewWeekly') await page.evaluate(() => switchView('periods'));
    const row = page.locator(selector + ' .swipe-row').first();
    await dragSummary(page, row, 160);
    await row.locator(':scope.swipe-ready').waitFor();
    assert.ok(await row.evaluate(el => {
      const action = el.querySelector('.swipe-back, .wt-period-delete').getBoundingClientRect();
      const face = el.querySelector('.day-card').getBoundingClientRect();
      return action.left > el.getBoundingClientRect().left && action.left < face.right;
    }), selector);
    await row.dispatchEvent('pointercancel', { isPrimary: true, pointerType: 'mouse' });
    await page.mouse.up();
    await page.waitForFunction(selector => {
      const row = document.querySelector(selector + ' .swipe-row');
      return !row.matches('.is-swiping, .swipe-ready, .wt-swipe-returning') &&
        getComputedStyle(row.querySelector('.day-card')).transform === 'none' &&
        getComputedStyle(row.querySelector('.swipe-back, .wt-period-delete')).visibility === 'hidden';
    }, selector);
    assert.deepEqual(await page.evaluate(() => activeEntries().map(entry => entry.id)), ['night']);
  }
});

test('Opening a period and its editor starts at zero and follows a collapsing child', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const result = await page.evaluate(async () => {
    switchView('periods');
    const week = $('weeklyListContainer').firstElementChild;
    const days = week.querySelector('.wt-period-days');
    const summary = week.querySelector('.wt-period-summary');
    const start = week.offsetHeight;
    summary.click();
    const first = week.offsetHeight - start;
    await wtVisibilityAnimations.get(days).finished;
    const entry = days.querySelector('.wt-period-entry');
    const head = entry.querySelector('.wt-period-entry-head');
    const body = entry.querySelector('.entry-details');
    const closed = entry.offsetHeight;
    head.click();
    const second = entry.offsetHeight - closed;
    await wtVisibilityAnimations.get(body).finished;
    summary.click();
    await wtVisibilityAnimations.get(days).finished;

    summary.click();
    const parentMotion = wtVisibilityAnimations.get(days).finished;
    head.click();
    const childMotion = wtVisibilityAnimations.get(body).finished;
    let excess = 0;
    while (wtVisibilityAnimations.has(days)) {
      excess = Math.max(excess, days.offsetHeight - days.firstElementChild.offsetHeight);
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    await Promise.all([parentMotion, childMotion]);
    return [first, second, excess, entry.offsetHeight - closed, days.style.maxHeight, body.style.maxHeight];
  });
  assert.deepEqual(result, [0, 0, 0, 0, '', '']);
});

test('Reversing editor switches keeps the current editor until all rows settle', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { orderShiftsEnabled: true },
    entries: [{ id: 'one', date: '2026-03-15', start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 12, orderShiftCount: 2 }]
  } });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const view of ['main', 'periods']) {
    const result = await page.evaluate(async view => {
      const report = view === 'periods';
      const root = $(report ? 'weeklyListContainer' : 'daysListContainer');
      if (report) {
        switchView(view);
        root.querySelector('.wt-period-summary').click();
        await wtVisibilityAnimations.get(root.querySelector('.wt-period-days')).finished;
      } else {
        root.querySelector('.entry-summary').click();
        await wtVisibilityAnimations.get(root.querySelector('.entry-details')).finished;
      }
      const editor = () => root.querySelector('.entry-details');
      const original = editor();
      const revision = tracker.renderRevision;
      const closing = setEntryOrder('one', false);
      await new Promise(resolve => requestAnimationFrame(resolve));
      const opening = setEntryOrder('one', true);
      await closing;
      const retained = original.isConnected;
      await opening;
      const reversed = tracker.renderRevision - revision;
      // Keep at least one working field enabled. Reports omit days off.
      await toggleEntryTime('one', false);
      const before = editor().offsetHeight;
      const time = toggleEntryTime('one', true);
      const jumps = [editor().offsetHeight - before];
      await Promise.all([time, setEntryOrder('one', false)]);
      const parallel = tracker.renderRevision - revision - reversed - 1;
      const withoutOrder = editor().offsetHeight;
      const order = setEntryOrder('one', true);
      jumps.push(editor().offsetHeight - withoutOrder);
      await order;
      return [retained, reversed, parallel, jumps, editor().querySelectorAll('.wt-revealing').length,
        editor().querySelector('[data-field="orderCount"]').value, editor().querySelector('[data-field="orderShiftCount"]').value];
    }, view);
    assert.deepEqual(result, [true, 1, 1, [0, 0], 0, '12', '2'], view);
  }
});

test('Journal toggles remove empty rows and restore the order draft after a day off', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { orderShiftsEnabled: true },
    entries: [{ id: 'one', date: '2026-03-15', start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 12, orderShiftCount: 2 }]
  } });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const row = page.locator('#daysListContainer [data-entry-id="one"]');
  await row.locator('.entry-summary').click();
  await page.waitForFunction(() => !document.querySelector('#daysListContainer .entry-details.wt-revealing'));

  async function toggle(field) {
    const input = await row.locator('[data-entry-track-' + field + ']').elementHandle();
    await input.evaluate(el => el.click());
    await page.waitForFunction(el => !el.isConnected, input);
  }
  async function checkOrderLayout() {
    const result = await row.evaluate(el => {
      const bounds = selector => el.querySelector(selector).getBoundingClientRect();
      const switches = bounds('.entry-edit-switches');
      const orders = bounds('.entry-edit-order-row');
      const shifts = bounds('.entry-edit-order-shift-row');
      const description = bounds('.entry-edit-description');
      return [bounds('.entry-edit-time-fields').height, orders.top - switches.bottom,
        shifts.top - orders.bottom, description.top - shifts.bottom,
        el.querySelector('[data-field="orderCount"]').value];
    });
    assert.deepEqual(result, [0, 10, 10, 10, '12']);
  }

  await toggle('time');
  await checkOrderLayout();
  await toggle('order');
  assert.equal(await row.locator('.is-day-off .entry-details').isVisible(), true);
  assert.equal(await row.locator('.entry-edit-step-row:visible').count(), 0);
  await toggle('order');
  await checkOrderLayout();
  await toggle('time');
  assert.equal(await row.locator('.entry-edit-step-row:visible').count(), 4);
});

test('Period frames keep their tier and nested carets follow the theme', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.locator('#tabBtnPeriods').click();
  const row = page.locator('#viewWeekly .wt-agg-swipe').first();
  await row.locator('.wt-period-summary').click();
  await row.locator('.wt-period-entry').first().waitFor();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => setTheme(theme), theme);
    const mismatches = await row.evaluate((row, theme) => {
      const card = row.querySelector('.wt-agg-swipe-card');
      const entry = row.querySelector('.wt-period-entry');
      const reference = document.createElement('span');
      row.append(reference);
      const color = name => {
        reference.style.color = 'var(--wt-' + name + ')';
        return getComputedStyle(reference).color;
      };
      const tiers = ['gray', 'green', 'blue', 'purple', 'orange', 'mythic'];
      const failures = [];
      for (const [i, tier] of tiers.entries()) {
        const nested = tiers[(i + 1) % tiers.length];
        card.dataset.dominantTier = tier;
        entry.className = 'wt-period-entry wt-period-entry-' + nested;
        const edge = color('tier-' + tier + '-edge');
        const caretEdge = theme === 'light' ? color('caret-edge') : edge;
        if (getComputedStyle(row).borderTopColor !== edge ||
            getComputedStyle(card).backgroundColor !== color('tier-' + tier + '-surface') ||
            getComputedStyle(entry).borderTopColor !== color('tier-' + nested + '-edge') ||
            getComputedStyle(entry).backgroundColor !== color('tier-' + nested + '-surface') ||
            getComputedStyle(entry.querySelector('.entry-summary-caret')).borderTopColor !== caretEdge) {
          failures.push(tier);
        }
      }
      entry.className = 'wt-period-entry wt-period-entry-gray wt-period-entry-off';
      if (getComputedStyle(entry).borderTopColor !== color('off-period-edge') ||
          getComputedStyle(entry).backgroundColor !== color('off-surface')) failures.push('off');
      reference.remove();
      return failures;
    }, theme);
    assert.deepEqual(mismatches, [], theme);
  }
});

test('Page and message offsets follow dock size and the bottom safe area', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const measure = () => page.evaluate(() => {
    const dock = document.querySelector('.bottom-dock').getBoundingClientRect().height;
    const gap = id => {
      const el = document.getElementById(id);
      el.hidden = false;
      const distance = innerHeight - dock - el.getBoundingClientRect().bottom;
      el.hidden = true;
      return distance;
    };
    return {
      dock,
      pageGap: parseFloat(getComputedStyle(document.body).paddingBottom) - dock,
      undoGap: gap('undoBar'),
      noticeGap: gap('wtNotice')
    };
  });
  const initial = await measure();
  assert.ok(initial.pageGap > 0);
  assert.equal(initial.undoGap, 8);
  assert.equal(initial.noticeGap, 54);
  await page.evaluate(() => {
    const root = document.documentElement.style;
    root.setProperty('--safe-bottom', '34px');
    root.setProperty('--wt-action-height', '56px');
    root.setProperty('--wt-dock-padding', '12px');
  });
  assert.deepEqual(await measure(), { ...initial, dock: 115 });
});

test('Stacked messages clear the dock and keep undo and navigation tappable', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.evaluate(() => {
    showUndoDelete('one');
    showNotice('Long status message '.repeat(5), 'error', 30000);
  });
  for (const [width, height] of [[320, 568], [568, 320]]) {
    await page.setViewportSize({ width, height });
    const notice = await page.locator('#wtNotice').boundingBox();
    const undo = await page.locator('#undoBar').boundingBox();
    const dock = await page.locator('.bottom-dock').boundingBox();
    assert.ok(notice.y >= 0 && notice.y + notice.height <= undo.y - 8);
    assert.equal(dock.y - undo.y - undo.height, 8);
    for (const selector of ['#undoDeleteBtn', '#dockActions', '#wtSaveShortcutBtn']) {
      assert.ok(await page.locator(selector).evaluate(el => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }), selector);
    }
  }
});

test('Dialogs pause undo and defer new notices until the final dismissal', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.clock.install();
  await page.evaluate(() => showUndoDelete('one'));
  await page.clock.fastForward(3000);
  await page.evaluate(() => {
    showActionsSheet();
    showNotice('Queued');
    showActionsSheet();
  });
  await page.clock.fastForward(10000);
  assert.ok(await page.locator('.wt-messages').evaluate(el => el.inert));
  assert.ok(await page.locator('#undoBar').isHidden());
  assert.ok(await page.locator('#wtNotice').isHidden());
  await page.evaluate(() => closeSheet());
  assert.ok(await page.locator('#wtNotice').isVisible());
  assert.ok(await page.locator('#undoBar').isVisible());
  await page.clock.fastForward(3800);
  assert.ok(await page.locator('#wtNotice').isHidden());
  assert.ok(await page.locator('#undoBar').isVisible());
  await page.clock.fastForward(2000);
  assert.ok(await page.locator('#undoBar').isHidden());
});

test('Trash actions remove restored and permanently deleted entries from pending undo', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.evaluate(async () => {
    const night = tracker.entries.find(entry => entry.id === 'night');
    night.deletedAt = Date.now();
    await persistEntry(night);
    showUndoDelete(['night', 'trash']);
    showTrashSheet();
  });
  await page.locator('[data-restore="night"]').click();
  await page.locator('[data-restore="night"]').waitFor({ state: 'detached' });
  assert.deepEqual(await page.evaluate(() => pendingUndoIds), ['trash']);
  assert.equal(await page.locator('#undoText').textContent(), 'Запись в корзине');
  await page.evaluate(() => hardDeleteFromTrash('trash'));
  await page.locator('#confirmYesBtn').click();
  await page.waitForFunction(() => !pendingUndoIds.length);
  await page.evaluate(() => closeSheet());
  assert.ok(await page.locator('#undoBar').isHidden());
});

test('Closing sheets block taps through to undo and the dock until the animation ends', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.ok(await page.evaluate(() => {
    showUndoDelete('one');
    const buttons = ['undoDeleteBtn', 'dockActions'].map(id => document.getElementById(id));
    const points = buttons.map(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [x + width / 2, y + height / 2];
    });
    const blocked = () => buttons.every((el, i) => !el.contains(document.elementFromPoint(...points[i])));
    showActionsSheet();
    const covered = blocked();
    closeSheet();
    return covered && blocked();
  }));
  await page.locator('.modal-overlay').waitFor({ state: 'detached' });
  await page.locator('#undoDeleteBtn').click({ trial: true });
  await page.locator('#dockActions').click({ trial: true });
});

test('Landscape cutouts keep the active pane, actions and dock inside the safe area', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 568, height: 320 });
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--safe-side', '44px');
    document.documentElement.style.setProperty('--safe-bottom', '21px');
    showActionsSheet();
  });
  const targets = ['.wt-primary-tabs', '.wt-section-pane.is-active', '.dock-inner', '.modal-content'];
  for (const selector of targets) {
    const box = await page.locator(selector).boundingBox();
    assert.ok(box.x >= 44 && box.x + box.width <= 524, selector);
  }
  const dock = await page.locator('.dock-inner').boundingBox();
  assert.ok(dock.y + dock.height <= 320 - 21);
});

test('Focus clears the dock and leaves an already visible field in place', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 844, height: 390 });
  const result = await page.evaluate(async () => {
    document.documentElement.style.setProperty('--safe-bottom', '21px');
    const field = $('newNotes');
    const dock = document.querySelector('.bottom-dock');
    const gap = () => dock.getBoundingClientRect().top - field.getBoundingClientRect().bottom;
    const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.scrollBy({ top: -gap() - 24, behavior: 'instant' });
    const covered = gap() < 0;
    field.focus({ preventScroll: true });
    await settle();
    const clear = gap() >= 10;
    field.blur();
    const top = window.scrollY;
    field.focus({ preventScroll: true });
    await settle();
    return { covered, clear, stable: window.scrollY === top };
  });
  assert.deepEqual(result, { covered: true, clear: true, stable: true });
});

test('Keyboard resizing reveals the focused field without moving a locked sheet background', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 844, height: 390 });
  const keyboard = async (height, offsetTop = 0) => page.evaluate(async ({ height, offsetTop }) => {
    // Desktop WebKit does not present an iOS keyboard. Keep the layout viewport fixed.
    Object.defineProperties(visualViewport, {
      height: { configurable: true, value: height },
      offsetTop: { configurable: true, value: offsetTop }
    });
    visualViewport.dispatchEvent(new Event('resize'));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, { height, offsetTop });
  const check = async selector => {
    const field = page.locator(selector).first();
    await field.evaluate(el => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus({ preventScroll: true });
    });
    await keyboard(170, 15);
    const visible = await field.evaluate(el => {
      const box = el.getBoundingClientRect();
      const boundary = el.closest('.modal-content')?.getBoundingClientRect().bottom ??
        document.querySelector('.bottom-dock').getBoundingClientRect().top;
      return document.activeElement === el && box.top >= 15 && box.bottom <= Math.min(185, boundary) - 6;
    });
    assert.ok(visible, selector);
    await field.blur();
    await keyboard(390);
  };
  await check('#newNotes');
  await page.locator('#daysListContainer .entry-summary').first().click();
  await check('#daysListContainer .entry-edit-description');
  await page.locator('#tabBtnPeriods').click();
  await page.locator('#viewWeekly .wt-period-summary').first().click();
  await check('#viewWeekly .entry-edit-description');
  await page.locator('#tabBtnSettings').click();
  await check('#orderPriceInput');
  const top = await page.evaluate(() => {
    const top = window.scrollY;
    showConfirm({ title: 'Confirm', text: 'Type OK', requireTypedWord: 'OK', onConfirm() {} });
    return top;
  });
  await check('#confirmTypedInput');
  await page.evaluate(() => closeSheet());
  assert.equal(await page.evaluate(() => window.scrollY), top);
});

test('Rotation preserves input and cancels an unfinished section drag', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const notes = page.locator('#newNotes');
  await notes.fill('Draft');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => {
    const field = $('newNotes').getBoundingClientRect();
    return field.top >= 0 && field.bottom < document.querySelector('.bottom-dock').getBoundingClientRect().top;
  }, null, { timeout: 3000 });
  assert.equal(await notes.inputValue(), 'Draft');
  assert.ok(await notes.evaluate(el => document.activeElement === el));
  await notes.blur();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const header = await page.locator('.top-header').boundingBox();
  await page.mouse.move(header.x + 300, header.y + 10);
  await page.mouse.down();
  await page.mouse.move(header.x + 150, header.y + 10, { steps: 4 });
  assert.equal(await page.locator('.wt-track-visible').count(), 2);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.wt-section-dragging').waitFor({ state: 'detached', timeout: 3000 });
  await page.mouse.up();
  assert.equal(await page.locator('.wt-section-pane:visible').count(), 1);
  assert.equal(await notes.inputValue(), 'Draft');
});

test('Field spacing changes leave section gaps and dock buttons in place', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const measure = () => page.evaluate(() => {
    const style = selector => getComputedStyle(document.querySelector(selector));
    return {
      field: style('.new-entry-card .description-field').marginBottom,
      section: style('.new-entry-card').marginBottom,
      dock: style('.dock-inner').columnGap
    };
  });
  const initial = await measure();
  await page.evaluate(() => document.documentElement.style.setProperty('--wt-field-spacing', '17px'));
  assert.deepEqual(await measure(), { ...initial, field: '17px' });
});

function channels(color) {
  const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
  assert.ok(match, 'Expected opaque sRGB, received ' + color);
  return match.slice(1).map(Number);
}

function luminance(rgb) {
  const [r, g, b] = rgb.map(channel => {
    const c = Number(channel) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(ink, background, opacity = 1) {
  const surface = channels(background);
  const text = channels(ink).map((value, i) => value * opacity + surface[i] * (1 - opacity));
  const a = luminance(text), b = luminance(surface);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

for (const theme of ['light', 'dark']) {
  test('Help, trash and dialog text remain readable in ' + theme, async t => {
    const page = await openApp(t, { standalone: true, seed: { ...example, settings: { ...example.settings, theme } } });
    async function check(selector) {
      const samples = await page.locator(selector).evaluateAll(nodes => nodes.map(el => {
        const text = getComputedStyle(el, el.matches('input') ? '::placeholder' : null);
        let surface = el;
        while (getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') surface = surface.parentElement;
        return {
          name: el.id || el.className, visible: !!el.getClientRects().length,
          ink: text.color, opacity: Number(text.opacity), background: getComputedStyle(surface).backgroundColor
        };
      }));
      assert.ok(samples.length, selector);
      for (const { name, visible, ink, background, opacity } of samples) {
        assert.ok(visible, name);
        const ratio = contrast(ink, background, opacity);
        assert.ok(ratio >= 4.5, name + ' ' + ratio.toFixed(2));
      }
    }

    await page.locator('#tabBtnSettings').click();
    for (const summary of await page.locator('#viewSettings details summary').all()) {
      await summary.click();
      await check('details[open] .wt-help-text');
      await summary.click();
    }
    await check('.wt-storage-information .stat-sub, .settings-help:visible, .footer-note');
    await page.locator('#openTrashBtn').click();
    await check('.trash-overline, .trash-entry-meta, .trash-entry-extra, .trash-footer, .trash-action-restore, .trash-clear-all');
    await page.evaluate(() => showImportPreviewSheet({ entries: [] }));
    await check('.sheet-text, .modal-item-btn');
    await page.evaluate(() => showConfirm({
      title: 'Удалить записи?', text: 'Подтвердите действие', requireTypedWord: 'ДА', danger: true, onConfirm() {}
    }));
    await check('.sheet-text, #confirmTypedInput');
    const yes = page.locator('#confirmYesBtn');
    const paint = () => yes.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
    const inactive = await paint();
    assert.ok(await yes.isDisabled());
    assert.equal(await yes.evaluate(el => getComputedStyle(el).opacity), '1');
    await check('#confirmYesBtn');
    await page.locator('#confirmTypedInput').fill('ДА');
    assert.ok(await yes.isEnabled());
    assert.notDeepEqual(await paint(), inactive);
    await check('#confirmYesBtn');
  });

  test('Journal and period cards keep readable text across all tiers and days off in ' + theme, async t => {
    const page = await openApp(t, { standalone: true, seed: cardSeed(theme) });
    const journal = page.locator('#daysListContainer');
    await journal.locator('.wt-day-group-head').evaluateAll(nodes => nodes.forEach(node => node.click()));
    const samples = await journal.evaluate(cardText);
    await page.locator('#tabBtnPeriods').click();
    const weeks = page.locator('#viewWeekly');
    await weeks.locator('.wt-period-summary').evaluateAll(nodes => nodes.forEach(node => node.click()));
    samples.push(...await weeks.evaluate(cardText));

    for (const tier of tiers) {
      assert.ok(await journal.locator('.wt-earnings-' + tier).count(), tier);
      assert.ok(await weeks.locator('[data-dominant-tier="' + tier + '"]').count(), tier);
      assert.ok(await weeks.locator('.wt-period-entry-' + tier).count(), tier);
    }
    const roles = [
      'wt-day-off-label', 'wt-period-no-work', 'wt-subentry-heading', 'wt-group-count',
      'entry-summary-note', 'wt-history-tier-name', 'wt-period-tier-name', 'day-badge',
      'wt-card-time-value', 'earnings', 'hours', 'orders', 'order-shifts'
    ];
    for (const name of roles) {
      assert.ok(samples.some(sample => sample.role.split(' ').includes(name)), name);
    }
    const failures = new Set();
    for (const { role, ink, background } of samples) {
      const ratio = contrast(ink, background);
      if (ratio < 4.5) failures.add([role, ink, background, ratio.toFixed(2)].join(' '));
    }
    t.diagnostic(theme + ' ' + samples.length + ' labels');
    assert.deepEqual([...failures], [], theme);
  });
}

test('Light controls stay distinct from panels and inactive actions remain readable', async t => {
  const page = await openApp(t, { standalone: true, seed: cardSeed('light') });
  await page.evaluate(() => {
    if ($('newHasOrder').checked) $('newHasOrder').click();
    tracker.settings.hourlyRateEnabled = true;
    tracker.settings.salaryPeriodUnit = 'all';
    $('salarySummaryTile').hidden = false;
    wtUpdateSalarySummary();
  });
  const colors = await page.evaluate(() => {
    const field = getComputedStyle($('newNotes'));
    const control = getComputedStyle($('datePrevBtn'));
    const track = $('newHasOrder').nextElementSibling;
    const label = getComputedStyle(track.closest('label'));
    const arrow = getComputedStyle($('salaryNextBtn'));
    return {
      track: getComputedStyle(track).backgroundColor, thumb: getComputedStyle(track, '::before').backgroundColor,
      label: label.backgroundColor, field: field.backgroundColor, fieldEdge: field.borderColor,
      button: control.backgroundColor, buttonEdge: control.borderColor,
      ink: arrow.color, opacity: Number(arrow.opacity),
      panel: getComputedStyle($('salarySummaryTile')).backgroundColor
    };
  });
  assert.ok(contrast(colors.track, colors.thumb) >= 3);
  assert.ok(contrast(colors.track, colors.label) >= 3);
  assert.ok(contrast(colors.fieldEdge, colors.field) >= 3);
  assert.ok(contrast(colors.buttonEdge, colors.button) >= 3);
  assert.ok(await page.locator('#salaryNextBtn').isDisabled());
  assert.ok(colors.opacity < 1 && contrast(colors.ink, colors.panel, colors.opacity) >= 3);
  await page.evaluate(() => showConfirm({ title: 'Confirm', text: 'Type OK', requireTypedWord: 'OK', onConfirm() {} }));
  const yes = page.locator('#confirmYesBtn');
  const paint = () => yes.evaluate(el => {
    const s = getComputedStyle(el);
    return [s.color, s.backgroundColor, Number(s.opacity)];
  });
  const disabled = await paint();
  assert.ok(await yes.isDisabled());
  assert.ok(contrast(...disabled) >= 4.5);
  await page.locator('#confirmTypedInput').fill('OK');
  assert.ok(await yes.isEnabled());
  assert.notDeepEqual(await paint(), disabled);
});

test('Light card arrows and their frames contrast with the control surface', async t => {
  const page = await openApp(t, { standalone: true, seed: cardSeed('light') });
  const check = async selector => {
    const samples = await page.locator(selector + ' .entry-summary-caret:visible').evaluateAll(nodes =>
      nodes.map(node => {
        const frame = getComputedStyle(node);
        return [getComputedStyle(node.querySelector('i')).borderRightColor, frame.borderColor, frame.backgroundColor];
      }));
    assert.ok(samples.length >= tiers.length, selector);
    for (const [arrow, edge, surface] of samples) {
      assert.ok(contrast(arrow, surface) >= 4.5, selector + ' arrow ' + arrow);
      assert.ok(contrast(edge, surface) >= 3, selector + ' frame ' + edge);
    }
  };
  await check('#daysListContainer');
  await page.locator('.wt-day-group-head').evaluateAll(nodes => nodes.forEach(node => node.click()));
  await check('#daysListContainer');
  await page.locator('#tabBtnPeriods').click();
  await check('#viewWeekly');
  await page.locator('#viewWeekly .wt-period-summary').evaluateAll(nodes => nodes.forEach(node => node.click()));
  await check('#viewWeekly');
});

test('Visible field labels and placeholders stay readable across themes and tiers', async t => {
  const page = await openApp(t, { standalone: true, seed: cardSeed('light') });
  const failures = new Set();
  const check = async selector => {
    const samples = await page.locator(selector).evaluate(root => {
      const results = [];
      for (const el of root.querySelectorAll('.field-label, input[placeholder]')) {
        if (!el.getClientRects().length) continue;
        const placeholder = el.hasAttribute('placeholder');
        const text = getComputedStyle(el, placeholder ? '::placeholder' : null);
        let background;
        for (let node = el; node; node = node.parentElement) {
          background = getComputedStyle(node).backgroundColor;
          if (background !== 'rgba(0, 0, 0, 0)') break;
        }
        results.push({ name: el.id || el.className, ink: text.color, opacity: text.opacity, background, placeholder });
      }
      return results;
    });
    assert.ok(samples.some(s => s.placeholder) && samples.some(s => !s.placeholder), selector);
    for (const sample of samples) {
      const { name, ink, background, opacity } = sample;
      if (contrast(ink, background, Number(opacity)) < 4.5) {
        failures.add([selector, name, ink, background, opacity].join(' '));
      }
    }
  };
  await page.locator('#daysListContainer > .swipe-row:not(.wt-day-group) .entry-summary')
    .evaluateAll(nodes => nodes.forEach(node => node.click()));
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => setTheme(theme), theme);
    await page.locator('#tabBtnMain').click();
    await check('.new-entry-card');
    await check('#daysListContainer');
    await page.locator('#tabBtnPeriods').click();
    await page.locator('#viewWeekly .wt-period-summary[aria-expanded="false"]')
      .evaluateAll(nodes => nodes.forEach(node => node.click()));
    await check('#viewWeekly');
    await page.locator('#tabBtnSettings').click();
    await check('#viewSettings');
  }
  assert.deepEqual([...failures], []);
});

test('Editor labels focus their own fields even with similar imported IDs', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { orderShiftsEnabled: true },
    entries: ['a/b', 'a-b'].map((id, i) => ({
      id, date: '2026-03-' + (15 - i), start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 2, orderShiftCount: 2
    }))
  } });
  const check = async root => {
    const labels = page.locator(root + ' .entry-edit-step-row:visible > label');
    assert.equal(await labels.count(), 8, root);
    const focused = await labels.evaluateAll(nodes => nodes.map(label => {
      const field = label.parentElement.querySelector('input');
      label.click();
      return label.control === field && document.activeElement === field;
    }));
    assert.ok(focused.every(Boolean), root);
  };
  await page.locator('#daysListContainer .entry-summary').evaluateAll(nodes => nodes.forEach(node => node.click()));
  await check('#daysListContainer');
  await page.locator('#tabBtnPeriods').click();
  await page.locator('#viewWeekly .wt-period-summary').first().click();
  await check('#viewWeekly');
});

test('Focus follows the visible date, time, quantity and settings controls', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const check = async selector => {
    const failures = await page.locator(selector).evaluate(root => {
      const failures = [];
      const fields = root.querySelectorAll('input:is([type=date], [type=time], [type=number], [type=text]), select');
      for (const input of fields) {
        if (!input.getClientRects().length || input.disabled) continue;
        const frame = input.closest('.wt-persistent, .date-stepper-center') || input;
        const before = frame.getBoundingClientRect();
        input.focus({ preventScroll: true });
        const after = frame.getBoundingClientRect();
        const style = getComputedStyle(frame);
        if (document.activeElement !== input || style.outlineStyle !== 'solid' ||
            parseFloat(style.outlineWidth) < 2 || before.width !== after.width || before.height !== after.height) {
          failures.push(input.id || input.getAttribute('aria-label'));
        }
        input.blur();
      }
      return failures;
    });
    assert.deepEqual(failures, [], selector);
  };
  await page.locator('#newHasOrder').evaluate(el => { if (!el.checked) el.click(); });
  await check('.new-entry-card');
  await page.locator('#daysListContainer .entry-summary').first().click();
  await check('#daysListContainer');
  await page.locator('#tabBtnPeriods').click();
  await page.locator('#viewWeekly .wt-period-summary').first().click();
  await check('#viewWeekly');
  await page.locator('#tabBtnSettings').click();
  await check('#viewSettings');
});

test('Journal weekday text stays legible on every date background', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 320, height: 844 });
  const samples = await page.evaluate(() => {
    const label = $('newDateWeekday');
    const center = label.closest('.date-stepper-center');
    const stepper = label.closest('.date-stepper');
    const result = [];
    for (const theme of ['light', 'dark']) {
      setTheme(theme);
      for (const today of [false, true]) {
        for (const node of [stepper, center, label]) node.classList.toggle('is-today', today);
        for (const tier of ['empty', 'off', 'gray', 'green', 'blue', 'purple', 'orange', 'mythic']) {
          stepper.dataset.dayTier = tier;
          result.push({
            theme, today, tier,
            ink: getComputedStyle(label).color,
            background: getComputedStyle(center).backgroundColor
          });
        }
      }
    }
    return result;
  });

  const failures = [];
  for (const { theme, today, tier, ink, background } of samples) {
    const ratio = contrast(ink, background);
    if (ratio < 4.5) failures.push({ theme, today, tier, ratio: ratio.toFixed(2) });
  }
  assert.deepEqual(failures, []);
});

test('Long add errors fit without moving the journal at larger text sizes', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  for (const width of [320, 355, 356, 365, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    for (const scale of [100, 130, 150]) {
      const fits = await page.evaluate(percent => {
        document.documentElement.style.fontSize = percent + '%';
        const button = $('addEntryBtn');
        const height = button.offsetHeight;
        for (const message of ['Начало и конец не должны совпадать', 'На этот день уже добавлена работа']) {
          wtShowAddError(message);
          const label = button.querySelector('.wt-press-label');
          if (label.scrollWidth > button.clientWidth || label.scrollHeight > button.clientHeight ||
              button.offsetHeight !== height) return false;
        }
        wtClearAddConfirmation();
        return true;
      }, scale);
      assert.ok(fits, width + 'px at ' + scale + '%');
    }
  }
});

test('Section and trash titles scale while icon targets and the version stay in bounds', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.locator('#tabBtnSettings').click();
  const measure = scale => page.evaluate(percent => {
    document.documentElement.style.fontSize = percent + '%';
    const size = selector => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize);
    const section = size('.wt-settings .box-title');
    const version = document.querySelector('.version-mark').getBoundingClientRect();
    const status = $('saveIndicator').getBoundingClientRect();
    showTrashSheet();
    const title = document.querySelector('.trash-heading');
    const result = {
      section, title: size('.trash-heading'), close: $('trashCloseBtn').offsetWidth,
      fits: title.scrollWidth <= title.clientWidth && version.right <= status.left
    };
    closeSheet();
    return result;
  }, scale);
  const initial = await measure(100);
  assert.deepEqual(initial, { section: 15, title: 19, close: 44, fits: true });
  const large = await measure(150);
  assert.ok(large.section > initial.section && large.title > initial.title);
  assert.equal(large.close, initial.close);
  assert.ok(large.fits);
});

test('Shared dimensions propagate without coupling message and form spacing', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const result = await page.evaluate(() => {
    const root = document.documentElement.style;
    root.setProperty('--wt-message-gap', '13px');
    root.setProperty('--wt-nav-width', '55px');
    root.setProperty('--wt-caret-size', '35px');
    root.setProperty('--wt-touch-size', '47px');
    showNotice('Saved');
    showUndoDelete('night');
    const undo = $('undoBar').getBoundingClientRect();
    return [
      $('salaryPrevBtn').offsetWidth, $('datePrevBtn').offsetWidth, $('qtyPlusBtn').offsetWidth,
      document.querySelector('.entry-summary-caret').offsetWidth,
      undo.top - $('wtNotice').getBoundingClientRect().bottom,
      document.querySelector('.bottom-dock').getBoundingClientRect().top - undo.bottom,
      $('undoDeleteBtn').offsetHeight, getComputedStyle(document.querySelector('.time-stepper')).columnGap
    ];
  });
  assert.deepEqual(result, [55, 55, 55, 35, 13, 13, 47, '10px']);
});

test('Replacing a sheet keeps the background locked for the configured exit duration', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  const duration = await page.evaluate(() => {
    document.documentElement.style.setProperty('--wt-sheet-exit-duration', '900ms');
    showActionsSheet();
    showTrashSheet();
    closeSheet();
    const exit = document.querySelector('.modal-content').getAnimations()
      .find(animation => animation.animationName === 'wt-ui-sheet-out');
    exit.pause();
    return exit.effect.getTiming().duration;
  });
  assert.equal(duration, 900);
  await page.clock.fastForward(300);
  assert.ok(await page.locator('.bottom-dock').evaluate(el => el.inert));
  await page.locator('.modal-content').evaluate(el => el.getAnimations().forEach(animation => animation.finish()));
  await page.locator('.modal-overlay').waitFor({ state: 'detached' });
  assert.ok(await page.locator('.bottom-dock').evaluate(el => !el.inert));
});

test('Action typography can be shared or scoped without resizing note fields', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const sizes = () => page.evaluate(() =>
    ['#addEntryBtn', '#dockActions', '#newNotes'].map(selector =>
      getComputedStyle(document.querySelector(selector)).fontSize
    )
  );
  for (const width of [320, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--wt-text-action', '14px');
    });
    assert.deepEqual(await sizes(), ['14px', '14px', '16px']);
    const form = page.locator('.new-entry-card');
    await form.evaluate(el => el.style.setProperty('--wt-text-action', '13px'));
    assert.deepEqual(await sizes(), ['13px', '14px', '16px']);
    await form.evaluate(el => el.style.removeProperty('--wt-text-action'));
  }
});

test('Editing notes keeps the focus ring and field size in journal and period cards', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 355, height: 844 });
  await page.locator('#daysListContainer .entry-summary').click();
  await page.locator('#daysListContainer .wt-card-pressed').waitFor({ state: 'detached' });
  for (const root of ['#daysListContainer', '#viewWeekly']) {
    if (root === '#viewWeekly') {
      await page.locator('#tabBtnPeriods').click();
      await page.locator('#viewWeekly .wt-period-summary').first().click();
    }
    const note = page.locator(root + ' .entry-details .entry-edit-description').first();
    await note.waitFor();
    const before = await note.boundingBox();
    const text = root === '#daysListContainer' ? 'Вечерняя смена' : 'Ночная смена';
    await note.fill(text);
    const focus = await note.evaluate(el => {
      const style = getComputedStyle(el);
      return [style.height, style.fontSize, style.outlineWidth, style.boxShadow === 'none'];
    });
    assert.deepEqual(focus, ['46px', '16px', '2px', root === '#daysListContainer']);
    assert.equal((await note.boundingBox()).width, before.width);
    await note.blur();
    await page.waitForFunction(text => activeEntries()[0].notes === text, text);
  }
});

test('Landmarks follow reading order and settings expose the selected threshold panel', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const tree = await page.locator('body').ariaSnapshot();
  assert.match(tree, /- banner:[\s\S]*heading "Work Tracker[\s\S]*tablist "Разделы приложения"[\s\S]*- main "Содержимое разделов"[\s\S]*heading "История"[\s\S]*contentinfo "Сохранение и действия"/);
  await page.locator('#tabBtnSettings').click();
  assert.equal(await page.getByRole('heading', { level: 2 }).count(), 4);
  const tabs = page.locator('#wtRarityPeriodTabs');
  await tabs.getByRole('tab', { selected: true }).focus();
  for (const name of ['День', 'Неделя', 'Месяц', 'Год']) {
    const selected = tabs.getByRole('tab', { selected: true, name });
    const panel = page.getByRole('tabpanel', { name, exact: true });
    assert.equal(await panel.getAttribute('id'), await selected.getAttribute('aria-controls'));
    await page.keyboard.press('ArrowRight');
  }
});

test('Journal and period disclosures keep the visible date and time in their names', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  for (const [tab, region, name] of [
    ['Main', '#daysListContainer', /28[.]02[.]2026.*22:30.*02:30/],
    ['Periods', '#viewWeekly', /23[.]02[.]2026.*01[.]03[.]2026/]
  ]) {
    await page.locator('#tabBtn' + tab).click();
    const card = page.locator(region).getByRole('button', { name }).first();
    for (const expanded of ['true', 'false']) {
      await card.press('Enter');
      assert.equal(await card.getAttribute('aria-expanded'), expanded);
    }
  }
});

test('Card and help focus rings stay inside their rounded frames', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.keyboard.press('Tab');
  const checkFrame = async selector => {
    const button = page.locator(selector).first();
    await button.focus();
    const ring = await button.evaluate(el => {
      const style = getComputedStyle(el);
      const parent = getComputedStyle(el.parentElement);
      const radius = parseFloat(parent.borderTopLeftRadius) - parseFloat(parent.borderTopWidth);
      return [el.matches(':focus-visible'), style.outlineStyle, parseFloat(style.outlineWidth),
        parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth) <= 0,
        parseFloat(style.borderTopLeftRadius) === radius];
    });
    assert.deepEqual(ring, [true, 'solid', 2, true, true], selector);
  };
  await checkFrame('#daysListContainer .entry-summary');
  await page.evaluate(() => switchView('periods'));
  await checkFrame('#viewWeekly .wt-period-summary');
  await page.keyboard.press('Enter');
  await checkFrame('#viewWeekly .wt-period-entry-head');
  await page.evaluate(() => switchView('settings'));
  await checkFrame('#viewSettings details summary');
  await page.evaluate(() => showTrashSheet());
  const trash = page.locator('.trash-sheet');
  assert.equal(await trash.evaluate(el => getComputedStyle(el, '::after').pointerEvents), 'none');
  await page.keyboard.press('Tab');
  const handle = await trash.locator('.wt-sheet-grabber').evaluate(el => {
    const ring = getComputedStyle(el, '::before');
    return [el.matches(':focus-visible'), ring.outlineStyle, ring.outlineWidth];
  });
  assert.deepEqual(handle, [true, 'solid', '2px']);
});

test('Rate controls leave the gap clear and report shadows paint outside the row', async t => {
  const page = await openApp(t, { standalone: true, seed: { ...example,
    settings: { ...example.settings, theme: 'light', hourlyRateEnabled: true } } });
  await page.evaluate(() => switchView('settings'));
  const fields = page.locator('.rate-entry-fields');
  assert.deepEqual(await fields.evaluateAll(rows => rows.map(row => getComputedStyle(row).backgroundColor)),
    ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
  await page.evaluate(() => switchView('periods'));
  const row = page.locator('#viewWeekly .wt-agg-swipe').first();
  const box = await row.boundingBox();
  const clip = { x: Math.floor(box.x + box.width / 2) - 10, y: Math.ceil(box.y + box.height) + 1,
    width: 20, height: 5 };
  const shadow = await page.screenshot({ clip });
  await row.evaluate(el => { el.style.boxShadow = 'none'; });
  assert.ok(!shadow.equals(await page.screenshot({ clip })));
});

test('Sheet focus stays inside the dialog and follows the original trigger or destination', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const focused = selector => page.locator(selector).evaluate(el => el === document.activeElement);
  await page.locator('#dockActions').tap();
  assert.ok(await focused('.modal-content'));
  const tree = await page.locator('body').ariaSnapshot();
  assert.match(tree, /^- dialog "Действия"/);
  assert.doesNotMatch(tree, /- (banner|main|contentinfo|tablist)\b/);
  await page.keyboard.press('Shift+Tab');
  assert.ok(await focused('#actCancel'));
  await page.keyboard.press('Tab');
  assert.ok(await focused('.wt-sheet-grabber'));
  await page.keyboard.press('Escape');
  assert.ok(await focused('#dockActions'));
  assert.equal(await page.getByRole('main').count(), 1);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('#dockActions').click();
  await page.locator('#actSettings').click();
  await page.locator('.modal-overlay').waitFor({ state: 'detached' });
  assert.ok(await focused('#tabBtnSettings'));
  await page.locator('#openTrashBtn').click();
  await page.getByRole('button', { name: /Удалить запись №1 за 27[.]02[.]2026 навсегда/ }).click();
  await page.keyboard.press('Escape');
  await page.locator('.modal-overlay').waitFor({ state: 'detached' });
  assert.ok(await focused('#openTrashBtn'));
});

test('Hidden triggers fall back to the selected tab and confirmations have a named input', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.locator('#tabBtnSettings').click();
  await page.locator('#clearAllBtn').click();
  const field = page.getByRole('textbox', { name: 'Введите слово: УДАЛИТЬ' });
  assert.equal(await field.getAttribute('id'), 'confirmTypedInput');
  assert.ok(await page.locator('#confirmYesBtn').isDisabled());
  await page.evaluate(() => switchView('main'));
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tabBtnMain');
});

test('Tab indicators stay inside each bar and keyboard focus follows selection', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  async function checkBar(selector, height) {
    const bar = page.locator(selector);
    await bar.locator('[aria-selected="true"]').focus();
    for (const key of ['End', 'Home']) {
      await page.keyboard.press(key);
      const result = await bar.evaluate((el, key) => {
        const tabs = [...el.querySelectorAll('[role="tab"]')];
        const target = key === 'Home' ? tabs[0] : tabs.at(-1);
        const style = getComputedStyle(target);
        const marker = getComputedStyle(el, '::before');
        const offset = new DOMMatrixReadOnly(marker.transform).e;
        const inset = parseFloat(marker.left);
        const x = inset + offset;
        const width = parseFloat(marker.width);
        return {
          focused: document.activeElement === target,
          selected: tabs.filter(tab => tab.ariaSelected === 'true' && tab.tabIndex === 0).length,
          active: target.matches('.active[aria-selected="true"]'),
          ring: style.outlineOffset,
          height: target.offsetHeight,
          aligned: Math.abs((key === 'Home' ? x : el.clientWidth - x - width) - inset) < .1,
          fits: tabs.every(tab => tab.scrollWidth <= tab.clientWidth),
          motion: marker.transitionDuration, textMotion: style.transitionDuration
        };
      }, key);
      assert.deepEqual(result, {
        focused: true, selected: 1, active: true, ring: '-2px', height,
        aligned: true, fits: true, motion: '0s', textMotion: '0s'
      }, selector + ' ' + key);
    }
  }

  for (const width of [320, 355, 365, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const height = width <= 355 ? 38 : 40;
    await checkBar('.wt-primary-tabs', height);
    await page.locator('#tabBtnPeriods').click();
    await checkBar('.wt-period-tabs', height);
    await page.locator('#tabBtnSettings').click();
    await checkBar('.wt-rarity-tabs', 50);
  }
});

test('Rapid report changes keep one fade and a completed swipe needs no second fade', async t => {
  const page = await openApp(t, { standalone: true, seed: cardSeed('light') });
  for (const reducedMotion of ['no-preference', 'reduce']) {
    await page.emulateMedia({ reducedMotion });
    const result = await page.evaluate(() => {
      const panes = [...Object.values(VIEWS), ...Object.values(REPORTS)].map(item => $(item.pane));
      const fades = () => panes.flatMap(pane => pane.getAnimations().map(() => pane.id));
      switchView('periods');
      for (const period of ['monthly', 'yearly', 'weekly', 'monthly']) switchPeriod(period);
      const during = fades();
      switchView('main', { prepared: true });
      return { during, after: fades() };
    });
    assert.deepEqual(result, { during: reducedMotion === 'reduce' ? [] : ['viewMonthly'], after: [] });
  }
});

test('Section swipes track the drag and clean up both panes on cancel or commit', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const tabs = page.locator('.wt-primary-tabs');
  const header = await page.locator('.top-header').boundingBox();
  const y = header.y + 10;
  for (const cancel of [true, false]) {
    await page.mouse.move(320, y);
    await page.mouse.down();
    await page.mouse.move(100, y, { steps: 5 });
    const drag = await tabs.evaluate(el => {
      const marker = getComputedStyle(el, '::before');
      const step = parseFloat(marker.width) + parseFloat(getComputedStyle(el).columnGap);
      return {
        progress: new DOMMatrixReadOnly(marker.transform).e / step,
        duration: marker.transitionDuration,
        panes: document.querySelectorAll('.wt-section-dragging > .wt-track-visible').length
      };
    });
    assert.ok(Math.abs(drag.progress - 220 / 390) < .001);
    assert.equal(drag.duration, '0s');
    assert.equal(drag.panes, 2);
    if (cancel) await tabs.dispatchEvent('pointercancel', { isPrimary: true, pointerType: 'mouse' });
    await page.mouse.up();
    await page.waitForFunction(() => !document.documentElement.classList.contains('wt-screen-swiping'));
    assert.equal(await tabs.locator('[aria-selected="true"]').getAttribute('id'), cancel ? 'tabBtnMain' : 'tabBtnPeriods');
    assert.equal(await page.locator('.wt-section-pane:visible').count(), 1);
    assert.equal(await page.locator('.wt-track-visible, .wt-screen-tab-settling').count(), 0);
  }
});

test('Closing mid-entry preserves sheet position, opacity and dimming', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const [before, after] = await page.evaluate(() => {
    showActionsSheet();
    const overlay = document.querySelector('.modal-overlay');
    const sheet = overlay.querySelector('.modal-content');
    function sample(time) {
      for (const animation of overlay.getAnimations({ subtree: true })) {
        animation.pause();
        animation.currentTime = time;
      }
      return [sheet.getBoundingClientRect().top, getComputedStyle(sheet).opacity,
        getComputedStyle(overlay).backgroundColor];
    }
    const start = sample(45);
    closeSheet();
    return [start, sample(0)];
  });
  assert.ok(+before[1] > 0 && +before[1] < 1);
  assert.deepEqual(after, before);
});

test('A replacement notice reverses a pending exit and stays visible', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => showNotice('First'));
  const notice = page.locator('#wtNotice');
  const values = await notice.evaluate(async el => {
    await Promise.all(el.getAnimations().map(a => a.finished));
    wtHideMessage(el);
    const exit = el.getAnimations().find(a => a.transitionProperty === 'opacity');
    exit.pause();
    exit.currentTime = 80;
    const before = getComputedStyle(el).opacity;
    showNotice('Next');
    const after = getComputedStyle(el).opacity;
    await Promise.all(el.getAnimations().map(a => a.finished));
    return [before, after, el.hidden, el.textContent, getComputedStyle(el).opacity];
  });
  assert.ok(+values[0] > 0 && +values[0] < 1);
  assert.deepEqual(values.slice(1), [values[0], false, 'Next', '1']);
});

test('Late saves leave a newer dialog open', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  for (const action of ['addSampleData', 'fillCurrentMonth']) {
    await page.evaluate(async name => {
      const saving = window[name]();
      showToast('New dialog');
      await saving;
    }, action);
    assert.equal(await page.locator('#toastText').textContent(), 'New dialog');
    await page.evaluate(() => closeSheet());
  }
});

test('A second drag takes over the sheet at its current return position', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => showActionsSheet());
  const sheet = page.locator('.modal-content');
  await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  const handle = page.locator('.wt-sheet-grabber');
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 30);
  await page.mouse.up();
  await sheet.evaluate(el => {
    const animation = el.getAnimations().find(a => a.id === 'wt-sheet-return');
    animation.pause();
    animation.currentTime = 0;
  });
  await page.mouse.down();
  await page.mouse.move(x, y + 50);
  await page.waitForFunction(() => {
    const sheet = document.querySelector('.modal-content');
    return Math.abs(new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42 - 50) < 1;
  });
  await page.mouse.up();
  await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  assert.equal(await sheet.evaluate(el => getComputedStyle(el).transform), 'none');
});

test('Restoring an entry cannot reopen a dismissed trash sheet', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.evaluate(() => {
    const entry = tracker.entries[0];
    entry.deletedAt = Date.now();
    showTrashSheet();
    restoreFromTrash(entry.id);
    closeSheet();
  });
  assert.equal(await page.locator('.modal-overlay').count(), 0);
});

test('Deep report edits preserve focus and drafts and match a full recalculation', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [] } });
  await populateHistory(page, false);
  const result = await page.evaluate(async () => {
    switchView('periods');
    switchPeriod('alltime');
    const list = $('allTimeListContainer');
    list.querySelector('.wt-period-summary').click();
    const inner = list.querySelector('.wt-period-days-inner');
    while (inner.childElementCount < 300) inner.lastElementChild.querySelector('button').focus({ preventScroll: true });
    const row = inner.children[220];
    inner.children[210].querySelector('button').click();
    const draft = inner.children[210].querySelector('[data-field="notes"]');
    draft.value = 'unfinished';
    row.querySelector('button').click();
    const checks = [];
    async function edit(field, change) {
      const input = row.querySelector('[data-field="' + field + '"]');
      input.scrollIntoView({ block: 'center' });
      input.focus({ preventScroll: true });
      const top = input.getBoundingClientRect().top;
      await change();
      await new Promise(requestAnimationFrame);
      checks.push([input.value, document.activeElement === input,
        Math.abs(input.getBoundingClientRect().top - top) <= 1]);
    }
    await edit('start', () => handleFieldChange('220', 'start', '08:30'));
    await edit('end', () => adjustEntryTime('220', 'end', 1));
    await edit('orderCount', () => adjustEntryQty('220', 9));
    await edit('orderCount', () => handleFieldChange('220', 'orderCount', '14'));
    const snapshot = () => {
      const card = list.querySelector('.wt-agg-swipe-card');
      const current = list.querySelector('[data-wt-period-entry="220"]');
      return [card.dataset.dominantTier, card.querySelector('button').innerHTML,
        current.className, current.querySelector('button').innerHTML];
    };
    const updated = snapshot();
    const retained = draft.isConnected && draft.value === 'unfinished';
    renderReport(REPORTS.alltime);
    return { checks, retained, matches: JSON.stringify(updated) === JSON.stringify(snapshot()) };
  });
  assert.deepEqual(result, { checks: ['08:30', '18:30', '10', '14'].map(value => [value, true, true]),
    retained: true, matches: true });
});

test('Changing the start of a split shift reorders the report by time', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [
    { id: 'early', date: '2026-03-15', start: '08:00', end: '10:00' },
    { id: 'late', date: '2026-03-15', start: '12:00', end: '14:00' }
  ] } });
  const result = await page.evaluate(async () => {
    switchView('periods');
    switchPeriod('alltime');
    const list = $('allTimeListContainer');
    list.querySelector('.wt-period-summary').click();
    const order = () => [...list.querySelectorAll('.wt-period-entry')].map(row => row.dataset.wtPeriodEntry);
    const before = order();
    list.querySelector('.wt-period-entry-head').click();
    await handleFieldChange('early', 'start', '16:00');
    return [before, order()];
  });
  assert.deepEqual(result, [['early', 'late'], ['late', 'early']]);
});

test('Order shift steppers update the visible period and value mirror on every tab', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { orderShiftsEnabled: true },
    entries: [{ id: 'one', date: '2026-03-15', hasOrder: true, orderCount: 2, orderShiftCount: 1 }]
  } });
  const result = await page.evaluate(async () => {
    switchView('periods');
    const checks = [];
    for (const [tab, report] of Object.entries(REPORTS)) {
      switchPeriod(tab);
      const pane = $(report.pane);
      const summary = pane.querySelector('.wt-period-summary');
      summary.click();
      const head = pane.querySelector('.wt-period-entry-head');
      if (head.getAttribute('aria-expanded') === 'false') head.click();
      const input = pane.querySelector('[data-field="orderShiftCount"]');
      await adjustEntryOrderShifts('one', 1);
      const markup = summary.innerHTML;
      const mirror = input.parentElement.querySelector('.wt-value-ghost').textContent;
      const kept = input.isConnected;
      renderReport(report);
      checks.push([kept, input.value, mirror, markup === pane.querySelector('.wt-period-summary').innerHTML]);
    }
    return checks;
  });
  assert.deepEqual(result, ['2', '3', '4', '5'].map(value => [true, value, value, true]));
});
