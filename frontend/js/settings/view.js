"use strict";

function applyTheme() {
  const isDark = tracker.settings.theme === 'dark' ||
    (tracker.settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  $('themeColorMeta').setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  try { localStorage.setItem('work_tracker_theme', tracker.settings.theme); } catch (e) { /* ignore */ }

  $('themeRadioSystem').checked = tracker.settings.theme === 'system';
  $('themeRadioLight').checked = tracker.settings.theme === 'light';
  $('themeRadioDark').checked = tracker.settings.theme === 'dark';
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (tracker.settings.theme === 'system') applyTheme();
});

async function setTheme(theme) {
  tracker.settings.theme = theme;
  applyTheme();
  await persistSettings();
}

/** @param {HTMLInputElement} input @param {string | number} value */
function displayRate(input, value) {
  input.value = String(value);
  input.toggleAttribute('data-long-rate', input.value.length > 7);
}

function renderSettings() {
  const salaryEnabled=tracker.settings.hourlyRateEnabled!==false;
  $('hourlyRateEnabledCheckbox').checked=salaryEnabled;
  $('hourlyRateReveal').hidden=!salaryEnabled;
  displayRate($('hourlyRateInput'), limitRate(tracker.settings.hourlyRate) || '');
  displayRate($('orderPriceInput'), limitRate(tracker.settings.orderPrice) || '');
  $('orderCurrencySelect').value = WT_CURRENCY_SYMBOLS[tracker.settings.currency] ? tracker.settings.currency : 'RUB';
  $('rateCurrencySelect').value = WT_CURRENCY_SYMBOLS[tracker.settings.currency] ? tracker.settings.currency : 'RUB';
  $('salaryPeriodUnitSelect').value=SALARY_UNITS.includes(tracker.settings.salaryPeriodUnit)?tracker.settings.salaryPeriodUnit:'all';
  $('salaryPeriodReveal').hidden=!salaryEnabled;
  $('weekStartSelect').value = tracker.settings.weekStart;
  $('defaultStartInput').value = tracker.settings.defaultStart;
  $('defaultEndInput').value = tracker.settings.defaultEnd;
  $('defaultTrackTimeCheckbox').checked = tracker.settings.defaultTrackTime !== false;
  $('defaultHasOrderCheckbox').checked = tracker.settings.defaultHasOrder;
  $('orderShiftsEnabledCheckbox').checked=tracker.settings.orderShiftsEnabled!==false;
  $('orderShiftsHint').hidden=tracker.settings.orderShiftsEnabled===false;
  wtRenderRarityEditor();
  $('backupReminderSelect').value = String(tracker.settings.backupReminderDays);
  $('autoCleanTrashSelect').value = String(tracker.settings.autoCleanTrashDays);
  setText('trashCountLabel', String(trashEntries().length));

  applyTheme();
  renderStorageStatus();
  renderInstallStatus();
  getStorageMode().then((mode) => {
    setText('storageModeLabel', mode === 'indexeddb' ? 'IndexedDB' : mode === 'localstorage' ? 'localStorage (резервный режим)' : 'недоступно (только память)');
  });
}

async function renderStorageStatus() {
  const persist = await requestPersistentStorage();
  setText('persistStatusLabel', persist.supported
    ? (persist.persisted ? 'разрешено' : 'не разрешено (браузер может очистить данные при нехватке места)')
    : 'не поддерживается этим браузером');

  const estimate = await getStorageEstimate();
  if (estimate && typeof estimate.usage === 'number') {
    const usedMb = (estimate.usage / (1024 * 1024)).toFixed(2);
    const quotaMb = (estimate.quota / (1024 * 1024)).toFixed(0);
    setText('storageEstimateLabel', `${usedMb} МБ из ${quotaMb} МБ`);
  } else {
    setText('storageEstimateLabel', 'недоступно в этом браузере');
  }
}

function renderInstallStatus() {
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  $('installHint').hidden = isStandalone;
  $('installedNote').hidden = !isStandalone;
}

// The browser may replace an unused prompt. Only the latest one is valid.
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  const button = $('androidInstallBtn');
  button.hidden = false;
  button.onclick = () => {
    button.onclick = null;
    button.hidden = true;
    event.prompt();
  };
});

// ---------- Напоминание о бэкапе ----------

function maybeShowBackupReminder() {
  if (!tracker.settings.backupReminderDays) { $('backupBanner').hidden = true; return; }
  const last = tracker.settings.lastBackupAt;
  const daysSince = last ? (Date.now() - last) / 86400000 : Infinity;
  if (daysSince >= tracker.settings.backupReminderDays) {
    setText('backupBannerText', last
      ? `Последний бэкап был ${Math.floor(daysSince)} дн. назад. Рекомендуем сделать новый.`
      : 'Вы ещё ни разу не делали бэкап. Рекомендуем сделать его сейчас.');
    $('backupBanner').hidden = false;
  } else {
    $('backupBanner').hidden = true;
  }
}
