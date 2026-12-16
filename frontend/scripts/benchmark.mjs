import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';

const root = new URL('../', import.meta.url);
const templatePath = '../iphone/Work_Tracker_TEMPLATE.txt';
const [revision, ...sizes] = process.argv.slice(2);
const counts = sizes.length ? sizes.map(Number) : [100, 1000, 5000, 10000];
if (!counts.every(n => Number.isInteger(n) && n > 0 && n <= 10000)) throw Error('Expected 1–10000 entries');
const template = revision && revision !== 'current'
  ? execFileSync('git', ['show', '--end-of-options', revision + ':iphone/Work_Tracker_TEMPLATE.txt'],
    { cwd: fileURLToPath(root), encoding: 'utf8' })
  : await readFile(new URL(templatePath, root), 'utf8');

function fixture(count) {
  const entries = Array.from({ length: count }, (_, i) => ({
    id: 'shift-' + i, date: new Date(Date.UTC(2026, 2, 15 - i)).toISOString().slice(0, 10),
    start: '08:00', end: '16:00', hasOrder: true, orderCount: 1 + i % 8,
    compensation: { hourlyRate: 250, orderPrice: 40, currency: 'RUB', orderShiftsEnabled: false }
  }));
  return Buffer.from(JSON.stringify({ settings: { theme: 'light', hourlyRate: 250 }, entries })).toString('base64');
}

// Run inside WebKit. Include synchronous style and layout, exclude animation delays.
async function measure(count) {
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const result = { count, version: document.querySelector('.version-mark').textContent };
  const layout = () => document.body.offsetHeight;
  const time = async (name, action) => {
    await frame();
    const start = performance.now();
    await action();
    layout();
    result[name] = Math.round(performance.now() - start);
  };
  await frame();
  await frame();
  await frame();
  if (tracker.entries.length !== count || !wtFileInitialized) throw Error('Incomplete fixture');
  const journal = $('daysListContainer');
  const weekly = $('weeklyListContainer');
  result.startMs = Math.round(window.benchmarkReady);
  result.nodes = document.getElementsByTagName('*').length;
  result.rows = journal.childElementCount;
  const firstWeek = weekly.firstElementChild;
  await time('periodsMs', () => switchView('periods'));
  result.rebuiltWeeks = !firstWeek?.isConnected;
  await time('settingsMs', () => switchView('settings'));
  await time('journalMs', () => switchView('main'));
  await time('revisitMs', () => switchView('periods'));
  switchView('main');
  layout();
  const summary = journal.querySelector('.entry-summary');
  await time('openMs', () => summary.click());
  const other = journal.children[1];
  await time('editMs', () => handleFieldChange('shift-0', 'notes', 'Edited'));
  if (!journal.textContent.includes('Edited') || (other && !other.isConnected)) throw Error('Unexpected edit');
  result.editedRows = journal.childElementCount;
  await time('refreshMs', () => renderMain());
  const gaps = [];
  let previous = await frame();
  for (let i = 1; i <= 16; i++) {
    window.scrollTo(0, i * 320);
    const now = await frame();
    gaps.push(Math.round(now - previous));
    previous = now;
  }
  result.scrollMedianMs = gaps.sort((a, b) => a - b)[7];
  result.scrollMaxMs = gaps.at(-1);
  result.endNodes = document.getElementsByTagName('*').length;
  return result;
}

const browser = await webkit.launch();
try {
  for (const count of counts) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce'
    });
    try {
      const errors = [];
      page.on('pageerror', error => errors.push(error));
      await page.clock.setFixedTime(new Date('2026-03-15T12:00:00Z'));
      await page.addInitScript(() => document.addEventListener('wt:sections-ready', () => {
        void document.body.offsetHeight;
        window.benchmarkReady = performance.now();
      }, { once: true }));
      const body = template.replace('WT_SEED_BASE64_REPLACE_ME', fixture(count));
      await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body }));
      await page.goto('https://tracker.test/', { timeout: 180000 });
      await page.waitForFunction(() => window.benchmarkReady, null, { timeout: 180000 });
      const result = await page.evaluate(measure, count);
      if (errors.length) throw errors[0];
      console.log(JSON.stringify(result));
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
