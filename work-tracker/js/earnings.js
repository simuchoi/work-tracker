"use strict";

// Earnings period: a fixed count of calendar units anchored at the journal date.
// All entries uses the original journal filter, preserving pre-upgrade behavior.
let wtSalaryOffset=0;
function wtSalaryPeriod(){
  const allowed=['all','day','week','month','year'];
  const unit=allowed.includes(settings.salaryPeriodUnit)?settings.salaryPeriodUnit:'all';
  // Единственный календарный день / неделя / месяц / год, без числового множителя.
  const count=1;
  if(unit==='all')return {unit,count,label:'Всё время',from:null,to:null};
  const anchor=new Date();
  if(unit==='day')anchor.setDate(anchor.getDate()+wtSalaryOffset);
  if(unit==='week')anchor.setDate(anchor.getDate()+7*wtSalaryOffset);
  if(unit==='month'){anchor.setDate(1);anchor.setMonth(anchor.getMonth()+wtSalaryOffset);}
  if(unit==='year'){anchor.setMonth(0,1);anchor.setFullYear(anchor.getFullYear()+wtSalaryOffset);}
  const y=anchor.getFullYear(),m=anchor.getMonth(),day=anchor.getDate();
  const fmt=date=>formatDateLocal(date);
  let from,to;
  if(unit==='day'){
    from=new Date(y,m,day-count+1);to=new Date(y,m,day);
  }else if(unit==='week'){
    const offset=(anchor.getDay()-(settings.weekStart==='sun'?0:1)+7)%7;
    const weekStart=new Date(y,m,day-offset);
    from=new Date(weekStart.getFullYear(),weekStart.getMonth(),weekStart.getDate()-7*(count-1));
    to=new Date(weekStart.getFullYear(),weekStart.getMonth(),weekStart.getDate()+6);
  }else if(unit==='month'){
    from=new Date(y,m-count+1,1);to=new Date(y,m+1,0);
  }else{
    from=new Date(y-count+1,0,1);to=new Date(y,11,31);
  }
  const numeric=date=>new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric'}).format(date);
  const current={day:'Текущий день',week:'Текущая неделя',month:'Текущий месяц',year:'Текущий год'};
  const other={day:'День',week:'Неделя',month:'Месяц',year:'Год'};
  const label=(wtSalaryOffset===0?current:other)[unit];
  let detail;
  if(unit==='week')detail=numeric(from)+' —\n'+numeric(to);
  else if(unit==='day')detail=numeric(from);
  else if(unit==='month'){
    detail=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'}).format(from).replace(/ г\.$/,'');
    detail=detail[0].toUpperCase()+detail.slice(1);
  }else detail=String(from.getFullYear());
  return {unit,count,from:fmt(from),to:fmt(to),label,detail};
}
function wtSalaryPeriodTotals(){
  const period=wtSalaryPeriod();
  const totals={minutes:0,orders:0,orderShifts:0};
  for(const entry of activeEntries()){
    if(period.unit!=='all'&&(entry.date<period.from||entry.date>period.to))continue;
    totals.minutes+=getMinutesWorked(entry.start,entry.end);
    totals.orders+=wtEntryOrderCount(entry);
    totals.orderShifts+=wtOrderShiftTotal(entry);
  }
  return totals;
}

function wtUpdateDashboardPeriodMetrics(){
  const period=wtSalaryPeriod();
  const totals=wtSalaryPeriodTotals();
  const orderDates=new Set();
  for(const entry of activeEntries()){
    if(period.unit!=='all' && (entry.date<period.from || entry.date>period.to))continue;
    if(wtEntryOrderCount(entry)>0)orderDates.add(entry.date);
  }
  setText('totalHoursDisplay',formatHM(totals.minutes));
  setText('totalDecimalDisplay',formatDec(totals.minutes)+' дес. ч.');
  setText('totalOrdersDisplay',String(totals.orders));
  $('orderShiftsSummaryColumn').hidden=settings.orderShiftsEnabled===false;
  setText('totalOrderShiftsDisplay',String(totals.orderShifts));
  setText('daysOrdersDisplay',orderDates.size+' дн. с заказами');
}

