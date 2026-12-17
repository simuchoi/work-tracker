"use strict";

// ---------- PWA: установка ----------

let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const btn = $('androidInstallBtn');
  btn.hidden = false;
  btn.addEventListener('click', async () => {
    btn.hidden = true;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
  }, { once: true });
});

// ---------- Привязка обработчиков ----------

function bindEvents() {
  for(const [id,delta] of [['salaryPrevBtn',-1],['salaryNextBtn',1]])$(id).addEventListener('click',()=>{tracker.salaryOffset+=delta;wtUpdateSalarySummary();});
  wtInstallNavigation();
  wtInstallScreenTabSwipes();
  wtInstallSmoothDetails();
  wtInstallTactileFeedback();
  initSwipeGestures();
  initAggregateSwipeGestures();

  bindEntryForm();
  const useShortcuts = wtFileWasPassed || location.protocol === 'file:';
  $('wtSaveShortcutBtn').addEventListener('click', useShortcuts ? wtSaveThroughShortcuts : exportJson);
  $('undoDeleteBtn').addEventListener('click', undoDelete);
  $('monthFilterSelect').addEventListener('change', () => renderMain());

  $('saveErrorExportBtn').addEventListener('click', exportJson);
  $('backupBannerBtn').addEventListener('click', exportJson);

  if ($('dockExportCsv')) $('dockExportCsv').addEventListener('click', exportCsv);
  $('dockActions').addEventListener('click', event => showActionsSheet(event.currentTarget));

  $('openTrashBtn').addEventListener('click', event => showTrashSheet(event.currentTarget));
  $('saveToFilesBtn').addEventListener('click', exportJson);
  $('exportJsonBtn').addEventListener('click', exportJson);
  $('exportCsvBtn').addEventListener('click', exportCsv);
  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) handleImportFile(file);
    e.target.value = '';
  });
  $('fillMonthBtn').addEventListener('click', event => {
    showConfirm({
      opener: event.currentTarget,
      title: 'Заполнить текущий месяц',
      text: 'Будут добавлены записи на все дни текущего месяца, которых ещё нет в журнале: будни — с рабочим временем по умолчанию, выходные — пустые.',
      confirmLabel: 'Заполнить',
      onConfirm: fillCurrentMonth
    });
  });
  $('addSamplesBtn').addEventListener('click', event => {
    showConfirm({
      opener: event.currentTarget,
      title: 'Добавить примеры',
      text: 'Будут добавлены 3 демонстрационные записи текущего месяца, чтобы посмотреть, как работает журнал.',
      confirmLabel: 'Добавить',
      onConfirm: addSampleData
    });
  });
  $('clearAllBtn').addEventListener('click', handleClearAll);

  $('themeRadioSystem').addEventListener('change', () => setTheme('system'));
  $('themeRadioLight').addEventListener('change', () => setTheme('light'));
  $('themeRadioDark').addEventListener('change', () => setTheme('dark'));

  const rarityTabs=Array.from(document.querySelectorAll('#wtRarityPeriodTabs [data-rarity-unit]'));
  function wtSelectRarityTab(index){
    const button=rarityTabs[index];
    if(!button||tracker.rarityUnit===button.dataset.rarityUnit)return;
    tracker.rarityUnit=button.dataset.rarityUnit;
    wtRenderRarityEditor();
    const fields=$('wtEarningsThresholdFields');
    if(fields && !wtShouldReduceMotion() && fields.animate){
      try{fields.animate([{opacity:.8},{opacity:1}],{duration:155,easing:'ease-out'});}catch(_){}
    }
  }
  bindTabs(rarityTabs, wtSelectRarityTab);
  $('wtWorkScheduleSelect').addEventListener('change',async(e)=>{
    const days=Number(e.target.value);
    if(!validWorkDays(days))return;
    tracker.settings.workDaysPerWeek=days;
    wtRenderRarityEditor();
    await persistSettings();
    renderMain();
  });
  $('wtRarityResetPeriodBtn').addEventListener('click',async()=>{
    if(tracker.rarityUnit==='day')return;
    tracker.settings.salaryRarityThresholds??={};
    tracker.settings.salaryRarityThresholds[tracker.rarityUnit]=null;
    wtRenderRarityEditor();
    await persistSettings();
    renderMain();
  });
  WT_RARITY_FIELD_IDS.forEach((id,index)=>{
    $(id).addEventListener('change',async()=>{
      const input=$(id);
      const raw=input.value.trim();
      const value=Number(raw);
      if(raw===''||!Number.isFinite(value)||value<0){
        wtShowRarityError('Введите неотрицательную сумму. Изменения не сохранены.');
        return;
      }
      if(tracker.rarityUnit==='day'){
        const next=wtEarningsThresholds(tracker.settings);
        next[index]=value;
        if(!wtRarityThresholdsValid(next)){
          wtShowRarityError('Дневные пороги должны строго возрастать. Изменения не сохранены.');
          return;
        }
        tracker.settings.earningsColorThresholds=next;
      }else{
        const next=wtRarityCustomOverrides(tracker.settings, tracker.rarityUnit);
        next[index]=value;
        if(!wtRarityOverridesValid(next)){
          wtShowRarityError('Ручные пороги этого периода должны строго возрастать. Изменения не сохранены.');
          return;
        }
        tracker.settings.salaryRarityThresholds??={};
        // Only the edited tier becomes independent; all other unedited tiers
        // continue tracking daily thresholds, and the other period is untouched.
        tracker.settings.salaryRarityThresholds[tracker.rarityUnit]=next;
      }
      wtRenderRarityEditor();
      await persistSettings();
      renderMain();
    });
  });
  $('weekStartSelect').addEventListener('change', async (e) => { tracker.settings.weekStart = e.target.value; await persistSettings(); wtUpdateSalarySummary(); });
  $('defaultStartInput').addEventListener('change', async (e) => { tracker.settings.defaultStart = e.target.value; await persistSettings(); });
  $('defaultEndInput').addEventListener('change', async (e) => { tracker.settings.defaultEnd = e.target.value; await persistSettings(); });
  $('hourlyRateEnabledCheckbox').addEventListener('change',async(e)=>{
    tracker.settings.hourlyRateEnabled=e.target.checked;
    if(!tracker.settings.hourlyRateEnabled && $('hourlyRateReveal').contains(document.activeElement)) {
      document.activeElement.blur();
    }
    wtSetVisible($('hourlyRateReveal'),tracker.settings.hourlyRateEnabled,{duration:345});
    wtSetVisible($('salaryPeriodReveal'),tracker.settings.hourlyRateEnabled,{duration:345});
    renderMain();
    await persistSettings();
  });
  // During typing only the summary needs updating. Saved entries keep their rates.
  for (const key of ['hourlyRate', 'orderPrice']) {
    const input = $(key + 'Input');
    input.addEventListener('input', () => {
      tracker.settings[key] = parseRateInput(input.value);
      wtUpdateSalarySummary();
    });
    input.addEventListener('change', async () => {
      const rate = parseRateInput(input.value);
      tracker.settings[key] = rate;
      displayRate(input, rate ? String(rate) : input.value);
      await persistSettings();
      renderMain();
    });
  }
  async function updateCompensationCurrency(currency){
    // One shared currency for hours and orders: no hidden exchange conversion.
    tracker.settings.currency=WT_CURRENCY_SYMBOLS[currency]?currency:'RUB';
    $('rateCurrencySelect').value=tracker.settings.currency;
    $('orderCurrencySelect').value=tracker.settings.currency;
    wtRenderRarityEditor();
    await persistSettings();
    renderMain();
  }
  $('rateCurrencySelect').addEventListener('change',e=>updateCompensationCurrency(e.target.value));
  $('orderCurrencySelect').addEventListener('change',e=>updateCompensationCurrency(e.target.value));
  $('salaryPeriodUnitSelect').addEventListener('change',async e=>{
    tracker.settings.salaryPeriodUnit=e.target.value;tracker.salaryOffset=0;
    wtUpdateSalarySummary();
    await persistSettings();
  });
  $('defaultTrackTimeCheckbox').addEventListener('change', async (e) => { tracker.settings.defaultTrackTime = e.target.checked; await persistSettings(); });
  $('defaultHasOrderCheckbox').addEventListener('change', async (e) => { tracker.settings.defaultHasOrder = e.target.checked; await persistSettings(); });
  $('orderShiftsEnabledCheckbox').addEventListener('change',async(e)=>{
    tracker.settings.orderShiftsEnabled=e.target.checked;
    $('orderShiftsHint').hidden=!e.target.checked;
    await persistSettings();
    updateOrderShiftsUi();
    renderMain();
  });
  $('backupReminderSelect').addEventListener('change', async (e) => { tracker.settings.backupReminderDays = Number(e.target.value); await persistSettings(); maybeShowBackupReminder(); });
  $('autoCleanTrashSelect').addEventListener('change', async (e) => { tracker.settings.autoCleanTrashDays = Number(e.target.value); if (await persistSettings()) await autoCleanTrashIfNeeded(); renderSettings(); });
}

