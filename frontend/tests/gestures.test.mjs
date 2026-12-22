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
  const summary = row.locator(':scope > .day-card > .entry-summary, :scope > .undo-copy');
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
  const observeFlight = target => target.evaluateHandle(el => {
    const surface = el.querySelector('.entry-summary, .undo-copy');
    const durations = { tint: getComputedStyle(surface, '::after').backgroundColor };
    const observer = new MutationObserver(() => {
      if (!el.classList.contains('swipe-completing')) return;
      const flight = el.querySelector(':scope > .day-card, :scope > .undo-copy').getAnimations().find(a =>
        a.effect.getKeyframes().some(frame => frame.transform));
      durations.dismiss = flight?.effect.getTiming().duration;
      durations.easing = flight?.effect.getTiming().easing;
      durations.path = flight?.effect.getKeyframes().map(frame => frame.transform);
      durations.frame = getComputedStyle(el).transitionDuration;
      observer.disconnect();
    });
    observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    return durations;
  });
  const timings = await observeFlight(row);
  await page.mouse.up();
  await row.waitFor({ state: 'detached' });
  const deletion = await timings.jsonValue();
  assert.equal(deletion.dismiss, 360);
  assert.equal(deletion.frame, '0.36s');
  assert.ok(await page.locator('.wt-day-group-inner > .wt-undo-slot #undoBar').isVisible());
  assert.deepEqual(await page.evaluate(() => activeEntries().map(entry => entry.id)), ['late']);
  const undo = page.locator('#undoBar');
  const restoration = await observeFlight(undo);
  await dragSummary(page, undo, 160);
  await page.waitForFunction(() => {
    const bar = document.querySelector('#undoBar.swipe-ready');
    return bar && Math.abs(new DOMMatrixReadOnly(getComputedStyle(bar).transform).a - .98) < .001;
  });
  await page.mouse.up();
  await page.waitForFunction(() => activeEntries().length === 2);
  await row.waitFor();
  assert.deepEqual(await restoration.jsonValue(), deletion);
  assert.equal(await row.locator('.day-card').evaluate(el => getComputedStyle(el).animationName), 'wt-swipe-reveal');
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
      const action = el.querySelector('.swipe-back').getBoundingClientRect();
      const face = el.querySelector('.day-card').getBoundingClientRect();
      return action.left > el.getBoundingClientRect().left && action.left < face.right;
    }), selector);
    await row.dispatchEvent('pointercancel', { isPrimary: true, pointerType: 'mouse' });
    await page.mouse.up();
    await page.waitForFunction(selector => {
      const row = document.querySelector(selector + ' .swipe-row');
      return !row.matches('.is-swiping, .swipe-ready, .wt-swipe-returning') &&
        getComputedStyle(row.querySelector('.day-card')).transform === 'none' &&
        getComputedStyle(row.querySelector('.swipe-back')).visibility === 'hidden';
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

test('Undo keeps the collapsed summary geometry when swiping an expanded entry', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 320, height: 844 });
  const row = page.locator('[data-entry-id="night"]');
  const geometry = el => {
    const frame = el.getBoundingClientRect();
    const parts = ['.day-badge', '.day-date-text', '.wt-history-tier-name', '.entry-summary-caret', '.wt-card-time-value'];
    return [frame.height, ...parts.map(selector => {
      const part = el.querySelector(selector);
      const rect = part.getBoundingClientRect();
      return [rect.x - frame.x, rect.y - frame.y, rect.width, rect.height, getComputedStyle(part).fontSize];
    })];
  };
  const collapsed = await row.evaluate(geometry);
  await row.locator('.entry-summary').click();
  await page.waitForFunction(() => !document.querySelector('.wt-card-pressed'));
  const expanded = (await row.boundingBox()).height;
  assert.ok(expanded > collapsed[0]);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await dragSummary(page, row, 160);
  await page.mouse.up();
  const bar = page.locator('.wt-undo-slot .undo-bar');
  await bar.waitFor();
  await bar.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));
  assert.deepEqual(await bar.evaluate(geometry), collapsed);
  assert.equal(await bar.locator('.entry-details').count(), 0);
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
    const face = slot.locator('.undo-copy');
    assert.match(await face.getAttribute('aria-label'), /^Отменить удаление/);
    assert.equal(await slot.locator('.entry-summary-date').innerText(), header);
    assert.equal(await slot.locator('.undo-text').textContent(), 'Удалить запись?');
    assert.equal(await slot.locator('.undo-bar').evaluate(el => getComputedStyle(el).backgroundColor), surface);
    assert.ok(await slot.locator('.undo-hint').isVisible());
    assert.ok(await slot.locator('.undo-action').isHidden());
    assert.equal(await face.evaluate(el => el.offsetWidth === el.parentElement.clientWidth), true);
    assert.deepEqual(await list.evaluate(el => [...el.children].map(c => c.dataset.entryId || 'undo')),
      ['15', 'undo', '13']);
    assert.equal(await page.locator('.wt-messages #undoBar').count(), 0);
    assert.equal(await slot.evaluate(el => getComputedStyle(el).height), height);
    for (const seconds of [5, 4, 3, 2, 1]) {
      if (seconds < 5) await page.clock.fastForward(1000);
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

test('A short undo swipe returns the frame and a second deletion reuses a clean surface', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const row = page.locator('[data-entry-id="night"]');
  const bar = page.locator('#undoBar');
  await row.evaluate(el => handleSoftDelete('night', el));
  await dragSummary(page, bar, 50);
  await page.waitForFunction(() => document.querySelector('#undoBar.is-swiping .undo-copy')?.style.transform);
  await page.mouse.up();
  await page.waitForFunction(() => {
    const el = document.querySelector('#undoBar');
    return !el.matches('.is-swiping, .wt-swipe-returning') &&
      getComputedStyle(el.querySelector('.undo-copy')).transform === 'none';
  });
  assert.ok(await bar.locator('.undo-action').isHidden());
  assert.ok(await page.evaluate(() => trashEntries().some(entry => entry.id === 'night')));

  await dragSummary(page, bar, 160);
  await page.mouse.up();
  await row.waitFor();
  await row.evaluate(el => handleSoftDelete('night', el));
  await bar.waitFor();
  assert.ok(await bar.evaluate(el => !el.inert && !el.matches('.swipe-completing, .swipe-ready') &&
    getComputedStyle(el.querySelector('.undo-copy')).transform === 'none'));
});

