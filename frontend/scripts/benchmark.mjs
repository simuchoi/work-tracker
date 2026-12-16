import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';

const root = new URL('../', import.meta.url);
const templatePath = '../iphone/Work_Tracker_TEMPLATE.txt';
const [revision, ...args] = process.argv.slice(2);
// --deep samples 3,000 rows. --full continues to the end of each list.
// --repeat loads the entire all-time report before measuring scroll and edits.
const repeat = args[0] === '--repeat';
const full = repeat || args[0] === '--full';
const deep = full || args[0] === '--deep';
const sizes = deep ? args.slice(1) : args;
const counts = sizes.length ? sizes.map(Number) : deep ? [10000] : [100, 1000, 5000, 10000];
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

// Scroll one loaded page at a time, waiting for the real intersection observer.
async function measureDepth({ count, view, full, repeat }) {
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  await frame();
  await frame();
  await frame();
  const report = view === 'alltime';
  if (report) {
    switchView('periods');
    switchPeriod('alltime');
    $('allTimeListContainer').querySelector('.wt-period-summary').click();
  }
  const currentList = () => report
    ? $('allTimeListContainer').querySelector('.wt-period-days-inner')
    : $('daysListContainer');
  const list = currentList();
  const result = { version: document.querySelector('.version-mark').textContent, view, count, samples: [] };
  const start = performance.now();
  const depth = full ? count : Math.min(count, 3000);
  for (;;) {
    const size = list.childElementCount;
    if (size === 60 || size % 600 === 0 || size >= depth) {
      result.samples.push({ size, elements: list.getElementsByTagName('*').length,
        ms: Math.round(performance.now() - start) });
    }
    if (size >= depth) break;
    list.lastElementChild.scrollIntoView({ block: 'center', behavior: 'instant' });
    const deadline = performance.now() + 10000;
    while (list.childElementCount === size) {
      if (performance.now() > deadline) throw Error('Loading stalled at ' + size);
      await frame();
    }
  }
  const index = Math.max(0, depth - 10);
  if (repeat) {
    result.passes = [];
    result.edits = [];
    const scroll = async direction => {
      const rows = currentList();
      const top = window.scrollY + rows.getBoundingClientRect().top;
      const bottom = Math.max(top, top + rows.offsetHeight - innerHeight);
      const [from, to] = direction === 'down' ? [top, bottom] : [bottom, top];
      window.scrollTo({ top: from, behavior: 'instant' });
      let previous = await frame();
      const started = previous;
      const gaps = [];
      for (let step = 1; step <= 60; step++) {
        window.scrollTo({ top: from + (to - from) * step / 60, behavior: 'instant' });
        const now = await frame();
        gaps.push(now - previous);
        previous = now;
      }
      gaps.sort((a, b) => a - b);
      result.passes.push({ direction, ms: Math.round(previous - started),
        medianFrameMs: Math.round((gaps[29] + gaps[30]) / 2),
        p95FrameMs: Math.round(gaps[56]), maxFrameMs: Math.round(gaps.at(-1)) });
    };
    const edit = async (name, value) => {
      const field = () => currentList().children[index]?.querySelector(`[data-field="${name}"]`);
      const before = field();
      before.scrollIntoView({ block: 'center', behavior: 'instant' });
      before.focus({ preventScroll: true });
      await frame();
      const focusedBefore = document.activeElement === before;
      const top = before.getBoundingClientRect().top;
      const scrollY = window.scrollY;
      const start = performance.now();
      await handleFieldChange(before.dataset.id, name, value);
      const updated = field();
      if (updated?.value !== String(value)) throw Error('Missing ' + name + ' change');
      const displacement = updated.getBoundingClientRect().top - top;
      const ms = Math.round(performance.now() - start);
      await frame();
      await frame();
      result.edits.push({ field: name, ms, focusedBefore,
        focusedAfter: document.activeElement === field(), shiftPx: Math.round(displacement),
        settledShiftPx: Math.round(field().getBoundingClientRect().top - top),
        scrollShiftPx: Math.round(window.scrollY - scrollY) });
      if (currentList().childElementCount !== depth) throw Error('Loaded report depth changed');
    };
    result.editIndex = index;
    for (let pass = 0; pass < 2; pass++) {
      await scroll('down');
      const row = currentList().children[index];
      const summary = row.querySelector('.entry-summary');
      if (summary.getAttribute('aria-expanded') !== 'true') summary.click();
      await frame();
      await edit('start', pass === 0 ? '08:30' : '08:00');
      await edit('orderCount', 9 + pass);
      await scroll('up');
    }
    return result;
  }
  const target = () => list.children[index];
  target().scrollIntoView({ block: 'center', behavior: 'instant' });
  await frame();
  await frame();
  target().querySelector('.entry-summary').click();
  const field = () => target().querySelector('[data-field="notes"]');
  field().scrollIntoView({ block: 'center', behavior: 'instant' });
  await frame();
  await frame();
  const top = () => field().getBoundingClientRect().top;
  const before = top();
  const edit = performance.now();
  const note = 'Long note '.repeat(12);
  await handleFieldChange('shift-' + index, 'notes', note);
  if (field().value !== note) throw Error('Missing change');
  result.editShift = Math.round(top() - before);
  result.editMs = Math.round(performance.now() - edit);
  await frame();
  const edited = top();
  const back = performance.now();
  switchView('settings');
  await frame();
  switchView(report ? 'periods' : 'main');
  await frame();
  await frame();
  result.returnShift = Math.round(top() - edited);
  result.roundTripMs = Math.round(performance.now() - back);
  result.finalElements = list.getElementsByTagName('*').length;
  list.firstElementChild.scrollIntoView({ block: 'center', behavior: 'instant' });
  await frame();
  await frame();
  if (!list.querySelector('.entry-summary').querySelector('.entry-summary-metrics')) throw Error('First row missing');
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
      for (const view of repeat ? ['alltime'] : deep ? ['main', 'alltime'] : [null]) {
        const result = view ? await page.evaluate(measureDepth, { count, view, full, repeat }) : await page.evaluate(measure, count);
        if (errors.length) throw errors[0];
        console.log(JSON.stringify(result));
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
