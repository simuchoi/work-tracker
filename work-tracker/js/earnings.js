"use strict";

function wtUpdateSalarySummary() {
  const { settings, salaryOffset } = tracker;
  const period = salaryPeriod(settings, salaryOffset, new Date());
  const active = activeEntries();
  const selected = period.unit === 'all' ? active :
    active.filter(item => item.date >= period.from && item.date <= period.to);
  const totals = entryTotals(selected);
  setText('totalHoursDisplay',formatHM(totals.minutes));
  setText('totalDecimalDisplay',formatDec(totals.minutes)+' дес. ч.');
  setText('totalOrdersDisplay',String(totals.orders));
  $('orderShiftsSummaryColumn').hidden=settings.orderShiftsEnabled===false;
  setText('totalOrderShiftsDisplay',String(totals.orderShifts));
  setText('daysOrdersDisplay', totals.orderDays + ' дн. с заказами');

  const salaryEnabled = settings.hourlyRateEnabled !== false;
  const hasRate = (salaryEnabled && (limitRate(settings.hourlyRate) || limitRate(settings.orderPrice))) ||
    active.some(item => wtEntryEarnings(item) > 0);
  $('salarySummaryTile').hidden = !salaryEnabled || tracker.currentView !== 'main';
  const caption=$('salaryPeriodSummaryLabel');
  const isCurrentPeriod=period.unit==='all'||salaryOffset===0;
  const salaryTile=$('salarySummaryTile');
  salaryTile.classList.toggle('wt-salary-current',isCurrentPeriod);
  salaryTile.classList.toggle('wt-salary-other',!isCurrentPeriod);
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
      const lineFrom=document.createElement('span');
      lineFrom.className='wt-salary-date-line';
      const dateFrom=document.createElement('time');
      dateFrom.dateTime=period.from;
      dateFrom.textContent=formatDisplayDate(period.from);
      lineFrom.appendChild(dateFrom);
      const sep=document.createElement('span');
      sep.className='wt-salary-range-sep';
      sep.textContent='—';
      const lineTo=document.createElement('span');
      lineTo.className='wt-salary-date-line';
      const dateTo=document.createElement('time');
      dateTo.dateTime=period.to;
      dateTo.textContent=formatDisplayDate(period.to);
      lineTo.appendChild(dateTo);
      range.append(lineFrom,sep,lineTo);
      caption.replaceChildren(range);
      caption.setAttribute('aria-label','Период: '+formatCompactDate(period.from)+' — '+formatCompactDate(period.to));
    }
    wtAnimateDateCaption(caption);
  }
  const range=$('salaryPeriodRangeLabel');
  range.textContent='';
  range.hidden=true;
  $('salaryPrevBtn').disabled=period.unit==='all';
  $('salaryNextBtn').disabled=period.unit==='all';
  caption.title=period.from ? formatDisplayDate(period.from)+' — '+formatDisplayDate(period.to) : 'Все записи журнала';
  const amountNode=$('totalEarningsDisplay');
  const rarity=wtSalaryRarityForEntries(selected,period.unit);
  if(rarity.tier)salaryTile.dataset.dominantTier=rarity.tier;
  else salaryTile.removeAttribute('data-dominant-tier');
  salaryTile.title=rarity.reason==='currency'
    ?'Невозможно сравнить заработок в разных валютах без пересчёта'
    :'Редкость зависит от общей зарплаты за выбранный период';
  const moneyText = salaryEnabled && hasRate ? wtFormatEarningsByCurrency(selected) : '0 ' + wtCurrencySymbol();
  const oldAmount=amountNode.textContent;
  amountNode.textContent=moneyText;
  amountNode.classList.toggle('salary-value-unset',!hasRate);
  if(oldAmount!==moneyText || periodChanged)wtAnimateValue(amountNode);
  const periodLabel=caption.textContent.replace(/\s+/g,' ').trim();
  salaryTile.setAttribute('aria-label','Зарплата за '+(periodLabel||'период')+': '+moneyText+(hasRate?'':'. Ставки не заданы'));
}

