"use strict";

const SCHEMA_VERSION = 2;
const DEFAULT_START = '09:00';
const DEFAULT_END = '18:00';
const TIME_STEP = 30;
const MAX_RATE = 10000000;
const DEFAULT_WORK_DAYS = 5;
const WEEKS_PER_PAY_MONTH = 4;
const DEFAULT_THRESHOLDS = [4000, 6000, 8000, 10000, 12000];
const SALARY_UNITS = /** @type {const} */ (['all', 'day', 'week', 'month', 'year']);
const WT_CURRENCY_SYMBOLS = { RUB: '₽', USD: '$', EUR: '€', KZT: '₸', BYN: 'Br', AMD: '֏' };
const WT_TIER_LABELS = {
  gray: 'Обычный', green: 'Необычный', blue: 'Редкий',
  purple: 'Эпический', orange: 'Легендарный', mythic: 'Мифический'
};
const TIER_NAMES = /** @type {(keyof typeof WT_TIER_LABELS)[]} */ (Object.keys(WT_TIER_LABELS));

function defaultSettings() {
  return {
    theme: 'system',
    weekStart: 'mon',
    defaultStart: DEFAULT_START,
    defaultEnd: DEFAULT_END,
    defaultTrackTime: true,
    defaultHasOrder: true,
    orderShiftsEnabled: true,
    hourlyRate: 0,
    orderPrice: 0,
    hourlyRateEnabled: true,
    currency: /** @type {Currency} */ ('RUB'),
    earningsColorThresholds: [...DEFAULT_THRESHOLDS],
    /** @type {Record<'week' | 'month' | 'year', ManualThresholds>} */
    salaryRarityThresholds: { week: null, month: null, year: null },
    workDaysPerWeek: DEFAULT_WORK_DAYS,
    salaryPeriodUnit: /** @type {SalaryUnit} */ ('all'),
    backupReminderDays: 0,
    undoSeconds: 5,
    autoCleanTrashDays: 0,
    /** @type {number | null} */
    lastBackupAt: null
  };
}
