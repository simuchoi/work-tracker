import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';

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
    for (const selector of ['#undoSurface', '#dockActions', '#wtSaveShortcutBtn']) {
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
  await page.clock.fastForward(800);
  await page.evaluate(() => {
    showActionsSheet();
    showNotice('Queued', 'success', 600);
    showActionsSheet();
  });
  await page.clock.fastForward(10000);
  assert.ok(await page.locator('.wt-messages').evaluate(el => el.inert));
  assert.ok(await page.locator('#undoBar').isHidden());
  assert.ok(await page.locator('#wtNotice').isHidden());
  await page.evaluate(() => closeSheet());
  assert.ok(await page.locator('#wtNotice').isVisible());
  assert.ok(await page.locator('#undoBar').isVisible());
  await page.clock.fastForward(1000);
  assert.ok(await page.locator('#wtNotice').isHidden());
  assert.ok(await page.locator('#undoBar').isVisible());
  await page.clock.fastForward(4000);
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
  assert.deepEqual(await page.evaluate(() => [...undoSlots].flatMap(slot => slot.ids)), ['trash']);
  assert.equal(await page.locator('#undoText').textContent(), 'Удалить запись?');
  await page.evaluate(() => hardDeleteFromTrash('trash'));
  await page.locator('#confirmYesBtn').click();
  await page.waitForFunction(() => !undoSlots.size);
  await page.evaluate(() => closeSheet());
  assert.ok(await page.locator('#undoBar').isHidden());
});

test('Closing sheets block taps through to undo and the dock until the animation ends', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.ok(await page.evaluate(() => {
    showUndoDelete('one');
    const buttons = ['undoSurface', 'dockActions'].map(id => document.getElementById(id));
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
  await page.locator('#undoSurface').click({ trial: true });
  await page.locator('#dockActions').click({ trial: true });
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

test('Undo restores every shift in the deleted day and leaves older trash alone', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [
    { id: 'early', date: '2026-03-15', start: '08:00', end: '10:00' },
    { id: 'late', date: '2026-03-15', start: '12:00', end: '14:00' },
    { id: 'older', date: '2026-03-14', deletedAt: 123 }
  ] } });
  const group = page.locator('#daysListContainer .wt-day-group');
  await group.evaluate(row => handleSoftDelete(row.dataset.entryId));
  assert.equal(await group.count(), 0);
  await page.locator('#undoSurface').press('Enter');
  await group.waitFor();
  assert.deepEqual(await page.evaluate(() => trashEntries().map(entry => entry.id)), ['older']);
  await page.reload();
  await group.waitFor();
  assert.deepEqual(await page.evaluate(() => activeEntries().map(entry => entry.id)), ['early', 'late']);
});

test('Only the current backdrop dismisses a replacement sheet', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => {
    showActionsSheet();
    const previous = document.querySelector('.modal-overlay');
    showToast('Replacement');
    previous.click();
  });
  const overlay = page.locator('.modal-overlay');
  await overlay.locator('.sheet-title').click();
  assert.equal(await page.locator('#toastText').textContent(), 'Replacement');
  await overlay.evaluate(el => el.click());
  assert.equal(await overlay.count(), 0);
  assert.equal(await page.locator('.container').evaluate(el => el.inert), false);
});

test('Changing deletion time affects only new cards and zero still uses the trash', async t => {
  const page = await openApp(t, { standalone: true, seed: { settings: { undoSeconds: 10 },
    entries: [13, 14, 15].map(day => ({ id: String(day), date: '2026-03-' + day }))
  } });
  await page.clock.install();
  const remove = id => page.locator('[data-entry-id="' + id + '"]').evaluate(el => handleSoftDelete(el.dataset.entryId, el));
  const select = async seconds => {
    await page.evaluate(() => switchView('settings'));
    await page.locator('#undoSecondsSelect').selectOption(seconds);
    await page.evaluate(() => switchView('main'));
  };
  const timers = page.locator('.wt-undo-slot .undo-countdown');
  await remove('15');
  assert.equal(await timers.textContent(), '10 с');
  assert.equal(await page.locator('.wt-undo-slot .undo-hint').textContent(), 'Свайп влево для отмены');
  await select('1');
  await remove('14');
  assert.deepEqual(await timers.allTextContents(), ['10 с', '1 с']);
  await page.clock.fastForward(1100);
  assert.deepEqual(await timers.allTextContents(), ['9 с']);
  await select('0');
  await remove('13');
  assert.equal(await timers.count(), 1);
  assert.equal(await page.evaluate(() => trashEntries().length), 3);
  assert.equal(await page.locator('[data-entry-id="13"]').count(), 0);
});

test('Two shifts keep independent undo clocks even when the last shift is deleted', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [
    { id: 'early', date: '2026-03-15', start: '08:00', end: '10:00' },
    { id: 'late', date: '2026-03-15', start: '12:00', end: '14:00' }
  ] } });
  await page.clock.install();
  await page.locator('.wt-day-group-head').click();
  for (const id of ['early', 'late']) {
    await page.locator('[data-entry-id="' + id + '"]').evaluate(row => handleSoftDelete(row.dataset.entryId, row));
    if (id === 'early') await page.clock.fastForward(1100);
  }
  const slots = page.locator('#daysListContainer .wt-undo-slot');
  assert.deepEqual(await slots.locator('.undo-countdown').allTextContents(), ['4 с', '5 с']);
  await page.clock.fastForward(4000);
  assert.deepEqual(await slots.locator('.undo-countdown').allTextContents(), ['1 с']);
  await slots.locator('.undo-copy').press('Space');
  assert.deepEqual(await page.evaluate(() => activeEntries().map(e => e.id)), ['late']);
  assert.deepEqual(await page.evaluate(() => trashEntries().map(e => e.id)), ['early']);
});

test('Confirmed period removal offers in-place undo in every report', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [
    { id: 'shift', date: '2026-03-15', start: '08:00', end: '10:00' }
  ] } });
  await page.evaluate(() => switchView('periods'));
  for (const period of ['weekly', 'monthly', 'yearly', 'alltime']) {
    await page.evaluate(period => switchPeriod(period), period);
    const card = page.locator('.wt-agg-swipe:visible');
    const height = await card.evaluate(el => getComputedStyle(el).height);
    const tier = await card.locator('.wt-period-tier-name').textContent();
    await card.locator('.wt-period-summary').click();
    const range = await card.locator('.wt-card-time-value').first().textContent();
    const title = await card.locator('.day-date-text').first().textContent();
    await card.evaluate(row => wtConfirmAggregateDelete(row.dataset.aggKind, row.dataset.aggKey));
    await page.click('#confirmYesBtn');
    const slot = page.locator('.wt-period-list .wt-undo-slot:visible');
    assert.equal(await slot.locator('.undo-countdown').textContent(), '5 с');
    assert.equal(await slot.evaluate(el => getComputedStyle(el).height), height);
    assert.equal(await slot.locator('.wt-period-tier-name').textContent(), tier);
    assert.equal(await slot.locator('.wt-card-time-value').textContent(), range);
    assert.equal(await slot.locator('.day-date-text').textContent(), title);
    const target = { weekly: 'неделю', monthly: 'месяц', yearly: 'год', alltime: 'все записи' }[period];
    assert.equal(await slot.locator('.undo-text').textContent(), 'Удалить ' + target + '?');
    await slot.scrollIntoViewIfNeeded();
    const box = await slot.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * .75, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .35, y, { steps: 4 });
    await page.mouse.up();
    await card.waitFor();
    assert.equal(await page.evaluate(() => activeEntries().length), 1);
  }
});
