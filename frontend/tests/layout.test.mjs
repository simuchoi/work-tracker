import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdir } from 'node:fs/promises';
import { openApp, root } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';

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
          ring: style.outlineStyle, shadow: style.boxShadow
        };
      }));
      assert.deepEqual(state, [0, 1].map(index => ({
        height: 50, inset: 5, fits: true, size: '16px', ring: active === index ? 'solid' : 'none', shadow: 'none'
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
      parseFloat(getComputedStyle($('undoSurface')).minHeight), getComputedStyle(document.querySelector('.time-stepper')).columnGap
    ];
  });
  assert.deepEqual(result, [55, 55, 55, 35, 13, 13, 47, '10px']);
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

test('Repeated install offers only trigger the newest browser prompt once', async t => {
  const page = await openApp(t);
  const calls = await page.evaluate(() => {
    const button = document.getElementById('androidInstallBtn');
    const prompts = [];
    for (const id of [1, 2, 3]) {
      const offer = new Event('beforeinstallprompt', { cancelable: true });
      offer.prompt = () => prompts.push(id);
      window.dispatchEvent(offer);
      if (id === 2 || id === 3) {
        button.click();
        button.click();
      }
    }
    return { prompts, hidden: button.hidden };
  });
  assert.deepEqual(calls, { prompts: [2, 3], hidden: true });
});

test('Time and order controls share field corners, label typography and step signs', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { orderShiftsEnabled: true },
    entries: [{ id: 'one', date: '2026-03-15', start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 12, orderShiftCount: 2 }]
  } });
  await page.locator('#newHasOrder').evaluate(el => { if (!el.checked) el.click(); });
  await page.locator('#daysListContainer .entry-summary').click();
  async function checkControls(selector) {
    const form = page.locator(selector);
    await form.locator('.counter-wrap').first().waitFor();
    const styles = await form.evaluate(root => {
      const unique = (selector, property) => [...new Set(Array.from(root.querySelectorAll(selector),
        el => getComputedStyle(el)[property]))];
      return {
        corners: unique('.counter-btn, .time-stepper-btn, .wt-persistent, .wt-persistent input', 'borderRadius'),
        signs: unique('.date-stepper-btn, .counter-btn, .time-stepper-btn', 'fontWeight'),
        spacing: unique('.field-label', 'letterSpacing'),
        lines: unique('.field-label', 'lineHeight')
      };
    });
    assert.deepEqual(styles.corners, ['12px']);
    assert.deepEqual(styles.signs, ['600']);
    assert.deepEqual(styles.spacing, ['normal']);
    assert.equal(styles.lines.length, 1);
  }
  await checkControls('.new-entry-card');
  await checkControls('#daysListContainer .entry-details');
  await page.locator('#tabBtnPeriods').click();
  await page.locator('#viewWeekly .wt-period-summary').click();
  await checkControls('#viewWeekly .entry-details');
});

test('All four report summaries match the day card at narrow and regular widths', async t => {
  const page = await openApp(t, { standalone: true, seed: {
    settings: { orderShiftsEnabled: true, hourlyRateEnabled: true, hourlyRate: 1, orderPrice: 0 },
    entries: [{ id: 'one', date: '2026-09-15', start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 12345, orderShiftCount: 2 }]
  } });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['dark', 'light']) {
      const differences = await page.evaluate(theme => {
        setTheme(theme);
        switchView('main');
        const selectors = ['.day-badge', '.day-date-text', '.wt-history-disclosure', '.entry-summary-caret',
          '.wt-card-time-value', '.entry-summary-metrics', '.earnings', '.hours', '.orders', '.order-shifts'];
        const sample = root => [root, ...selectors.map(selector => root.querySelector(selector))].map(el => {
          const s = getComputedStyle(el);
          const size = el.matches('.day-badge, .entry-summary-caret') ? [s.width, s.height] : [];
          return [...size, s.padding, s.gap, s.marginTop, s.borderRadius, s.fontSize, s.fontWeight,
            s.lineHeight, s.color, s.backgroundColor, s.borderColor].join(' ');
        });
        const day = sample(document.querySelector('#daysListContainer .entry-summary'));
        const failures = [];
        switchView('periods');
        for (const period of ['weekly', 'monthly', 'yearly', 'alltime']) {
          switchPeriod(period);
          const root = $(REPORTS[period].pane).querySelector('.wt-period-summary');
          sample(root).forEach((value, i) => {
            if (value !== day[i]) failures.push([period, selectors[i - 1] || 'card']);
          });
          for (const el of root.querySelectorAll('.entry-chip, .day-date-text, .wt-card-time-value')) {
            if (el.scrollWidth > el.clientWidth + 1) failures.push([period, el.textContent]);
          }
        }
        return failures;
      }, theme);
      assert.deepEqual(differences, [], theme + ' ' + width);
    }
  }
});
