"use strict";

function bindSettingsControls() {
  for (const theme of ['System', 'Light', 'Dark']) {
    $('themeRadio' + theme).addEventListener('change', () => setTheme(theme.toLowerCase()));
  }
  for (const key of ['defaultStart', 'defaultEnd']) {
    $(key + 'Input').addEventListener('change', event => {
      tracker.settings[key] = event.target.value;
      return persistSettings();
    });
  }
  for (const key of ['defaultTrackTime', 'defaultHasOrder']) {
    $(key + 'Checkbox').addEventListener('change', event => {
      tracker.settings[key] = event.target.checked;
      return persistSettings();
    });
  }
  $('weekStartSelect').addEventListener('change', async event => {
    tracker.settings.weekStart = event.target.value;
    await persistSettings();
    wtUpdateSalarySummary();
  });
  $('hourlyRateEnabledCheckbox').addEventListener('change', async event => {
    const enabled = event.target.checked;
    tracker.settings.hourlyRateEnabled = enabled;
    if (!enabled && $('hourlyRateReveal').contains(document.activeElement)) document.activeElement.blur();
    wtSetVisible($('hourlyRateReveal'), enabled);
    wtSetVisible($('salaryPeriodReveal'), enabled);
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
      if (rate) input.value = String(rate);
      await persistSettings();
      renderMain();
    });
  }
  async function changeCurrency(event) {
    // Hours and orders share a currency without converting saved amounts.
    const currency = event.target.value;
    tracker.settings.currency = WT_CURRENCY_SYMBOLS[currency] ? currency : 'RUB';
    $('rateCurrencySelect').value = tracker.settings.currency;
    $('orderCurrencySelect').value = tracker.settings.currency;
    wtRenderRarityEditor();
    await persistSettings();
    renderMain();
  }
  $('rateCurrencySelect').addEventListener('change', changeCurrency);
  $('orderCurrencySelect').addEventListener('change', changeCurrency);
  $('salaryPeriodUnitSelect').addEventListener('change', async event => {
    tracker.settings.salaryPeriodUnit = event.target.value;
    tracker.salaryOffset = 0;
    wtUpdateSalarySummary();
    await persistSettings();
  });
  $('orderShiftsEnabledCheckbox').addEventListener('change', async event => {
    tracker.settings.orderShiftsEnabled = event.target.checked;
    $('orderShiftsHint').hidden = !event.target.checked;
    await persistSettings();
    updateOrderShiftsUi();
    renderMain();
  });
  $('backupReminderSelect').addEventListener('change', async event => {
    tracker.settings.backupReminderDays = Number(event.target.value);
    await persistSettings();
    maybeShowBackupReminder();
  });
  $('undoSecondsSelect').addEventListener('change', event => {
    tracker.settings.undoSeconds = Number(event.target.value);
    return persistSettings();
  });
  $('autoCleanTrashSelect').addEventListener('change', async event => {
    tracker.settings.autoCleanTrashDays = Number(event.target.value);
    if (await persistSettings()) await autoCleanTrashIfNeeded();
    renderSettings();
  });
}

function bindRarityControls() {
  const tabs = Array.from(document.querySelectorAll('#wtRarityPeriodTabs [data-rarity-unit]'));
  bindTabs(tabs, index => {
    const unit = tabs[index]?.dataset.rarityUnit;
    if (!unit || tracker.rarityUnit === unit) return;
    tracker.rarityUnit = unit;
    wtRenderRarityEditor();
    if (!wtShouldReduceMotion()) {
      $('wtEarningsThresholdFields')?.animate?.([{ opacity: .8 }, { opacity: 1 }], { duration: 155, easing: 'ease-out' });
    }
  });

  async function saveThresholds() {
    wtRenderRarityEditor();
    await persistSettings();
    renderMain();
  }

  $('wtWorkScheduleSelect').addEventListener('change', event => {
    const days = Number(event.target.value);
    if (!validWorkDays(days)) return;
    tracker.settings.workDaysPerWeek = days;
    return saveThresholds();
  });
  $('wtRarityResetPeriodBtn').addEventListener('click', () => {
    if (tracker.rarityUnit === 'day') return;
    tracker.settings.salaryRarityThresholds ??= {};
    tracker.settings.salaryRarityThresholds[tracker.rarityUnit] = null;
    return saveThresholds();
  });

  WT_RARITY_FIELD_IDS.forEach((id, index) => {
    $(id).addEventListener('change', event => {
      const raw = event.target.value.trim();
      const value = Number(raw);
      if (!raw || !Number.isFinite(value) || value < 0) {
        return wtShowRarityError('Введите неотрицательную сумму. Изменения не сохранены.');
      }
      const { settings, rarityUnit } = tracker;
      if (rarityUnit === 'day') {
        const next = wtEarningsThresholds(settings);
        next[index] = value;
        if (!wtRarityThresholdsValid(next)) {
          return wtShowRarityError('Дневные пороги должны строго возрастать. Изменения не сохранены.');
        }
        settings.earningsColorThresholds = next;
      } else {
        // Unedited tiers continue tracking daily thresholds.
        const next = wtRarityCustomOverrides(settings, rarityUnit);
        next[index] = value;
        if (!wtRarityOverridesValid(next)) {
          return wtShowRarityError('Ручные пороги этого периода должны строго возрастать. Изменения не сохранены.');
        }
        settings.salaryRarityThresholds ??= {};
        settings.salaryRarityThresholds[rarityUnit] = next;
      }
      return saveThresholds();
    });
  });
}
