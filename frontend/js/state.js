"use strict";

const tracker = {
  /** @type {WorkEntry[]} */
  entries: [],
  settings: defaultSettings(),
  currentView: 'main',
  currentPeriod: 'weekly',
  salaryOffset: 0,
  rarityUnit: /** @type {Exclude<SalaryUnit, 'all'>} */ ('day'),
  expandedEntries: /** @type {Set<string>} */ (new Set()),
  expandedDays: /** @type {Set<string>} */ (new Set()),
  expandedPeriods: /** @type {Set<string>} */ (new Set()),
  renderRevision: 0,
  settingsRevision: 0,
  storageHealthy: true
};

function activeEntries() {
  return tracker.entries.filter((e) => !e.deletedAt);
}

function trashEntries() {
  return tracker.entries.filter((e) => e.deletedAt);
}

let wtFileWasPassed = false;