// ---------- Инициализация ----------

function renderAll() {
  updateMonthFilterOptions();
  renderMain();
  if (tracker.currentView === 'settings') renderSettings();
}

// ---------- Индикатор сохранения (честно отражает реальный результат) ----------

function setSaveIndicator(state) {
  const errorBanner=$('saveErrorBanner');
  if (wtFileWasPassed) {
    wtSetFileStatus(wtFileSavingIntent ? 'sent' : wtFileDirty ? 'dirty' : 'ok');
    return;
  }
  const el = $('saveIndicator');
  const labels = { saving: 'Загрузка…', ok: 'Сохранено', error: 'Не сохранено' };
  el.className = 'save-pill save-pill-' + state;
  el.textContent = labels[state];
  errorBanner.hidden = state !== 'error';
}

storageEvents.addEventListener('saving', () => setSaveIndicator('saving'));
storageEvents.addEventListener('saved', () => {
  wtMarkFileDirty();
  setSaveIndicator('ok');
});
storageEvents.addEventListener('failed', () => setSaveIndicator('error'));
storageEvents.addEventListener('rollback', () => {
  applyTheme();
  renderAll();
});

function offerRecovery(mirror) {
  showConfirm({
    title: 'Найдена резервная копия',
    text: `В локальном зеркале браузера найдено записей: ${mirror.entries.length}. Восстановить их в основное хранилище?`,
    confirmLabel: 'Восстановить',
    onConfirm: async () => {
      const migrated = mirror.entries.map(migrateEntry);
      if (migrated.some(item => !item)) {
        showToast('Не удалось восстановить повреждённую копию.', 'error');
        return;
      }
      freezeLegacyRates(migrated, tracker.settings);
      if (!await persistEntries(migrated)) return;
      tracker.entries = migrated;
      renderAll();
    }
  });
}

