import { Buffer } from 'node:buffer';
import { cardSeed } from '../../tests/fixtures/cards.mjs';

const marker = 'WT_SEED_BASE64_REPLACE_ME';

async function openTracker(page, html, seed) {
  page.setDefaultTimeout(6000);
  await page.clock.setFixedTime(new Date('2026-03-15T12:00:00Z'));
  if (html.split(marker).length !== 2) throw Error('Expected one WT Open marker');
  const body = html.replace(marker, Buffer.from(JSON.stringify(seed)).toString('base64'));
  const url = 'https://tracker.test/index.html';
  await page.route('**/*', route => route.request().url() === url
    ? route.fulfill({ contentType: 'text/html; charset=utf-8', body })
    : route.abort());
  await page.goto(url);
  await page.waitForFunction(() => wtFileInitialized);
  await page.locator('#newHasOrder').evaluate(el => { if (!el.checked) el.click(); });
}

// Serialize geometry relative to the component so scrolling does not affect a comparison.
function measure(root) {
  const origin = root.getBoundingClientRect();
  const properties = [
    'display', 'position', 'width', 'height', 'padding', 'margin', 'border', 'borderRadius',
    'color', 'backgroundColor', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight',
    'letterSpacing', 'textAlign', 'whiteSpace', 'columnGap', 'rowGap', 'alignItems',
    'justifyContent', 'gridTemplateColumns', 'boxShadow', 'overflow', 'opacity', 'transform', 'outline'
  ];
  const nodes = [];
  const layout = [];
  for (const element of [root, ...root.querySelectorAll('*')]) {
    const rect = element.getBoundingClientRect();
    const node = { x: rect.x - origin.x, y: rect.y - origin.y, scrollWidth: element.scrollWidth };
    for (const pseudo of ['', '::before', '::after']) {
      const style = getComputedStyle(element, pseudo || null);
      if (pseudo && ['none', 'normal'].includes(style.content)) continue;
      for (const key of properties) node[pseudo + key] = style[key];
    }
    nodes.push(element.id ? '#' + element.id : [element.localName, ...element.classList].join('.'));
    layout.push(node);
  }
  return { nodes, layout };
}

async function capturePage(browser, html, width, seed, scenario) {
  const page = await browser.newPage({
    viewport: { width, height: 1100 }, isMobile: true, hasTouch: true,
    timezoneId: 'Europe/Moscow', locale: 'ru-RU', reducedMotion: 'reduce', serviceWorkers: 'block'
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const results = new Map();
  async function shot(name, selector) {
    const root = page.locator(selector).first();
    await root.waitFor();
    // A quick click retains press feedback even with reduced motion.
    await page.waitForFunction(() => !document.querySelector('.wt-pressed, .wt-card-pressed'));
    await root.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const pixels = await root.screenshot({ animations: 'disabled', caret: 'hide' });
    results.set(name, { pixels, ...await root.evaluate(measure) });
  }
  try {
    await openTracker(page, html, seed);
    await scenario(page, shot);
    if (errors.length) throw Error(errors.join('\n'));
    return results;
  } finally {
    await page.context().close();
  }
}

export async function capture(browser, html, width, theme) {
  const seed = {
    settings: { theme, orderShiftsEnabled: true },
    entries: [{ id: 'one', date: '2026-03-15', start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 12, orderShiftCount: 2 }]
  };
  const main = await capturePage(browser, html, width, seed, async (page, shot) => {
    await shot('journal', '.new-entry-card');
    await shot('summary', '#summaryGrid');
    await page.locator('#datePrevBtn').click();
    // Exercise the gold surface independently of configurable earnings thresholds.
    await page.locator('.date-field-new .date-stepper').evaluate(el => { el.dataset.dayTier = 'mythic'; });
    await shot('previous-day', '.date-field-new .date-stepper');
    await page.locator('#dateNextBtn').click();
    await shot('history', '#daysListContainer');
    await page.locator('#daysListContainer .entry-summary').first().click();
    await shot('editor', '#daysListContainer .entry-details');
    await page.locator('#tabBtnPeriods').click();
    await shot('week', '#viewWeekly .wt-period-summary');
    await page.locator('#viewWeekly .wt-period-summary').first().click();
    await shot('period-editor', '#viewWeekly .entry-details');
    await page.locator('#tabBtnSettings').click();
    await shot('settings', '#viewSettings .wt-settings-action-grid');
    await shot('thresholds', '#viewSettings .wt-earnings-colors-settings');
    await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt')));
    await page.locator('details:has(#installHint) > summary').click();
    await page.locator('#androidInstallBtn').waitFor();
    await shot('help', 'details:has(#installHint)');
    await page.evaluate(() => showActionsSheet());
    await shot('actions', '.modal-content');
  });
  const cards = await capturePage(browser, html, width, cardSeed(theme), async (page, shot) => {
    await page.locator('#daysListContainer .wt-day-group-head').evaluateAll(nodes => nodes.forEach(node => node.click()));
    await shot('journal-tiers', '#daysListContainer');
    await page.locator('#tabBtnPeriods').click();
    await page.locator('#viewWeekly .wt-period-summary').evaluateAll(nodes => nodes.forEach(node => node.click()));
    await shot('weekly-tiers', '#viewWeekly');
  });
  return new Map([...main, ...cards]);
}
