import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { openApp, snapshot } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';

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

test('Button labels and highlights move together without resizing the hit area', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  for (const reduced of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const check = async selector => {
      const result = await page.locator(selector).first().evaluate(button => {
        const label = button.querySelector('.wt-press-label, .wt-save-label, .wt-theme-choice > span');
        const pointer = { bubbles: true, pointerId: 7, isPrimary: true, pointerType: 'mouse' };
        const frame = () => {
          const text = getComputedStyle(label);
          const light = getComputedStyle(button, '::after');
          for (const animation of button.getAnimations({ subtree: true })) animation.finish();
          const scale = text.transform === 'none' ? 1 : new DOMMatrixReadOnly(text.transform).a;
          return [text.transitionDuration, light.transitionDuration, light.opacity, scale];
        };
        const width = button.offsetWidth;
        button.dispatchEvent(new PointerEvent('pointerdown', pointer));
        const down = frame();
        const stable = width > 0 && button.offsetWidth === width;
        button.dispatchEvent(new PointerEvent('pointercancel', pointer));
        return [down, frame(), stable];
      });
      const down = reduced ? '0s' : '0.07s';
      const up = reduced ? '0s' : '0.23s';
      assert.deepEqual(result, [[down, down, '1', reduced ? 1 : .96], [up, up, '0', 1], true], selector);
    };
    await page.evaluate(() => switchView('main'));
    for (const target of ['#tabBtnPeriods', '#dateNextBtn', '#addEntryBtn', '#wtSaveShortcutBtn', '#dockActions']) {
      await check(target);
    }
    await page.evaluate(() => switchView('settings'));
    await check('.wt-theme-choice');
    await check('#openTrashBtn');
  }
});

test('Keyboard release clears the original button when a dialog takes focus', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const button = page.locator('#dockActions');
  await button.focus();
  await page.keyboard.down('Enter');
  await page.locator('#actCancel').waitFor();
  await page.keyboard.up('Enter');
  await page.locator('#dockActions.wt-pressed').waitFor({ state: 'detached' });
  assert.equal(await button.evaluate(el => getComputedStyle(el, '::after').opacity), '0');
});

test('Add feedback stays inside the button and preserves its size', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 320, height: 844 });
  const button = page.locator('#addEntryBtn');
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const overlay = await button.evaluate(el => {
    const style = getComputedStyle(el, '::after');
    return [parseFloat(style.width), parseFloat(style.height), style.borderRadius];
  });
  assert.deepEqual(overlay, [box.width, box.height, '14px']);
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

test('Touch steps one shift and saves exactly one entry with the selected values', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { defaultStart: '08:00', defaultEnd: '17:00', defaultHasOrder: true, orderShiftsEnabled: true },
    entries: []
  } });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.locator('#newDate').fill('2026-03-01');
  await page.locator('#datePrevBtn').tap();
  assert.equal(await page.inputValue('#newDate'), '2026-02-28');
  await page.locator('#dateNextBtn').tap();
  assert.equal(await page.inputValue('#newDate'), '2026-03-01');
  await page.locator('[data-new-time="newStart"][data-time-direction="1"]').tap();
  await page.locator('[data-new-time="newEnd"][data-time-direction="-1"]').tap();
  await page.locator('#qtyPlusBtn').tap();
  await page.locator('#shiftPlusBtn').tap();
  await page.locator('#addEntryBtn').tap();
  await page.locator('#daysListContainer [data-entry-id]').first().waitFor();
  const { entries } = await snapshot(page);
  assert.equal(entries.length, 1);
  const { date, start, end, orderCount, orderShiftCount } = entries[0];
  assert.deepEqual({ date, start, end, orderCount, orderShiftCount }, {
    date: '2026-03-01', start: '08:30', end: '16:30', orderCount: 2, orderShiftCount: 2
  });
});

test('Holding a stepper waits for release and dragging away cancels the press', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { defaultHasOrder: true }, entries: []
  } });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const button = page.locator('#qtyPlusBtn');
  await button.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const box = await button.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#qtyPlusBtn'), '::after').opacity === '1');
  assert.equal(await page.inputValue('#newOrderCount'), '1');
  await page.mouse.up();
  assert.equal(await page.inputValue('#newOrderCount'), '2');
  await page.mouse.down();
  await page.mouse.move(box.x - 5, box.y + box.height / 2);
  await page.mouse.up();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#qtyPlusBtn'), '::after').opacity === '0');
  assert.equal(await page.inputValue('#newOrderCount'), '2');
  await button.press('Space');
  await button.press('Enter');
  assert.equal(await page.inputValue('#newOrderCount'), '4');
});

test('Salary arrows change the week and return without editing the journal date', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { salaryPeriodUnit: 'week', hourlyRateEnabled: true }, entries: []
  } });
  const caption = page.locator('#salaryPeriodSummaryLabel');
  const date = await page.inputValue('#newDate');
  const initial = await caption.innerText();
  await page.locator('#salaryPrevBtn').tap();
  assert.notEqual(await caption.innerText(), initial);
  await page.locator('#salaryNextBtn').tap();
  assert.equal(await caption.innerText(), initial);
  assert.equal(await page.inputValue('#newDate'), date);
});

