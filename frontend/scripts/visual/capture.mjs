import { Buffer } from 'node:buffer';

const marker = 'WT_SEED_BASE64_REPLACE_ME';

async function openTracker(page, html, theme) {
  page.setDefaultTimeout(6000);
  await page.clock.setFixedTime(new Date('2026-03-15T12:00:00Z'));
  const seed = {
    settings: { theme, orderShiftsEnabled: true },
    entries: [{ id: 'one', date: '2026-03-15', start: '08:15', end: '16:30',
      hasOrder: true, orderCount: 12, orderShiftCount: 2 }]
  };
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

export async function capture(browser, html, width, theme) {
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
    await root.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const pixels = await root.screenshot({ animations: 'disabled', caret: 'hide' });
    results.set(name, { pixels, ...await root.evaluate(measure) });
  }
  try {
    await openTracker(page, html, theme);
    await shot('journal', '.new-entry-card');
    await shot('summary', '#summaryGrid');
    await page.locator('#datePrevBtn').click();
    // Exercise the gold surface independently of configurable earnings thresholds.
    await page.locator('.date-field-new .date-stepper').evaluate(el => { el.dataset.dayTier = 'mythic'; });
    await shot('previous-day', '.date-field-new .date-stepper');
    await page.locator('#dateNextBtn').click();
    await shot('history', '#daysListContainer');
    await page.locator('#daysListContainer .entry-summary').first().click();
    await page.locator('#daysListContainer .wt-card-pressed').waitFor({ state: 'detached' });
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
    if (errors.length) throw Error(errors.join('\n'));
    return results;
  } finally {
    await page.context().close();
  }
}
