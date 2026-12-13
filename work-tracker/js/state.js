"use strict";

const tracker = {
  /** @type {WorkEntry[]} */
  entries: [],
  settings: defaultSettings(),
  currentView: 'main',
  currentPeriod: 'weekly',
  salaryOffset: 0,
  rarityUnit: 'day',
  expandedEntries: new Set(),
  expandedDays: new Set(),
  expandedPeriods: new Set(),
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