function wtUpdateSalarySummary(filteredMinutes){
  const salaryEnabled=settings.hourlyRateEnabled!==false;
  const hasRate=wtHasCompensation()||activeEntries().some(e=>wtEntryEarnings(e)>0);
  $('salarySummaryTile').hidden=!salaryEnabled || currentView!=='main';
  const period=wtSalaryPeriod();
  const caption=$('salaryPeriodSummaryLabel');
  const isCurrentPeriod=period.unit==='all'||wtSalaryOffset===0;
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
  const selected=activeEntries().filter(entry=>period.unit==='all'||(entry.date>=period.from&&entry.date<=period.to));
  const rarity=wtSalaryRarityForEntries(selected,period.unit);
  if(rarity.tier)salaryTile.dataset.dominantTier=rarity.tier;
  else salaryTile.removeAttribute('data-dominant-tier');
  salaryTile.title=rarity.reason==='currency'
    ?'Невозможно сравнить заработок в разных валютах без пересчёта'
    :'Редкость зависит от общей зарплаты за выбранный период';
  let amount=0;
  let moneyText='0 '+wtCurrencySymbol();
  if(salaryEnabled && hasRate){
    amount=wtSumEarnings(selected);
    moneyText=wtFormatEarningsByCurrency(selected);
  }
  const oldAmount=amountNode.textContent;
  amountNode.textContent=moneyText;
  amountNode.classList.toggle('salary-value-unset',!hasRate);
  if(oldAmount!==moneyText || periodChanged)wtAnimateValue(amountNode);
  const periodLabel=caption.textContent.replace(/\s+/g,' ').trim();
  salaryTile.setAttribute('aria-label','Зарплата за '+(periodLabel||'период')+': '+moneyText+(hasRate?'':'. Ставки не заданы'));
}

function wtShiftWord(count){
  const n=Math.abs(Number(count)||0),t=n%100,k=n%10;
  if(t>=11&&t<=14)return 'смен';
  if(k===1)return 'смена';
  if(k>=2&&k<=4)return 'смены';
  return 'смен';
}
function wtOrderWord(count){
  const n=Math.abs(Number(count)||0),t=n%100,k=n%10;
  if(t>=11&&t<=14)return 'заказов';
  if(k===1)return 'заказ';
  if(k>=2&&k<=4)return 'заказа';
  return 'заказов';
}
// orderShiftCount хранит количество смен на ОДИН заказ.
// Старые записи без дополнительного параметра считаются как 1 смена на заказ.
function wtOrderShiftsPerOrder(item){
  return Math.max(1,Math.floor(Number(item?.orderShiftCount)||1));
}
function wtOrderShiftTotal(item){
  if(!item?.hasOrder && !(Number(item?.orderCount)>0))return 0;
  const orders=Math.max(1,Math.floor(Number(item.orderCount)||1));
  return orders*wtOrderShiftsPerOrder(item);
}

// Work Tracker 4.91 — configurable daily earnings color tiers.
const WT_EARNINGS_DEFAULT_THRESHOLDS=[4000,6000,8000,10000,12000];
const WT_EARNINGS_TIER_NAMES=['gray','green','blue','purple','orange','mythic'];
function wtEarningsThresholds(){
  const values=settings.earningsColorThresholds;
  if(!Array.isArray(values)||![4,5].includes(values.length))return [...WT_EARNINGS_DEFAULT_THRESHOLDS];
  // Existing four-threshold settings are upgraded without resetting customized values.
  const parsed=values.map(Number);
  if(parsed.length===4)parsed.push(Math.max(parsed[3]+2000,12000));
  if(parsed.some(v=>!Number.isFinite(v)||v<0)||parsed.some((v,i)=>i>0&&v<=parsed[i-1]))return [...WT_EARNINGS_DEFAULT_THRESHOLDS];
  return parsed;
}
function wtEarningsTier(amount){
  const thresholds=wtEarningsThresholds();
  let tier=0;
  for(const threshold of thresholds){if(amount>=threshold)tier++;else break;}
  return WT_EARNINGS_TIER_NAMES[tier];
}

/* Work Tracker 6.27 — per-tier independent week/month/year overrides.
   The canonical scale is day; the chosen workweek is used for automatically
   derived weekly (days) and monthly (days x 4 weeks) thresholds. Year follows
   effective monthly thresholds x 12 unless the annual tier is overridden.
   Earlier manually edited week/month tiers remain unchanged. */
