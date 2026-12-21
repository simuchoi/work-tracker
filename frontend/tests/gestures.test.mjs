import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';
import { cardSeed } from './fixtures/cards.mjs';

test('Period cards inherit the press tint of the selected theme', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const tints = await page.evaluate(() => {
    switchView('periods');
    const card = document.querySelector('#weeklyListContainer .wt-period-summary');
    return ['dark', 'light', 'dark'].map(theme => {
      setTheme(theme);
      return getComputedStyle(card, '::after').backgroundColor;
    });
  });
  assert.equal(tints[0], tints[2]);
  assert.notEqual(tints[0], tints[1]);
  assert.ok(tints.every(Boolean));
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

test('Day, period and nested cards press and rebound as a single unit', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  for (const reduced of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const samples = await page.evaluate(() => {
      function press(head) {
        const card = head.closest('.swipe-row, .wt-period-entry');
        const outer = card.parentElement.closest('.swipe-row');
        const values = [...head.querySelectorAll('.day-badge, .day-date-text, .wt-card-time-value, .entry-chip')];
        function settledWidth() {
          for (const animation of card.getAnimations({ subtree: true })) animation.finish();
          return card.getBoundingClientRect().width;
        }
        const resting = settledWidth();
        const pointer = { bubbles: true, pointerId: 7, pointerType: 'mouse', isPrimary: true };
        head.dispatchEvent(new PointerEvent('pointerdown', pointer));
        const pressed = settledWidth();
        const duration = getComputedStyle(card).transitionDuration;
        const tint = getComputedStyle(head, '::after').backgroundColor;
        const stable = values.length >= 3 && values.every(value => getComputedStyle(value).transform === 'none');
        const parentStill = !outer || getComputedStyle(outer).transform === 'none';
        head.dispatchEvent(new PointerEvent('pointercancel', pointer));
        const release = getComputedStyle(card).transitionDuration;
        return { duration, release, tint, stable, parentStill,
          scale: Math.round(100 * pressed / resting), restored: settledWidth() === resting };
      }
      switchView('main');
      const results = [press(document.querySelector('#daysListContainer .entry-summary'))];
      switchView('periods');
      for (const tab of ['weekly', 'monthly', 'yearly', 'alltime']) {
        switchPeriod(tab);
        const pane = $(REPORTS[tab].pane);
        const summary = pane.querySelector('.wt-period-summary');
        results.push(press(summary));
        if (summary.getAttribute('aria-expanded') !== 'true') summary.click();
        results.push(press(pane.querySelector('.wt-period-entry-head')));
      }
      return results;
    });
    for (const sample of samples) assert.deepEqual(sample, {
      duration: reduced ? '0s' : '0.065s', release: reduced ? '0s' : '0.23s',
      tint: samples[0].tint, stable: true, parentStill: true, scale: 98, restored: true
    });
  }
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
      const flight = el.querySelector('.day-card').getAnimations().find(a =>
        a.effect.getKeyframes().some(frame => frame.transform));
      durations.dismiss = flight?.effect.getTiming().duration;
      durations.frame = getComputedStyle(el).transitionDuration;
      observer.disconnect();
    });
    observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    return durations;
  });
  await page.mouse.up();
  await row.waitFor({ state: 'detached' });
  assert.deepEqual(await timings.jsonValue(), { dismiss: 360, frame: '0.36s' });
  assert.ok(await page.locator('.wt-day-group-inner > .wt-undo-slot #undoBar').isVisible());
  assert.deepEqual(await page.evaluate(() => activeEntries().map(entry => entry.id)), ['late']);
  await page.locator('#undoDeleteBtn').click();
  await page.waitForFunction(() => activeEntries().length === 2);
  await row.waitFor();
  const motion = await row.locator('.day-card').evaluate(el => el.getAnimations().find(a =>
    a.effect.getKeyframes().some(f => f.transform))?.effect.getTiming().duration);
  assert.equal(motion, 480);
  await row.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));
  assert.equal(await row.locator('.day-card').evaluate(el => getComputedStyle(el).transform), 'none');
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
    assert.equal(samples.durations.length, 2);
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

