import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');
// Keep page order. Storage tests supply their own database adapter.
async function loadRules(context, extra = []) {
  for (const [, file] of html.matchAll(/<script src="(js\/[^"]+\.js)">/g)) {
    if (!file.startsWith('js/domain/') && !extra.includes(file)) continue;
    runInContext(await readFile(new URL(file, root), 'utf8'), context, { filename: file });
  }
}

const rules = createContext({});
await loadRules(rules);

const night = { id: 'one', date: '2020-12-31', start: '22:30', end: '02:30' };
const next = { id: 'two', date: '2021-01-01', start: '02:30', end: '04:00' };

test('Night shifts, touching intervals, edits and trash', () => {
  const overlap = { ...next, start: '02:29' };
  assert.equal(rules.getMinutesWorked(night.start, night.end), 240);
  assert.equal(rules.wtTimeConflict([night], next), null);
  assert.equal(rules.wtTimeConflict([night], overlap).other.id, night.id);
  assert.equal(rules.wtTimeConflict([night], night, night.id), null);
  assert.equal(rules.wtTimeConflict([{ ...night, deletedAt: 1 }], overlap), null);
  assert.equal(rules.wtNextShiftSuggestion([night], night.date).available, false);
  assert.equal(rules.wtNextShiftSuggestion([next], next.date).start, next.end);
  assert.equal(rules.shiftTime('00:15', -1), '23:45');
  assert.equal(rules.shiftTime('', 1, '23:45'), '00:15');
});

test('Frozen hourly and per-order rates, rounding and per-shift billing', () => {
  const settings = { ...rules.defaultSettings(), hourlyRate: 100, orderPrice: 75 };
  const entry = { ...night, orderCount: 2, orderShiftCount: 3 };
  const terms = rules.wtCompensationSnapshot(settings);
  settings.hourlyRate = 999;
  assert.equal(rules.entryMetrics(entry, terms).earnings, 850);
  assert.equal(rules.entryMetrics(entry, { ...terms, orderShiftsEnabled: false }).earnings, 550);
  assert.equal(rules.parseRateInput('12,346'), 12.35);
  assert.equal(rules.parseRateInput('-1'), 0);
  assert.equal(rules.parseRateInput('10000001'), 10000000);
});

test('ISO weeks and deletion target the same entries at a year boundary', () => {
  const rows = [night, next, { ...next, deletedAt: 10 }];
  const weeks = rules.aggregate(rows, 'week', rules.defaultSettings());
  assert.equal(weeks.length, 1);
  assert.equal(weeks[0].key, '2020-W53');
  assert.equal(weeks[0].minutes, 330);
  assert.deepEqual(rows.map(row => rules.wtAggregateMatches(row, 'week', weeks[0].key)), [true, true, false]);
  assert.equal(rules.aggregate(rows, 'year', rules.defaultSettings()).length, 2);
  assert.equal(rules.aggregate(rows, 'all', rules.defaultSettings())[0].earningEntries.length, 2);
});

test('Salary weeks follow preferences and months handle leap days', () => {
  const settings = { ...rules.defaultSettings(), salaryPeriodUnit: 'week' };
  const sunday = new Date(2024, 2, 31);
  assert.equal(rules.salaryPeriod(settings, 0, sunday).from, '2024-03-25');
  settings.weekStart = 'sun';
  assert.equal(rules.salaryPeriod(settings, 0, sunday).to, '2024-04-06');
  settings.salaryPeriodUnit = 'month';
  assert.equal(rules.salaryPeriod(settings, -1, sunday).to, '2024-02-29');
});

test('Manual thresholds survive schedule changes without sharing settings', () => {
  const settings = rules.defaultSettings();
  settings.salaryRarityThresholds.week = [null, 10000, null, null, null];
  settings.workDaysPerWeek = 6;
  const limits = rules.wtSalaryRarityThresholds(settings, 'week');
  assert.equal(limits[0], 9999);
  assert.equal(limits[1], 10000);
  assert.equal(limits[2], 48000);
  assert.equal(rules.wtEarningsTierWithThresholds(10000, limits), 'blue');
  settings.earningsColorThresholds[0] = 100;
  const fresh = rules.defaultSettings();
  assert.equal(fresh.earningsColorThresholds[0], 4000);
  assert.equal(fresh.salaryRarityThresholds.week, null);
});

test('Money stays grouped by currency, with no cross-currency salary tier', () => {
  const settings = { ...rules.defaultSettings(), hourlyRate: 100, orderPrice: 10 };
  const foreign = { ...next, orderCount: 2, orderShiftCount: 3,
    compensation: { ...rules.wtCompensationSnapshot(settings), currency: 'EUR' } };
  const totals = rules.entryTotals([night, foreign, { ...next, orderCount: 1 }], settings);
  assert.deepEqual(Object.fromEntries(totals.money), { RUB: 560, EUR: 210 });
  assert.equal(totals.orderDays, 1);
  assert.equal(totals.orderShifts, 7);
  assert.equal(totals.workMonths, 2);
  assert.equal(rules.salaryRarity(totals, 'all', settings).reason, 'currency');
  const same = rules.entryTotals([night], settings);
  assert.equal(rules.salaryRarity(same, 'week', settings).tier, 'gray');
  assert.equal(rules.salaryRarity(rules.entryTotals([], settings), 'day', settings).tier, null);
});

