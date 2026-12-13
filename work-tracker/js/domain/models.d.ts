type SalaryUnit = typeof SALARY_UNITS[number];
type Currency = keyof typeof WT_CURRENCY_SYMBOLS;
type ManualThresholds = (number | null)[] | null;

interface Compensation {
  hourlyRate: number;
  orderPrice: number;
  currency: Currency;
  orderShiftsEnabled: boolean;
}

interface WorkEntry {
  id: string;
  schemaVersion: number;
  date: string;
  start: string;
  end: string;
  hasOrder: boolean;
  orderCount: number;
  orderDraftCount?: number;
  orderShiftCount?: number;
  hasOrderShifts?: boolean;
  notes: string;
  compensation?: Compensation | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}