let wtRaritySettingsUnit='day';
const WT_RARITY_FIELD_IDS=['wtEarningsGreen','wtEarningsBlue','wtEarningsPurple','wtEarningsOrange','wtEarningsMythic'];
const WT_RARITY_TIER_LABELS=['Обычный','Необычный','Редкий','Эпический','Легендарный','Мифический'];
function wtRarityThresholdsValid(values){
  return Array.isArray(values) && values.length===5 &&
    values.every(v=>v!=='' && v!==null && Number.isFinite(Number(v)) && Number(v)>=0) &&
    values.every((v,i)=>i===0||Number(v)>Number(values[i-1]));
}
function wtRarityCustomOverrides(unit){
  const saved=settings.salaryRarityThresholds?.[unit];
  if(!Array.isArray(saved)||saved.length!==5)return [null,null,null,null,null];
  return saved.map(v=>(v===null||v===undefined||v==='')?null:
    (Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null));
}
function wtRarityOverridesValid(values){
  let previousValue=-1,previousIndex=-1;
  for(let i=0;i<values.length;i++){
    const value=values[i];
    if(value===null)continue;
    // Reserve at least one unit for every tier between manually fixed limits.
    if(!Number.isFinite(value)||value<0||value<previousValue+(i-previousIndex))return false;
    previousValue=value;previousIndex=i;
  }
  return true;
}
function wtWorkDaysPerWeek(){
  const value=Number(settings.workDaysPerWeek);
  return Number.isInteger(value)&&value>=1&&value<=7?value:5;
}
function wtSalaryRarityThresholds(unit){
  if(unit==='day')return wtEarningsThresholds();
  if(unit==='week'||unit==='month'||unit==='year'){
    const workDays=wtWorkDaysPerWeek();
    const baseline=unit==='year'
      ?wtSalaryRarityThresholds('month').map(value=>value*12)
      :wtEarningsThresholds().map(value=>value*(unit==='week'?workDays:workDays*4));
    const manual=wtRarityCustomOverrides(unit);
    if(!wtRarityOverridesValid(manual))return baseline;
    const effective=baseline.slice();
    // Manual values are fixed anchors. Compress only adjacent automatic tiers
    // when an anchor is lower than the base scale (e.g. after schedule change).
    // This avoids silently discarding a user's manually entered year/week tier.
    let anchorIndex=-1,anchorValue=-1;
    for(let i=0;i<manual.length;i++){
      if(manual[i]===null)continue;
      const nextValue=manual[i];
      for(let j=anchorIndex+1;j<i;j++){
        const min=anchorValue+(j-anchorIndex);
        const max=nextValue-(i-j);
        effective[j]=Math.max(min,Math.min(baseline[j],max));
      }
      effective[i]=nextValue;
      anchorIndex=i;anchorValue=nextValue;
    }
    for(let i=anchorIndex+1;i<effective.length;i++){
      effective[i]=Math.max(baseline[i],effective[i-1]+1);
    }
    return wtRarityThresholdsValid(effective)?effective:baseline;
  }
  return wtSalaryRarityThresholds('day');
}
function wtEarningsTierWithThresholds(amount,thresholds){
  const numeric=Number(amount)||0;
  let tier=0;
  for(const threshold of thresholds){if(numeric>=threshold)tier++;else break;}
  return WT_EARNINGS_TIER_NAMES[tier];
}
function wtSalaryRarityForEntries(items,unit){
  const work=(Array.isArray(items)?items:[]).filter(item=>item && !item.deletedAt && item.date && wtHasWorkingContent(item));
  if(!work.length)return {tier:null,reason:'empty'};
  const currencies=new Set(work.filter(item=>wtEntryEarnings(item)>0).map(item=>wtEntryCompensation(item).currency||'RUB'));
  if(currencies.size>1 || (currencies.size===1 && !currencies.has(settings.currency||'RUB'))){
    return {tier:null,reason:'currency'};
  }
  let thresholds;
  if(unit==='all'){
    const monthCount=new Set(work.map(item=>item.date.slice(0,7))).size;
    thresholds=wtSalaryRarityThresholds('month').map(value=>value*monthCount);
  }else thresholds=wtSalaryRarityThresholds(unit);
  return {tier:wtEarningsTierWithThresholds(wtSumEarnings(work),thresholds),reason:'amount'};
}
function wtShowRarityError(message){
  const hint=$('wtEarningsColorsHint');
  hint.textContent=message;
  hint.hidden=false;
  hint.classList.add('wt-earnings-error');
}
function wtRenderRarityEditor(){
  const unit=wtRaritySettingsUnit;
  const rarityTabs=$('wtRarityPeriodTabs');
  rarityTabs.style.setProperty('--tab-index',String(['day','week','month','year'].indexOf(unit)));
  document.querySelectorAll('#wtRarityPeriodTabs [data-rarity-unit]').forEach(button=>{
    const active=button.dataset.rarityUnit===unit;
    button.classList.toggle('active',active);
    button.setAttribute('aria-selected',String(active));
    button.tabIndex=active?0:-1;
  });
  const workDays=wtWorkDaysPerWeek();
  $('wtWorkScheduleSelect').value=String(workDays);
  $('wtRarityWeekCaption').textContent=`день ×${workDays}`;
  $('wtRarityMonthCaption').textContent=`день ×${workDays*4}`;
  const thresholds=wtSalaryRarityThresholds(unit);
  const overrides=unit==='day'?[null,null,null,null,null]:wtRarityCustomOverrides(unit);
  WT_RARITY_FIELD_IDS.forEach((id,index)=>{
    const input=$(id);
    if(!input)return;
    input.value=String(thresholds[index]);
    input._wtUpdateGhost?.();
    const isManual=overrides[index]!==null;
    input.dataset.rarityManual=String(isManual);
    input.title=unit==='day'?'Базовый порог':isManual?'Порог задан вручную для этого периода':'Автоматический расчёт от базового порога';
    input.setAttribute('aria-label',`Минимальный заработок за ${{day:'день',week:'неделю',month:'месяц',year:'год'}[unit]}: ${WT_RARITY_TIER_LABELS[index+1]}${isManual?', вручную':', автоматически'}`);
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

