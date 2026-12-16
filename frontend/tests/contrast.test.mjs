import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';
import { cardSeed, cardText, tiers } from './fixtures/cards.mjs';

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
