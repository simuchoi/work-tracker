import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { webkit } from 'playwright';

export const root = new URL('../../', import.meta.url);
const template = await readFile(new URL('../iphone/Work_Tracker_TEMPLATE.txt', root), 'utf8');

export function standaloneHtml(seed) {
  if (seed === undefined) return template;
  return template.replace('WT_SEED_BASE64_REPLACE_ME', Buffer.from(JSON.stringify(seed)).toString('base64'));
}

let browser;
before(async () => { browser = await webkit.launch(); });
after(async () => { await browser?.close(); });

export async function openApp(t, { fallback = false, seed, standalone = false } = {}) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce'
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  let address = 'https://tracker.test/index.html';
  let directory;
  t.after(async () => {
    await page.close();
    if (directory) await rm(directory, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });
  if (fallback) await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }));
  if (standalone) {
    directory = await mkdtemp(join(tmpdir(), 'wt-test-'));
    const file = join(directory, 'Work_Tracker_RUN.html');
    await writeFile(file, standaloneHtml(seed));
    address = pathToFileURL(file).href;
    await page.context().setOffline(true);
  } else {
    await page.route('https://tracker.test/**', route => {
      const file = new URL(route.request().url()).pathname.slice(1);
      return route.fulfill({ path: fileURLToPath(new URL(file, root)) });
    });
  }
  await page.goto(address);
  await page.waitForFunction(() => wtFileInitialized || $('wtSaveShortcutBtn').disabled);
  return page;
}

export async function reload(page) {
  await page.reload();
  await page.waitForFunction(() => wtFileInitialized);
}

export async function snapshot(page) {
  return page.evaluate(() => {
    const { entries, settings, trash } = wtMakeSnapshot();
    return { entries, settings, trash };
  });
}

export async function dragSummary(page, row, distance) {
  const summary = row.locator(':scope > .day-card > .entry-summary, :scope > .undo-copy');
  await summary.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const rect = await summary.boundingBox();
  const x = rect.x + rect.width * .75;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - distance, y, { steps: 5 });
}