test('Swiping a day replaces it in place until undo expires, including reduced motion', async t => {
  for (const reducedMotion of ['reduce', 'no-preference']) {
    const page = await openApp(t, { standalone: true, seed: { entries: [15, 14, 13].map(day => ({
      id: String(day), date: '2026-03-' + day, start: '08:00', end: '12:00'
    })) } });
    await page.emulateMedia({ reducedMotion });
    await page.clock.install();
    const list = page.locator('#daysListContainer');
    const row = list.locator('[data-entry-id="14"]');
    const height = await row.evaluate(el => getComputedStyle(el).height);
    const header = await row.locator('.entry-summary-date').innerText();
    const surface = await row.locator('.day-card').evaluate(el => getComputedStyle(el).backgroundColor);
    await dragSummary(page, row, 160);
    await page.mouse.up();
    const slot = list.locator('.wt-undo-slot');
    await slot.waitFor();
    const button = slot.locator('#undoDeleteBtn');
    assert.ok(await button.isVisible());
    assert.equal(await slot.locator('.entry-summary-date').innerText(), header);
    assert.equal(await slot.locator('.undo-text').textContent(), 'Удалить запись?');
    assert.equal(await slot.locator('.undo-bar').evaluate(el => getComputedStyle(el).backgroundColor), surface);
    const geometry = await button.evaluate(el => {
      el.classList.add('wt-pressed');
      const box = el.getBoundingClientRect();
      const card = el.parentElement.getBoundingClientRect();
      const style = getComputedStyle(el);
      const overlay = getComputedStyle(el, '::after');
      const result = {
        gaps: [box.top - card.top, card.right - box.right, card.bottom - box.bottom],
        rounded: parseFloat(style.borderTopRightRadius) > parseFloat(style.borderTopLeftRadius) &&
          parseFloat(style.borderTopLeftRadius) > 0 && overlay.borderRadius === style.borderRadius
      };
      el.classList.remove('wt-pressed');
      return result;
    });
    assert.ok(geometry.rounded);
    assert.ok(geometry.gaps.every(gap => gap > 0 && Math.abs(gap - geometry.gaps[0]) < 0.1));
    assert.deepEqual(await list.evaluate(el => [...el.children].map(c => c.dataset.entryId || 'undo')),
      ['15', 'undo', '13']);
    assert.equal(await page.locator('.wt-messages #undoBar').count(), 0);
    assert.equal(await slot.evaluate(el => getComputedStyle(el).height), height);
    for (const seconds of [3, 2, 1]) {
      if (seconds < 3) await page.clock.fastForward(1000);
      assert.equal(await slot.locator('.undo-countdown').textContent(), seconds + ' с');
    }
    assert.equal(await slot.locator('#undoBar').evaluate(el => getComputedStyle(el).height), height);
    assert.ok(await slot.isVisible());
    await page.clock.fastForward(2000);
    await slot.waitFor({ state: 'detached' });
    assert.equal(await list.locator(':scope > .swipe-row').count(), 2);
    assert.ok(await page.locator('#undoBar').isHidden());
    assert.deepEqual(await page.evaluate(() => trashEntries().map(e => e.id)), ['14']);
  }
});

test('Reversing a section swipe past its origin keeps the active tab and closes the preview', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  const header = page.locator('.top-header');
  for (const reducedMotion of ['reduce', 'no-preference']) {
    await page.emulateMedia({ reducedMotion });
    const y = (await header.boundingBox()).y + 10;
    await page.mouse.move(110, y);
    await page.mouse.down();
    await page.mouse.move(30, y, { steps: 3 });
    await page.waitForSelector('.wt-section-dragging');
    await page.mouse.move(355, y, { steps: 4 });
    const offset = await page.locator('.wt-section-pane.is-active').evaluate(el =>
      new DOMMatrixReadOnly(getComputedStyle(el).transform).e);
    await page.mouse.up();
    assert.equal(offset, 0);
    await page.waitForSelector('.wt-section-dragging', { state: 'detached' });
    assert.equal(await page.evaluate(() => tracker.currentView), 'main');
    assert.equal(await page.locator('.wt-section-pane:visible').count(), 1);
  }
});

test('A second touch outside the list cancels a ready swipe in both views', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  for (const view of ['main', 'periods']) {
    await page.evaluate(view => switchView(view), view);
    const row = page.locator('.swipe-row:visible').first();
    const result = await row.evaluate(async row => {
      const summary = row.querySelector('.entry-summary');
      const first = { identifier: 1, clientX: 310, clientY: 100 };
      const moved = { ...first, clientX: 80 };
      const second = { ...first, identifier: 2 };
      function send(target, type, touches, changedTouches) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        target.dispatchEvent(Object.assign(event, { touches, changedTouches }));
      }
      const count = activeEntries().length;
      send(summary, 'touchstart', [first], [first]);
      send(summary, 'touchmove', [moved], [moved]);
      await new Promise(requestAnimationFrame);
      const ready = row.classList.contains('swipe-ready');
      send(document.body, 'touchstart', [moved, second], [second]);
      send(summary, 'touchend', [second], [moved]);
      send(document.body, 'touchend', [], [second]);
      return [ready, row.matches('.is-swiping,.swipe-ready'), activeEntries().length === count,
        !!document.querySelector('.modal-overlay')];
    });
    assert.deepEqual(result, [true, false, true, false]);
  }
});
