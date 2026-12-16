import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp } from './helpers/webkit.mjs';
import { example } from './fixtures/backup.mjs';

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
