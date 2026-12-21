import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';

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
        const tint = getComputedStyle(el, '::after');
        const reference = getComputedStyle($('datePrevBtn'), '::after');
        return { pressed: el.matches(':active'), opacity: tint.opacity,
          color: tint.backgroundColor, expected: reference.backgroundColor };
      });
      await page.mouse.move(1, 1);
      await page.mouse.up();
      assert.ok(state.pressed, theme + ' ' + selector);
      assert.equal(state.opacity, '1');
      assert.equal(state.color, state.expected, theme + ' ' + selector);
    }
  }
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
  await page.locator('#viewWeekly .wt-card-pressed').waitFor({ state: 'detached' });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await checkRows('#viewWeekly .entry-details', 44);
  }
});

test('Native editors match resting values and fit narrow screens on focus', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { defaultHasOrder: true, orderShiftsEnabled: true, hourlyRateEnabled: true,
      hourlyRate: 9999999.99, orderPrice: 9999999.99 },
    entries: [{ id: 'one', date: '2026-03-15', start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 54321, orderShiftCount: 2 }]
  } });
  await page.evaluate(() => document.querySelector('#daysListContainer .entry-summary').click());
  for (const width of [320, 355, 356, 365, 366, 390, 430]) {
    await page.setViewportSize({ width, height: 900 });
    const result = await page.evaluate(() => {
      const failures = [];
      function check(selector) {
        const inputs = [...document.querySelectorAll(selector)].filter(el => el.clientWidth);
        for (const input of inputs) {
          const ghost = input.parentElement.querySelector('.wt-value-ghost');
          const frame = ghost ? input.parentElement : input;
          const type = el => {
            const css = getComputedStyle(el);
            return [css.fontFamily, css.fontSize, css.fontWeight, css.letterSpacing].join('/');
          };
          const before = type(ghost || input);
          const width = frame.offsetWidth;
          input.focus({ preventScroll: true });
          const ring = getComputedStyle(frame);
          if (document.activeElement !== input || before !== type(input) ||
              getComputedStyle(input).fontSize !== '16px' || frame.offsetWidth !== width ||
              ring.outlineWidth !== '2px' || ring.outlineOffset !== '1px' ||
              input.scrollWidth > input.clientWidth || (ghost && ghost.scrollWidth > ghost.clientWidth)) {
            failures.push([input.id, before, type(input), input.clientWidth, input.scrollWidth]);
          }
          input.blur();
        }
        return inputs.length;
      }
      switchView('main');
      const form = check('.new-entry-card .wt-persistent input');
      const day = check('#daysListContainer .wt-persistent input');
      switchView('periods');
      const head = document.querySelector('#viewWeekly .wt-period-summary');
      if (head.getAttribute('aria-expanded') !== 'true') head.click();
      const period = check('#viewWeekly .wt-persistent input');
      switchView('settings');
      const rates = check('.rate-entry-fields input');
      return { form, day, period, rates, failures };
    });
    assert.deepEqual(result, { form: 4, day: 4, period: 4, rates: 2, failures: [] }, String(width));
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
  await page.locator('#viewWeekly .wt-card-pressed').waitFor({ state: 'detached' });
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

test('Changing the date keeps both switch frames and their contents in place', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    ...example, settings: { ...example.settings, salaryPeriodUnit: 'week' }
  } });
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
    // A clipped stroke can have an unchanged computed width. Sample actual pixels.
    const bottom = await row.locator('label').first().boundingBox();
    const box = await row.boundingBox();
    const stroke = () => page.screenshot({ animations: 'allow', clip: {
      x: box.x, y: Math.floor(bottom.y + bottom.height) - 2, width: box.width, height: 3
    } });
    const pixels = await stroke();
    for (const button of ['#dateNextBtn', '#datePrevBtn', '#salaryNextBtn', '#salaryPrevBtn']) {
      await page.locator(button).evaluate(el => el.click());
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
      assert.deepEqual(await measure(), before, String(width));
      assert.ok(pixels.equals(await stroke()), width + ' ' + button + ' bottom edges');
    }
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

test('Form and editor reveal whole field groups on the same 280 ms curve', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { orderShiftsEnabled: true, defaultHasOrder: true, defaultTrackTime: true },
    entries: [{ id: 'one', date: '2026-03-15', start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 12, orderShiftCount: 2 }]
  } });
  await page.locator('#daysListContainer .entry-summary').first().click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const result = await page.evaluate(() => {
    document.querySelector('#daysListContainer .entry-details').style.transform = 'scale(.98)';
    const groups = [$('newTimeReveal'), $('newOrderFieldsReveal'),
      ...document.querySelectorAll('#daysListContainer .entry-details .entry-edit-fields')];
    // Sample exact frame times without depending on the WebKit refresh rate.
    const raf = window.requestAnimationFrame;
    let next;
    performance.now = () => 0;
    window.requestAnimationFrame = callback => { next = callback; return 1; };
    try {
      return groups.map(group => {
        const height = () => group.getBoundingClientRect().height;
        const full = height();
        const sample = show => {
          wtSetVisible(group, show);
          next(140);
          const midpoint = Math.round(10000 * height() / full);
          const rows = [...group.children].map(row => row.offsetHeight);
          next(279);
          const running = wtVisibilityAnimations.has(group);
          next(280);
          return [midpoint, rows, running, group.hidden, group.style.height, group.style.opacity];
        };
        return [sample(false), sample(true)];
      });
    } finally {
      delete performance.now;
      window.requestAnimationFrame = raf;
    }
  });
  assert.equal(result.length, 4);
  for (const group of result) assert.deepEqual(group, [
    [625, [46, 46], true, true, '', ''],
    [9375, [46, 46], true, false, '', '']
  ]);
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

test('Both new-entry counters normalize on change and step once per click', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { defaultHasOrder: true, orderShiftsEnabled: true }, entries: []
  } });
  for (const [field, prefix] of [['newOrderCount', 'qty'], ['newOrderShiftCount', 'shift']]) {
    const input = page.locator('#' + field);
    await input.fill('3.7');
    await input.blur();
    assert.equal(await input.inputValue(), '3');
    await page.click('#' + prefix + 'PlusBtn');
    assert.equal(await input.inputValue(), '4');
    await input.fill('0');
    await input.blur();
    await page.click('#' + prefix + 'MinusBtn');
    assert.equal(await input.inputValue(), '1');
    assert.ok(await page.isChecked('#newHasOrder'));
  }
});
