import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dragSummary, openApp, reload } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';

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
    await deleteJournalEntry('a');
    const afterDelete = dates();
    $('undoSurface').click();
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

async function swipeLeft(page, row) {
  await dragSummary(page, row, 160);
  await page.mouse.up();
}

test('An imported day-like ID deletes only its own entry and survives undo', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [
    { id: 'day:2026-03-02', date: '2026-03-15', start: '08:00', end: '10:00' },
    { id: 'other', date: '2026-03-02', start: '08:00', end: '10:00' }
  ] } });
  const entry = page.locator('[data-entry-id="day:2026-03-02"]');
  await swipeLeft(page, entry);
  const bar = page.locator('.wt-undo-slot .undo-bar');
  await bar.waitFor();
  assert.deepEqual(await page.evaluate(() => trashEntries().map(e => e.id)), ['day:2026-03-02']);
  assert.deepEqual(await page.evaluate(() => activeEntries().map(e => e.id)), ['other']);
  await swipeLeft(page, bar);
  await entry.waitFor();
  assert.deepEqual(await page.evaluate(() => wtMakeSnapshot().trash), []);
  await reload(page);
  await entry.waitFor();
  assert.deepEqual(await page.evaluate(() => activeEntries().map(e => e.id).sort()), ['day:2026-03-02', 'other']);
});

test('A shift ID matching its own day cannot turn a nested swipe into a group deletion', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [
    { id: 'day:2026-03-15', date: '2026-03-15', start: '08:00', end: '10:00' },
    { id: 'late', date: '2026-03-15', start: '11:00', end: '13:00' },
    { id: 'older', date: '2026-03-15', deletedAt: 123 }
  ] } });
  const group = page.locator('.wt-day-group');
  const shift = group.locator('.wt-day-subentry[data-entry-id="day:2026-03-15"]');
  const bar = page.locator('.wt-undo-slot .undo-bar');
  await page.locator('.wt-day-group-head').click();
  await swipeLeft(page, shift);
  await bar.waitFor();
  assert.deepEqual(await page.evaluate(() => activeEntries().map(e => e.id)), ['late']);
  await swipeLeft(page, bar);
  await shift.waitFor();
  assert.equal(await page.locator('[data-entry-id="day:2026-03-15"]').count(), 1);
  await swipeLeft(page, group);
  await bar.waitFor();
  assert.equal(await page.evaluate(() => activeEntries().length), 0);
  await swipeLeft(page, bar);
  await group.waitFor();
  assert.deepEqual(await page.evaluate(() => trashEntries().map(e => e.id)), ['older']);
});

const weeks = [
  { id: 'later', date: '2026-03-15', start: '08:00', end: '10:00' },
  { id: 'earlier', date: '2026-03-02', start: '08:00', end: '10:00' }
];

test('Overlapping weekly swipes retain independent inline undo cards after a redraw', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: weeks } });
  await page.locator('#tabBtnPeriods').click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const rows = page.locator('#viewWeekly .wt-agg-swipe');
  const bars = page.locator('#viewWeekly .wt-undo-slot .undo-bar');
  // Control the order of the two animation completions independently of machine speed.
  const flights = [];
  for (const row of [rows.first(), rows.last()]) {
    await swipeLeft(page, row);
    flights.push(await row.evaluateHandle(el => {
      const flight = el.querySelector('.day-card').getAnimations().find(a => a.effect.getTiming().fill === 'forwards');
      flight.pause();
      return flight;
    }));
  }
  await flights[0].evaluate(a => a.finish());
  await bars.first().waitFor();
  await flights[1].evaluate(a => a.finish());
  await page.waitForFunction(() => trashEntries().length === 2, null, { timeout: 1500 });
  await bars.nth(1).waitFor();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await swipeLeft(page, bars.last());
  await rows.first().waitFor();
  assert.deepEqual(await page.evaluate(() => trashEntries().map(e => e.id)), ['later']);
  await swipeLeft(page, bars.first());
  await rows.nth(1).waitFor();
  assert.equal(await page.evaluate(() => trashEntries().length), 0);
});

test('Failed undo keeps the deleted entry and allows a second swipe with IndexedDB', async t => {
  const page = await openApp(t);
  await page.clock.install();
  await page.evaluate(async entries => {
    await storeBackup(readBackup({ entries }), true);
    renderAll();
  }, weeks);
  const entry = page.locator('#daysListContainer [data-entry-id="later"]');
  const bar = page.locator('.wt-undo-slot .undo-bar');
  await swipeLeft(page, entry);
  await bar.waitFor();
  await page.evaluate(() => {
    const original = writeChanges;
    writeChanges = async () => {
      writeChanges = original;
      await new Promise(resolve => { window.rejectUndo = resolve; });
      throw new Error('Injected undo failure');
    };
  });
  await swipeLeft(page, bar);
  await page.waitForFunction(() => window.rejectUndo);
  await page.clock.fastForward(11000);
  assert.equal(await bar.evaluate(el => el.inert), true);
  await page.evaluate(() => window.rejectUndo());
  await page.waitForFunction(() => !tracker.storageHealthy);
  assert.deepEqual(await page.evaluate(() => trashEntries().map(e => e.id)), ['later']);
  assert.equal(await bar.locator('.undo-countdown').textContent(), '5 с');
  assert.equal(await bar.isVisible(), true);
  assert.equal(await bar.evaluate(el => el.inert), false);
  assert.match(await page.locator('#wtNotice').textContent(), /отменить удаление/i);
  await swipeLeft(page, bar);
  await entry.waitFor();
  await page.evaluate(() => flushWrites());
  await reload(page);
  await entry.waitFor();
  assert.equal(await page.evaluate(() => trashEntries().length), 0);
});

test('A swipe cannot delete replacement entries with the same week and IDs', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: weeks } });
  await page.locator('#tabBtnPeriods').click();
  const rows = page.locator('#viewWeekly .wt-agg-swipe');
  await dragSummary(page, rows.first(), 160);
  await page.evaluate(() => {
    tracker.entries = structuredClone(tracker.entries);
    renderAll();
  });
  await page.mouse.up();
  await page.evaluate(() => flushWrites());
  assert.equal(await page.evaluate(() => trashEntries().length), 0);
  assert.equal(await rows.count(), 2);
});