const WT_RARITY_FIELD_IDS = TIER_NAMES.slice(1).map(name => 'wtEarnings' + name[0].toUpperCase() + name.slice(1));

function wtEarningsTier(amount) {
  return wtEarningsTierWithThresholds(amount, wtEarningsThresholds(tracker.settings));
}

function wtSalaryRarityForEntries(items,unit){
  const work=(Array.isArray(items)?items:[]).filter(item=>item && !item.deletedAt && item.date && wtHasWorkingContent(item));
  if(!work.length)return {tier:null,reason:'empty'};
  const currencies=new Set(work.filter(item=>wtEntryEarnings(item)>0).map(item=>item.compensation?.currency || tracker.settings.currency || 'RUB'));
  if(currencies.size>1 || (currencies.size===1 && !currencies.has(tracker.settings.currency||'RUB'))){
    return {tier:null,reason:'currency'};
  }
  let thresholds;
  if(unit==='all'){
    const monthCount=new Set(work.map(item=>item.date.slice(0,7))).size;
    thresholds=wtSalaryRarityThresholds(tracker.settings, 'month').map(value=>value*monthCount);
  }else thresholds=wtSalaryRarityThresholds(tracker.settings, unit);
  return {tier:wtEarningsTierWithThresholds(wtSumEarnings(work),thresholds),reason:'amount'};
}
function wtShowRarityError(message){
  const hint=$('wtEarningsColorsHint');
  hint.textContent=message;
  hint.hidden=false;
  hint.classList.add('wt-earnings-error');
}
function wtRenderRarityEditor(){
  const unit=tracker.rarityUnit;
  const rarityTabs=$('wtRarityPeriodTabs');
  rarityTabs.style.setProperty('--tab-index',String(SALARY_UNITS.slice(1).indexOf(unit)));
  document.querySelectorAll('#wtRarityPeriodTabs [data-rarity-unit]').forEach(button=>{
    const active=button.dataset.rarityUnit===unit;
    button.classList.toggle('active',active);
    button.setAttribute('aria-selected',String(active));
    button.tabIndex=active?0:-1;
  });
  const workDays=wtWorkDaysPerWeek(tracker.settings);
  $('wtWorkScheduleSelect').value=String(workDays);
  $('wtRarityWeekCaption').textContent=`день ×${workDays}`;
  $('wtRarityMonthCaption').textContent=`день ×${workDays*4}`;
  const thresholds=wtSalaryRarityThresholds(tracker.settings, unit);
  const overrides=wtRarityCustomOverrides(tracker.settings, unit);
  WT_RARITY_FIELD_IDS.forEach((id,index)=>{
    const input=$(id);
    if(!input)return;
    input.value=String(thresholds[index]);
    input._wtUpdateGhost?.();
    const isManual=overrides[index]!==null;
    input.dataset.rarityManual=String(isManual);
    input.title=unit==='day'?'Базовый порог':isManual?'Порог задан вручную для этого периода':'Автоматический расчёт от базового порога';
    input.setAttribute('aria-label',`Минимальный заработок за ${{day:'день',week:'неделю',month:'месяц',year:'год'}[unit]}: ${WT_TIER_LABELS[TIER_NAMES[index+1]]}${isManual?', вручную':', автоматически'}`);
  });
  const isCustom=overrides.some(value=>value!==null);
  // A short explanation of the automatic scale and manual exceptions.
  $('wtRarityResetPeriodBtn').hidden=unit==='day'||!isCustom;
  const hint=$('wtEarningsColorsHint');
  hint.hidden=true;hint.textContent='';hint.classList.remove('wt-earnings-error');
}

function wtSetEarningsColor(card,amount){
  card.classList.add('wt-earnings-colored','wt-earnings-'+wtEarningsTier(amount));
}

