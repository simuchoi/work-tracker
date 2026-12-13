"use strict";

/** @typedef {ReturnType<typeof defaultSettings>} Preferences */

/** @param {Preferences} preferences */
function wtEarningsThresholds(preferences) {
  const values = preferences.earningsColorThresholds;
  const parsed = Array.isArray(values) ? values.map(Number) : [];
  // Legacy backups have four thresholds. Keep the existing fifth-tier migration.
  if (parsed.length === 4) {
    const step = DEFAULT_THRESHOLDS[4] - DEFAULT_THRESHOLDS[3];
    parsed.push(Math.max(parsed[3] + step, DEFAULT_THRESHOLDS[4]));
  }
  return wtRarityThresholdsValid(parsed) ? parsed : [...DEFAULT_THRESHOLDS];
}

/** @param {number[]} values */
function wtRarityThresholdsValid(values){
  return Array.isArray(values) && values.length === DEFAULT_THRESHOLDS.length &&
    values.every(v=>Number.isFinite(v) && v >= 0) &&
    values.every((v,i)=>i===0||v > values[i-1]);
}
/** @param {Preferences} preferences @param {Exclude<SalaryUnit, 'all'>} unit @returns {(number|null)[]} */
function wtRarityCustomOverrides(preferences, unit){
  const saved=unit === 'day' ? null : preferences.salaryRarityThresholds?.[unit];
  if(!Array.isArray(saved)||saved.length !== DEFAULT_THRESHOLDS.length)return DEFAULT_THRESHOLDS.map(() => null);
  return saved.map(v=>(v == null)?null:
    (Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null));
}
/** @param {(number|null)[]} values */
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
/** @param {number} value */
function validWorkDays(value) {
  return Number.isInteger(value) && value >= 1 && value <= 7;
}

/** @param {Preferences} preferences */
function wtWorkDaysPerWeek(preferences){
  return validWorkDays(preferences.workDaysPerWeek) ? preferences.workDaysPerWeek : DEFAULT_WORK_DAYS;
}
/** @param {Preferences} preferences @param {Exclude<SalaryUnit, 'all'>} unit @returns {number[]} */
function wtSalaryRarityThresholds(preferences, unit){
  if(unit==='day')return wtEarningsThresholds(preferences);
  if(unit==='week'||unit==='month'||unit==='year'){
    const workDays=wtWorkDaysPerWeek(preferences);
    const baseline=unit==='year'
      ?wtSalaryRarityThresholds(preferences, 'month').map(value=>value*12)
      :wtEarningsThresholds(preferences).map(value=>value*(unit==='week'?workDays:workDays*WEEKS_PER_PAY_MONTH));
    const manual=wtRarityCustomOverrides(preferences, unit);
    if(!wtRarityOverridesValid(manual))return baseline;
    const effective=baseline.slice();
    // Manual values are fixed anchors. Compress only adjacent automatic tiers
    // when an anchor is lower than the base scale (e.g. after schedule change).
    // This avoids silently discarding a user's manually entered year/week tier.
    let anchorIndex=-1,anchorValue=-1;
    for(let i=0;i<manual.length;i++){
      const nextValue = manual[i];
      if (nextValue === null) continue;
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
  return wtSalaryRarityThresholds(preferences, 'day');
}
/** @param {number} amount @param {number[]} thresholds */
function wtEarningsTierWithThresholds(amount, thresholds){
  const numeric = Math.round(amount * 100) / 100;
  let tier=0;
  for(const threshold of thresholds){if(numeric>=threshold)tier++;else break;}
  return TIER_NAMES[tier];
}

/** @param {ReturnType<typeof entryTotals>} totals @param {SalaryUnit} unit @param {Preferences} preferences */
function salaryRarity({ money, workMonths }, unit, preferences) {
  if (!workMonths) return { tier: null, reason: 'empty' };
  if (money.length > 1 || (money.length && money[0][0] !== preferences.currency)) {
    return { tier: null, reason: 'currency' };
  }
  const thresholds = unit === 'all'
    ? wtSalaryRarityThresholds(preferences, 'month').map(value => value * workMonths)
    : wtSalaryRarityThresholds(preferences, unit);
  return { tier: wtEarningsTierWithThresholds(money[0]?.[1] ?? 0, thresholds), reason: 'amount' };
}
