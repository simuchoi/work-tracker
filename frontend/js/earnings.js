"use strict";

/** @param {string} id */
function requiredElement(id) {
  const node = $(id);
  if (!node) throw Error('Missing element #' + id);
  return node;
}

/** @param {string} id @param {string} text */
function setMetric(id, text) {
  requiredElement(id).style.setProperty('--wt-characters', String(text.length));
  setText(id, text);
}

function wtUpdateSalarySummary() {
  const { settings, salaryOffset } = tracker;
  const period = salaryPeriod(settings, salaryOffset, new Date());
  const active = activeEntries();
  const selected = period.unit === 'all' ? active :
    active.filter(item => item.date >= period.from && item.date <= period.to);
  const totals = entryTotals(selected, settings);
  setMetric('totalHoursDisplay',formatHM(totals.minutes));
  setMetric('totalOrdersDisplay',String(totals.orders));
  requiredElement('orderShiftsSummaryColumn').hidden=settings.orderShiftsEnabled===false;
  setMetric('totalOrderShiftsDisplay',String(totals.orderShifts));

  const salaryEnabled = settings.hourlyRateEnabled !== false;
  const hasRate = (salaryEnabled && (limitRate(settings.hourlyRate) || limitRate(settings.orderPrice))) ||
    active.some(item => wtEntryEarnings(item) > 0);
  const salaryTile = requiredElement('salarySummaryTile');
  salaryTile.hidden = !salaryEnabled || tracker.currentView !== 'main';
  const caption=requiredElement('salaryPeriodSummaryLabel');
  const periodKey=[period.unit,period.from||'',period.to||''].join('|');
  const periodChanged=caption.dataset.periodKey!==periodKey;
  if(periodChanged){
    caption.dataset.periodKey=periodKey;
    if(period.unit==='all'){
      caption.textContent='Все записи';
      caption.removeAttribute('aria-label');
    }else if(period.unit==='day'){
      const wrap=document.createElement('span');
      wrap.className='wt-salary-single-date';
      const date=document.createElement('time');
      date.dateTime=period.from;
      date.textContent=formatDisplayDate(period.from);
      wrap.appendChild(date);
      caption.replaceChildren(wrap);
      caption.setAttribute('aria-label','Дата: '+formatCompactDate(period.from));
    }else{
      const range=document.createElement('span');
      range.className='wt-salary-date-range';
      const line = (/** @type {string} */ value) => {
        const node = document.createElement('span');
        node.className = 'wt-salary-date-line';
        const time = document.createElement('time');
        time.dateTime = value;
        time.textContent = formatDisplayDate(value);
        node.append(time);
        return node;
      };
      const sep = document.createElement('span');
      sep.className = 'wt-salary-range-sep';
      sep.textContent = '—';
      range.append(line(period.from), sep, line(period.to));
      caption.replaceChildren(range);
      caption.setAttribute('aria-label','Период: '+formatCompactDate(period.from)+' — '+formatCompactDate(period.to));
    }
    wtAnimateDateCaption(caption);
  }
  for (const id of ['salaryPrevBtn', 'salaryNextBtn']) {
    const button = $(id);
    if (button instanceof HTMLButtonElement) button.disabled = period.unit === 'all';
  }
  caption.title=period.from ? formatDisplayDate(period.from)+' — '+formatDisplayDate(period.to) : 'Все записи журнала';
  const amountNode=requiredElement('totalEarningsDisplay');
  const rarity=salaryRarity(totals, period.unit, settings);
  if(rarity.tier)salaryTile.dataset.dominantTier=rarity.tier;
  else salaryTile.removeAttribute('data-dominant-tier');
  salaryTile.title=rarity.reason==='currency'
    ?'Невозможно сравнить заработок в разных валютах без пересчёта'
    :'Редкость зависит от общей зарплаты за выбранный период';
  const moneyText = salaryEnabled && hasRate ? formatTotals(totals.money) : '0 ' + wtCurrencySymbol();
  const oldAmount=amountNode.textContent;
  const longest = Math.max(...moneyText.split(' + ').map(part => part.length));
  amountNode.style.setProperty('--wt-characters', String(longest));
  amountNode.textContent=moneyText;
  if(oldAmount!==moneyText || periodChanged)wtAnimateValue(amountNode);
  const periodLabel=caption.textContent.replace(/\s+/g,' ').trim();
  salaryTile.setAttribute('aria-label','Зарплата за '+(periodLabel||'период')+': '+moneyText+(hasRate?'':'. Ставки не заданы'));
}

const WT_RARITY_FIELD_IDS = TIER_NAMES.slice(1).map(name => 'wtEarnings' + name[0].toUpperCase() + name.slice(1));

/** @param {number} amount */
function wtEarningsTier(amount) {
  return wtEarningsTierWithThresholds(amount, wtEarningsThresholds(tracker.settings));
}

/** @param {WorkEntry} item */
function wtEntryEarnings(item) {
  return entryMetrics(item, tracker.settings).earnings;
}

/** @param {string} message */
function wtShowRarityError(message){
  const hint=requiredElement('wtEarningsColorsHint');
  hint.textContent=message;
  hint.hidden=false;
  hint.classList.add('wt-earnings-error');
}
function wtRenderRarityEditor(){
  const unit=tracker.rarityUnit;
  const rarityTabs=requiredElement('wtRarityPeriodTabs');
  rarityTabs.style.setProperty('--tab-index',String(SALARY_UNITS.slice(1).indexOf(unit)));
  document.querySelectorAll('#wtRarityPeriodTabs [data-rarity-unit]').forEach(button=>{
    if (!(button instanceof HTMLElement)) return;
    const active=button.dataset.rarityUnit===unit;
    if(active)requiredElement('wtEarningsThresholdFields').setAttribute('aria-labelledby',button.id);
    button.classList.toggle('active',active);
    button.setAttribute('aria-selected',String(active));
    button.tabIndex=active?0:-1;
  });
  const workDays=wtWorkDaysPerWeek(tracker.settings);
  const schedule = $('wtWorkScheduleSelect');
  if (schedule instanceof HTMLSelectElement) schedule.value = String(workDays);
  requiredElement('wtRarityWeekCaption').textContent=`день ×${workDays}`;
  requiredElement('wtRarityMonthCaption').textContent=`день ×${workDays*WEEKS_PER_PAY_MONTH}`;
  const thresholds=wtSalaryRarityThresholds(tracker.settings, unit);
  const overrides=wtRarityCustomOverrides(tracker.settings, unit);
  WT_RARITY_FIELD_IDS.forEach((id,index)=>{
    const input=$(id);
    if(!(input instanceof HTMLInputElement))return;
    input.value=String(thresholds[index]);
    syncValue(input);
    const isManual=overrides[index]!==null;
    input.dataset.rarityManual=String(isManual);
    input.title=unit==='day'?'Базовый порог':isManual?'Порог задан вручную для этого периода':'Автоматический расчёт от базового порога';
    input.setAttribute('aria-label',`Минимальный заработок за ${{day:'день',week:'неделю',month:'месяц',year:'год'}[unit]}: ${WT_TIER_LABELS[TIER_NAMES[index+1]]}${isManual?', вручную':', автоматически'}`);
  });
  const isCustom=overrides.some(value=>value!==null);
  // A short explanation of the automatic scale and manual exceptions.
  requiredElement('wtRarityResetPeriodBtn').hidden=unit==='day'||!isCustom;
  const hint=requiredElement('wtEarningsColorsHint');
  hint.hidden=true;hint.textContent='';hint.classList.remove('wt-earnings-error');
}