test('Undo needs a second left swipe and only pauses the touched countdown', async t => {
  const page = await openApp(t, { standalone: true, seed: { entries: [14, 15].map(day => ({
    id: String(day), date: '2026-03-' + day, start: '08:00', end: '12:00'
  })) } });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.clock.install();
  for (const id of ['15', '14']) {
    await page.locator('[data-entry-id="' + id + '"]').evaluate(row => handleSoftDelete(row.dataset.entryId, row));
  }
  const cards = page.locator('.wt-undo-slot .undo-bar');
  const current = cards.last();
  const face = current.locator('.undo-copy');
  await face.tap();
  await dragSummary(page, current, -40);
  await page.mouse.up();
  await dragSummary(page, current, 50);
  await page.mouse.up();
  assert.equal(await cards.count(), 2);
  assert.deepEqual(await page.evaluate(() => [tracker.currentView, activeEntries().length]), ['main', 0]);

  await page.clock.fastForward(4050);
  await dragSummary(page, current, 135);
  await page.clock.runFor(32);
  await current.locator('.undo-action').waitFor();
  assert.ok(await current.evaluate(el => el.classList.contains('swipe-ready')));
  await page.clock.fastForward(1500);
  assert.equal(await cards.count(), 1);
  assert.equal(await current.locator('.undo-countdown').textContent(), '1 с');
  await page.mouse.up();
  await page.locator('[data-entry-id="14"]').waitFor();
  assert.deepEqual(await page.evaluate(() => trashEntries().map(entry => entry.id)), ['15']);
});

test('Cancelling a touch resumes the remaining undo time above the dock', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.clock.install();
  await page.evaluate(() => handleSoftDelete('night'));
  await page.clock.fastForward(1100);
  const surface = page.locator('.wt-messages .undo-copy');
  await surface.evaluate(el => {
    const start = { identifier: 1, clientX: 310, clientY: 100 };
    const moved = { ...start, clientX: 100 };
    for (const [type, point] of [['touchstart', start], ['touchmove', moved], ['touchcancel', moved]]) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      el.dispatchEvent(Object.assign(event, { touches: type === 'touchcancel' ? [] : [point], changedTouches: [point] }));
    }
  });
  assert.equal(await surface.evaluate(el => el.style.transform), '');
  await page.clock.fastForward(4000);
  assert.ok(await surface.isHidden());
  assert.equal(await page.evaluate(() => activeEntries().length), 0);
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

test('A left swipe deletes and restores every report in place without a dialog', async t => {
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
    await dragSummary(page, card, 160);
    await page.mouse.up();
    assert.equal(await page.locator('.modal-overlay').count(), 0);
    const slot = page.locator('.wt-period-list .wt-undo-slot:visible');
    assert.equal(await slot.locator('.undo-countdown').textContent(), '5 с');
    assert.equal(await slot.evaluate(el => getComputedStyle(el).height), height);
    assert.equal(await slot.locator('.wt-period-tier-name').textContent(), tier);
    assert.equal(await slot.locator('.wt-card-time-value').textContent(), range);
    assert.equal(await slot.locator('.day-date-text').textContent(), title);
    const target = { weekly: 'неделю', monthly: 'месяц', yearly: 'год', alltime: 'все записи' }[period];
    assert.equal(await slot.locator('.undo-text').textContent(), 'Удалить ' + target + '?');
    await dragSummary(page, slot.locator('.undo-bar'), 160);
    await page.mouse.up();
    await card.waitFor();
    assert.equal(await page.evaluate(() => activeEntries().length), 1);
  }
});