test('Cancel leaves the journal intact, including after unlocking a destructive action', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const original = await snapshot(page);
  await page.locator('#dockActions').tap();
  await page.locator('#actSettings').tap();
  for (const id of ['fillMonthBtn', 'addSamplesBtn', 'clearAllBtn']) {
    await page.locator('#' + id).tap();
    const confirm = page.locator('#confirmYesBtn');
    await confirm.waitFor();
    if (id === 'clearAllBtn') {
      const field = page.locator('#confirmTypedInput');
      assert.ok(await confirm.isDisabled());
      await field.fill('УДАЛИ');
      assert.ok(await confirm.isDisabled());
      await field.fill('УДАЛИТЬ');
      assert.ok(await confirm.isEnabled());
    }
    await page.locator('#confirmNoBtn').tap();
    await confirm.waitFor({ state: 'detached' });
    assert.deepEqual(await snapshot(page), original, id);
  }
});

test('Menu and settings buttons export the same records and open the JSON picker', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const original = await snapshot(page);
  for (const [menu, json, csv, files, picker] of [
    [true, 'actExportJson', 'actExportCsv', 'actSaveFiles', 'actImport'],
    [false, 'exportJsonBtn', 'exportCsvBtn', 'saveToFilesBtn', 'importBtn']
  ]) {
    if (!menu) await page.locator('#tabBtnSettings').tap();
    for (const id of [json, csv, files, picker]) {
      if (menu) await page.locator('#dockActions').tap();
      const button = page.locator('#' + id);
      if (id === picker) {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
        assert.equal(await chooser.element().getAttribute('id'), 'importFile');
        continue;
      }
      const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
      const data = await readFile(await download.path(), 'utf8');
      if (id === csv) {
        assert.match(download.suggestedFilename(), /\.csv$/);
        assert.match(data, /Ночная смена/);
        assert.doesNotMatch(data, /2026-02-27/);
      } else {
        assert.match(download.suggestedFilename(), /\.json$/);
        assert.deepEqual(JSON.parse(data).entries, original.entries, id);
      }
    }
  }
  assert.deepEqual((await snapshot(page)).entries, original.entries);
});

test('Web tabs switch the visible pane and disabled salary arrows ignore touches', async t => {
  const page = await openApp(t);
  const caption = await page.locator('#salaryPeriodSummaryLabel').innerText();
  for (const id of ['salaryPrevBtn', 'salaryNextBtn']) {
    const arrow = page.locator('#' + id);
    assert.ok(await arrow.isDisabled());
    await arrow.tap({ force: true });
    assert.equal(await arrow.evaluate(el => el.classList.contains('wt-pressed')), false);
    assert.equal(await page.locator('#salaryPeriodSummaryLabel').innerText(), caption);
  }
  for (const name of ['Periods', 'Monthly', 'Yearly', 'AllTime', 'Weekly', 'Settings', 'Main']) {
    const section = ['Main', 'Periods', 'Settings'].includes(name);
    const tab = page.locator((section ? '#tabBtn' : '#periodBtn') + name);
    await tab.tap();
    assert.equal(await tab.getAttribute('aria-selected'), 'true', name);
    assert.ok(await page.locator('#view' + name).isVisible(), name);
    assert.equal(await page.locator(section ? '.wt-primary-tabs [aria-selected=true]' :
      '.wt-period-tabs [aria-selected=true]').count(), 1);
  }
});

test('Clear backs up the active entry before moving it to trash and Restore brings it back', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const original = await snapshot(page);
  await page.locator('#tabBtnSettings').tap();
  await page.locator('#clearAllBtn').tap();
  await page.locator('#confirmTypedInput').fill('УДАЛИТЬ');
  const [backup] = await Promise.all([page.waitForEvent('download'), page.locator('#confirmYesBtn').tap()]);
  const copy = JSON.parse(await readFile(await backup.path(), 'utf8'));
  assert.deepEqual(copy.entries, original.entries);
  assert.deepEqual(copy.trash, original.trash);
  await page.locator('#toastOkBtn').tap();
  assert.deepEqual((await snapshot(page)).trash.sort(), ['night', 'trash']);
  assert.equal(await page.locator('#trashCountLabel').innerText(), '2');
  await page.locator('#openTrashBtn').tap();
  const restore = page.locator('[data-restore="night"]');
  await restore.tap();
  await restore.waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-restore="trash"]').count(), 1);
  await page.locator('#trashCloseBtn').tap();
  assert.equal(await page.locator('#trashCountLabel').innerText(), '1');
  await page.locator('#tabBtnMain').tap();
  await page.locator('#daysListContainer [data-entry-id="night"]').waitFor();
  const restored = await snapshot(page);
  assert.deepEqual(restored.trash, original.trash);
  assert.equal(restored.entries.length, original.entries.length);
  assert.equal(restored.entries.find(entry => entry.id === 'night').notes, 'Ночная смена');
});

test('Permanent deletion updates the trash button without reopening settings', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.locator('#tabBtnSettings').tap();
  const count = page.locator('#trashCountLabel');
  assert.equal(await count.innerText(), '1');
  await page.locator('#openTrashBtn').tap();
  await page.locator('[data-hard-delete="trash"]').tap();
  await page.locator('#confirmYesBtn').tap();
  await page.locator('.trash-empty').waitFor();
  await page.locator('#trashCloseBtn').tap();
  assert.equal(await count.innerText(), '0');
  assert.deepEqual((await snapshot(page)).entries.map(entry => entry.id), ['night']);
});
