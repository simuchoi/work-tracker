import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';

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

test('Editing notes keeps the focus ring and field size in journal and period cards', async t => {
  const page = await openApp(t, { standalone: true, seed: example });
  await page.setViewportSize({ width: 355, height: 844 });
  await page.locator('#daysListContainer .entry-summary').click();
  for (const root of ['#daysListContainer', '#viewWeekly']) {
    if (root === '#viewWeekly') {
      await page.locator('#tabBtnPeriods').click();
      await page.locator('#viewWeekly .wt-period-summary').first().click();
    }
    await page.locator(root + ' .wt-card-pressed').waitFor({ state: 'detached' });
    const note = page.locator(root + ' .entry-details .entry-edit-description').first();
    await note.waitFor();
    const before = await note.boundingBox();
    const text = root === '#daysListContainer' ? 'Вечерняя смена' : 'Ночная смена';
    await note.fill(text);
    const focus = await note.evaluate(el => {
      const style = getComputedStyle(el);
      return [style.height, style.fontSize, style.outlineWidth, style.outlineOffset, style.boxShadow];
    });
    assert.deepEqual(focus, ['46px', '16px', '2px', '1px', 'none']);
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
  const themes = page.getByRole('radiogroup', { name: 'Тема оформления' });
  assert.equal(await themes.getByRole('radio').count(), 3);
  assert.ok(await themes.getByRole('radio', { name: 'Тёмная', checked: true }).isVisible());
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
    await checkBar('.wt-rarity-tabs', height);
  }
});