async function init() {
  setSaveIndicator('saving');
  let wtSeed;
  try {
    wtSeed = wtGetSeed();
    if (wtSeed) {
      let source = readBackup(wtSeed, { allowEmpty: true });
      const draft = wtReadDraft();
      if (draft) {
        try {
          source = readBackup(draft.snapshot);
          wtFileDirty = Boolean(draft.dirty);
          wtFileSavingIntent = Boolean(draft.pendingSave);
        } catch {
          showNotice('Черновик повреждён. Загружен исходный JSON.', 'error');
        }
      }
      tracker.entries = source.entries;
      tracker.settings = source.settings ?? defaultSettings();
      wtFileWasPassed = true;
    } else {
      const mirror = await loadInitialData();
      if (!tracker.storageHealthy) {
        showToast('Хранилище данных недоступно в этом браузере (например, режим "Частный доступ"). Данные будут жить только в памяти текущей вкладки — сделайте бэкап вручную после ввода данных.', 'error');
      }
      if (mirror) offerRecovery(mirror);
    }
    applyTheme();
  } catch (error) {
    console.error('Ошибка инициализации', error);
    setSaveIndicator('error');
    $('saveErrorBanner').textContent = 'Не удалось прочитать данные. Проверь файл и открой его заново.';
    $('wtSaveShortcutBtn').disabled = true;
    return;
  }
  rememberCommittedState();
  resetAddForm();
  const mode = await getStorageMode();
  setSaveIndicator(tracker.storageHealthy && mode !== 'memory' ? 'ok' : 'error');
  if ((location.protocol === 'file:' || mode !== 'indexeddb') && !wtSeed) {
    $('localFileBanner').hidden = false;
    const notes = [];
    if (location.protocol === 'file:') notes.push('Локальный HTML: данные могут исчезнуть при смене способа открытия файла или очистке браузера.');
    if (mode === 'localstorage') notes.push('Используется запасное локальное хранилище.');
    if (mode === 'memory') notes.push('Хранилище недоступно: записи не переживут закрытие страницы.');
    notes.push('Для сохранения в файл нажми «Сохранить».');
    setText('localFileBannerText', notes.join(' '));
  }
  // Legacy entries have no financial snapshot. Freeze their currently configured
  // compensation once, without changing dates, time, or order counts.
  const legacy = freezeLegacyRates(tracker.entries, tracker.settings);
  if (legacy.length) {
    if (wtFileWasPassed) wtMarkFileDirty();
    else await persistEntries(legacy);
  }
  bindEvents();
  renderAll();
  document.dispatchEvent(new Event('wt:sections-ready'));
  maybeShowBackupReminder();
  await autoCleanTrashIfNeeded();
  wtFileInitialized=true;
  wtMotionReady=true;
  if (wtFileWasPassed) {
    wtSetFileStatus(wtFileSavingIntent ? 'sent' : wtFileDirty ? 'dirty' : 'ok');
    wtRememberDraft();
  } else {
    wtSetFileStatus('dirty');
  }
}

// Work Tracker 6.39 — «Добавить» remains in its original form row.
// No scroll/resize listener moves this button over journal entries.

document.addEventListener('visibilitychange',()=>{if(!document.hidden && document.getElementById('newDate'))updateNewDateLabel();});
window.addEventListener('focus',()=>{if(document.getElementById('newDate'))updateNewDateLabel();});
function wtRefreshTodayAtMidnight(){
  const now=new Date();
  const next=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1,0,0,1);
  setTimeout(()=>{if(document.getElementById('newDate'))updateNewDateLabel();wtRefreshTodayAtMidnight();},next-now);
}
document.addEventListener('DOMContentLoaded',()=>{init();wtRefreshTodayAtMidnight();});