async function openStore(mirrorSave = () => {}) {
  const context = createContext({
    EventTarget, Event, structuredClone, console: { error() {} },
    writeChanges: async () => {},
    getStorageMode: async () => 'indexeddb',
    mirrorSave
  });
  await loadRules(context, ['js/state.js', 'js/storage/backup.js', 'js/storage/store.js']);
  const store = runInContext('tracker', context);
  return { context, store };
}

test('Storage imports, commits and rolls back without a document or UI callbacks', async () => {
  const events = [];
  let mirror;
  const { context, store } = await openStore(entries => { mirror = structuredClone(entries); });
  const channel = runInContext('storageEvents', context);
  for (const name of ['saving', 'saved', 'rollback', 'failed']) {
    channel.addEventListener(name, () => events.push(name));
  }
  const backup = context.readBackup({ entries: [night], settings: { hourlyRate: 42 } });
  assert.equal(await context.storeBackup(backup, true), true);
  assert.equal(mirror[0].compensation.hourlyRate, 42);
  store.entries[0].notes = 'committed';
  await context.persistEntry(store.entries[0]);
  context.writeChanges = async () => { throw Error('quota'); };
  store.entries[0].notes = 'rejected';
  assert.equal(await context.persistEntry(store.entries[0]), false);
  assert.equal(store.entries[0].notes, 'committed');
  assert.equal(mirror[0].notes, 'committed');
  assert.equal(store.storageHealthy, false);
  assert.deepEqual(events, ['saved', 'saving', 'saved', 'saving', 'rollback', 'failed']);
});

test('Legacy thresholds migrate at display time without weakening backup validation', async () => {
  const { context } = await openStore();
  const values = [1000, 3000, 7000, 11000];
  const { settings } = context.readBackup({ entries: [night], settings: { earningsColorThresholds: values } });
  assert.deepEqual([...context.wtEarningsThresholds(settings)], [...values, 13000]);
  assert.deepEqual([...settings.earningsColorThresholds], values);
  for (const invalid of [[1000, 3000, 3000, 11000], ['1000', 3000, 7000, 11000]]) {
    assert.throws(() => context.readBackup({ entries: [night], settings: { earningsColorThresholds: invalid } }),
      /earningsColorThresholds/);
  }
});

test('Disabled orders retain their draft and legacy shift flag through export', async () => {
  const { context, store } = await openStore();
  const source = [{ id: 'draft', date: night.date, hasOrder: false, orderDraftCount: 7, hasOrderShifts: true }];
  await context.storeBackup(context.readBackup(source), true);
  const snapshot = JSON.parse(JSON.stringify(context.wtMakeSnapshot()));
  const [entry] = context.readBackup(snapshot).entries;
  assert.equal(entry.orderDraftCount, 7);
  assert.equal(entry.orderShiftCount, 1);
  assert.equal(entry.hasOrderShifts, true);
  assert.equal(entry.hasOrder, false);
  assert.equal(context.entryMetrics(entry, { ...store.settings, orderPrice: 100 }).orders, 0);
});

test('Merging explicit revisions preserves equal timestamps and imports newer tombstones once', async () => {
  const { context, store } = await openStore();
  const original = { ...night, updatedAt: 10, notes: 'local' };
  await context.storeBackup(context.readBackup([original]), true);
  const equal = context.readBackup([{ ...original, notes: 'incoming' }]);
  assert.equal(await context.storeBackup(equal, false), false);
  assert.equal(store.entries[0].notes, 'local');
  const removed = context.readBackup({ entries: [{ ...original, updatedAt: 11 }], trash: [night.id] });
  assert.equal(await context.storeBackup(removed, false), true);
  assert.equal(await context.storeBackup(removed, false), false);
  assert.equal(store.entries.length, 1);
  assert.equal(store.entries[0].deletedAt, 11);
  assert.equal(context.activeEntries().length, 0);
});

test('A queued edit snapshots its own value even when the previous write fails', async () => {
  const { context, store } = await openStore();
  await context.storeBackup(context.readBackup([night]), true);
  const writes = [];
  context.writeChanges = async ({ items }) => {
    writes.push(items[0].notes);
    if (writes.length === 1) throw Error('quota');
  };
  const entry = store.entries[0];
  entry.notes = 'first';
  const first = context.persistEntry(entry);
  entry.notes = 'second';
  const second = context.persistEntry(entry);
  assert.deepEqual(await Promise.all([first, second]), [false, true]);
  assert.deepEqual(writes, ['first', 'second']);
  assert.equal(store.entries[0].notes, 'second');
  assert.equal(store.storageHealthy, true);
});