test('Dragging any segmented control previews a position and commits only on release', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 320, height: 844 });
  async function drag(selector, from, to, cancel = false) {
    const bar = page.locator(selector);
    await bar.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const buttons = bar.locator('.segment-btn');
    const start = await buttons.nth(from).boundingBox();
    const end = await buttons.nth(to).boundingBox();
    const x = start.x + start.width / 2, y = start.y + start.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (end.x - start.x) * .45, y, { steps: 4 });
    const [active, preview] = await bar.evaluate(el => ['--tab-index', '--tab-preview']
      .map(key => Number(getComputedStyle(el).getPropertyValue(key))));
    assert.equal(active, from);
    assert.ok(Math.abs(preview - (from + .45 * (to - from))) < .05);
    assert.equal(await page.locator('.wt-section-dragging').count(), 0);
    await page.mouse.move(end.x + end.width / 2, y);
    if (cancel) await bar.dispatchEvent('pointercancel', { isPrimary: true, pointerType: 'mouse' });
    await page.mouse.up();
    assert.equal(await bar.evaluate(el => el.style.getPropertyValue('--tab-preview')), '');
    assert.equal(await bar.evaluate(el => Number(getComputedStyle(el).getPropertyValue('--tab-index'))), cancel ? from : to);
  }
  await drag('.wt-primary-tabs', 0, 1);
  await drag('.wt-period-tabs', 0, 3);
  assert.equal(await page.evaluate(() => tracker.currentPeriod), 'alltime');
  await drag('.wt-primary-tabs', 1, 2);
  await drag('.wt-theme-choices', 2, 0, true);
  assert.equal(await page.evaluate(() => tracker.settings.theme), 'dark');
  await drag('.wt-theme-choices', 2, 1);
  assert.equal(await page.evaluate(() => tracker.settings.theme), 'light');
  await page.locator('#themeRadioSystem').tap();
  assert.equal(await page.evaluate(() => tracker.settings.theme), 'system');
  await drag('.wt-rarity-tabs', 0, 3);
  assert.equal(await page.evaluate(() => tracker.rarityUnit), 'year');
  assert.equal(await page.evaluate(() => tracker.currentView), 'settings');
});

test('Swiping a week only affects its entries and undo restores the entire batch', async t => {
  const page = await openApp(t, { standalone: true, seed: { settings: { undoSeconds: 10 },
    entries: ['02', '11', '12'].map(id => ({ id, date: '2026-03-' + id, start: '08:00', end: '10:00' }))
  } });
  await page.evaluate(() => switchView('periods'));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const week = page.locator('.wt-agg-swipe').first();
  await dragSummary(page, week, 160);
  await page.mouse.up();
  const bar = page.locator('.wt-period-list .undo-bar');
  await bar.waitFor();
  assert.equal(await bar.locator('.undo-countdown').textContent(), '10 с');
  assert.deepEqual(await page.evaluate(() => activeEntries().map(e => e.id)), ['02']);
  await dragSummary(page, bar, 160);
  await bar.locator(':scope.swipe-ready').waitFor();
  assert.deepEqual(await bar.locator('.undo-action').evaluate(el => {
    const action = getComputedStyle(el), add = getComputedStyle(document.getElementById('addEntryBtn'));
    return [action.backgroundColor === add.backgroundColor, action.color];
  }), [true, 'rgb(255, 255, 255)']);
  await page.mouse.up();
  await bar.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => activeEntries().length), 3);
});

test('Touch drag changes the theme once and a second contact cancels the preview', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.evaluate(() => switchView('settings'));
  const bar = page.locator('.wt-theme-choices');
  for (const cancel of [true, false]) {
    const result = await bar.evaluate((el, cancel) => {
      const input = el.querySelector('input:checked');
      const { x, y, width } = el.getBoundingClientRect();
      const start = { identifier: 1, clientX: x + width * .85, clientY: y + 20 };
      const end = { ...start, clientX: x + width * .18 };
      const send = (type, touches, point) => input.dispatchEvent(Object.assign(
        new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches: [point] }));
      const revision = tracker.settingsRevision;
      send('touchstart', [start], start);
      send('touchmove', [end], end);
      const during = tracker.settings.theme;
      if (cancel) send('touchstart', [end, { ...start, identifier: 2 }], start);
      send('touchend', [], end);
      return [during, tracker.settings.theme, tracker.settingsRevision - revision, el.style.getPropertyValue('--tab-preview')];
    }, cancel);
    assert.deepEqual(result, ['dark', cancel ? 'dark' : 'system', cancel ? 0 : 1, '']);
  }
});
