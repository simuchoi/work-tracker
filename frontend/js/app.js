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


// Work Tracker 2.9: delegated, scroll-safe touch / mouse / keyboard press feedback.
// Delegation also covers buttons introduced later by journal renders, action sheets and trash dialogs.
function wtEnsurePressLabel(button) {
  if (!button || button.tagName !== 'BUTTON' || button.querySelector('.wt-press-label')) return;
  const nodes=Array.from(button.childNodes);
  const meaningful=nodes.filter(node=>node.nodeType===1 || (node.nodeType===3 && node.textContent.trim()));
  // Never rebuild the content of buttons with icons/inputs or complex subtrees.
  if (meaningful.length!==1 || meaningful[0].nodeType!==3) return;
  const span=document.createElement('span');
  span.className='wt-press-label';
  span.textContent=meaningful[0].textContent.trim();
  button.replaceChild(span,meaningful[0]);
}

function wtPrepareButtons(root=document){
  root.querySelectorAll('button').forEach(wtEnsurePressLabel);
}

function wtInstallTactileFeedback(){
  wtPrepareButtons();
  const selector='button, .inline-toggle-row>label, .entry-edit-switches>label, .settings-switch-row, .settings-toggle-row, .wt-theme-choice, .date-stepper-center, .entry-summary';
  let active=null;
  const pick=target=>target instanceof Element?target.closest(selector):null;
  function setPressed(el, pressed){
    if(!el)return;
    el.classList.toggle('wt-pressed',pressed);
    if(el.matches('.entry-summary')){
      const row=el.closest('.wt-full-card-swipe');
      row?.classList.toggle('wt-card-pressed',pressed);
    }
  }
  function clear(immediate=false){
    if(active?.el){
      const el=active.el;
      const held=performance.now()-active.since;
      const delay=immediate?0:Math.max(0,75-held);
      if(el._wtReleaseTimer)clearTimeout(el._wtReleaseTimer);
      if(delay)el._wtReleaseTimer=setTimeout(()=>{
        setPressed(el,false);el._wtReleaseTimer=null;
      },delay);
      else setPressed(el,false);
    }
    active=null;
  }
  document.addEventListener('pointerdown',e=>{
    clear(true);
    if(!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;
    const el=pick(e.target);
    if(!el||el.matches('.segment-btn,:disabled,[aria-disabled="true"]'))return;
    if(el._wtReleaseTimer){clearTimeout(el._wtReleaseTimer);el._wtReleaseTimer=null;}
    active={el,id:e.pointerId,x:e.clientX,y:e.clientY,since:performance.now()};
    setPressed(el,true);
  },{capture:true,passive:true});
  document.addEventListener('pointermove',e=>{
    if(active?.id!==e.pointerId)return;
    const dx=e.clientX-active.x,dy=e.clientY-active.y;
    if(dx*dx+dy*dy>100)clear(true);
  },{capture:true,passive:true});
  document.addEventListener('pointerup',e=>{
    if(active?.id===e.pointerId)clear();
  },{capture:true,passive:true});
  for(const name of ['pointercancel','lostpointercapture']){
    document.addEventListener(name,e=>{
      if(active?.id===e.pointerId)clear(true);
    },{capture:true,passive:true});
  }
  document.addEventListener('keydown',e=>{
    if(e.repeat||!['Enter',' '].includes(e.key))return;
    const el=pick(document.activeElement);
    if(el&&!el.matches('.segment-btn,:disabled,[aria-disabled="true"]')){setPressed(el,true);}
  });
  document.addEventListener('keyup',e=>{
    if(!['Enter',' '].includes(e.key))return;
    setPressed(pick(document.activeElement),false);
  });
  window.addEventListener('blur',()=>{
    clear(true);
    document.querySelectorAll('.wt-pressed').forEach(el=>setPressed(el,false));
  });
  // Inputs keep their native editing and selection mechanics.
  document.addEventListener('change',e=>{
    const el=e.target;
    if(el instanceof Element && el.matches('input[type="time"],input[type="number"]'))wtAnimateValue(el);
  },{passive:true});
}

function bindEvents() {
  for(const [id,delta] of [['salaryPrevBtn',-1],['salaryNextBtn',1]])$(id).addEventListener('click',()=>{tracker.salaryOffset+=delta;wtUpdateSalarySummary();});
  wtInstallNavigation();
  wtInstallScreenTabSwipes();
  wtInstallSmoothDetails();
  wtInstallTactileFeedback();
  initSwipeGestures();
  initAggregateSwipeGestures();

  $('newHasOrder').addEventListener('change', updateOrderToggleUi);
  $('newOrderShiftCount').addEventListener('change',()=>{
    const el=$('newOrderShiftCount');
    el.value=String(Math.max(1,Math.floor(Number(el.value)||1)));
    syncValue(el);
  });
  $('shiftMinusBtn').addEventListener('click',()=>adjustOrderShifts(-1));
  $('shiftPlusBtn').addEventListener('click',()=>adjustOrderShifts(1));
  // A quantity edit is not a switch click: never turn Orders off on a
  // temporary empty/zero value while typing. Normalize on commit instead.
  $('newOrderCount').addEventListener('change',()=>{
    const input=$('newOrderCount');
    input.value=String(Math.max(1,Math.floor(Number(input.value)||1)));
    syncValue(input);
  });
  $('newTrackTime').addEventListener('change', updateNewTimeUi);
  $('newDate').addEventListener('change',()=>{wtClearAddConfirmation();updateNewDateLabel();wtAutofillNextShiftForDate();wtUpdateSalarySummary();});
  $('datePrevBtn').addEventListener('click',()=>{wtClearAddConfirmation();shiftNewDate(-1);});
  $('dateNextBtn').addEventListener('click',()=>{wtClearAddConfirmation();shiftNewDate(1);});
  document.querySelectorAll('[data-new-time]').forEach(btn => {
    btn.setAttribute('aria-label', btn.getAttribute('aria-label') + ' на ' + TIME_STEP + ' минут');
    btn.addEventListener('click', () => adjustNewTime(btn.dataset.newTime, Number(btn.dataset.timeDirection)));
  });
  $('qtyMinusBtn').addEventListener('click', () => adjustQty(-1));
  $('qtyPlusBtn').addEventListener('click', () => adjustQty(1));
  $('addEntryBtn').addEventListener('click', handleAddEntry);
  const useShortcuts = wtFileWasPassed || location.protocol === 'file:';
  $('wtSaveShortcutBtn').addEventListener('click', useShortcuts ? wtSaveThroughShortcuts : exportJson);
  $('undoDeleteBtn').addEventListener('click', async()=>{
    const ids=pendingUndoIds;
    hideUndoDelete();
    const selected=ids.map(id=>tracker.entries.find(e=>e.id===id)).filter(Boolean);
    if(!selected.length)return;
    const now=Date.now();
    selected.forEach(entry=>{entry.deletedAt=null;entry.updatedAt=now;});
    await persistEntries(selected);
    updateMonthFilterOptions();renderMain(...selected.map(entry => entry.date));
  });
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

function adjustNewTime(id,delta) {
  const input=$(id);
  if(!input || input.disabled)return;
  const prev=input.value;
  input.value=shiftTime(input.value,delta,id==='newStart'?tracker.settings.defaultStart:tracker.settings.defaultEnd);
  if(input.value!==prev)wtAnimateValue(input);
}

async function adjustEntryTime(id,field,delta){
  const entry=tracker.entries.find(e=>e.id===id&&!e.deletedAt);
  if(!entry || (field!=='start'&&field!=='end'))return;
  const fallback=field==='start'?tracker.settings.defaultStart:tracker.settings.defaultEnd;
  const next=shiftTime(entry[field],delta,fallback);
  await handleFieldChange(id,field,next);
}

function adjustQty(delta) {
  const input = $('newOrderCount');
  const prev=input.value;
  // Minimum one order; only the dedicated switch disables the mode.
  let val = Math.max(1, (Number(input.value) || 1) + delta);
  input.value = val;
  updateOrderToggleUi();
  if(input.value!==prev){
    if(document.activeElement===input)input.blur();
    wtAnimateValue(input);
  }
}

async function setTheme(theme) {
  tracker.settings.theme = theme;
  applyTheme();
  await persistSettings();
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
