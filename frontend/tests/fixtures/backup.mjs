export const example = {
  app: 'work-tracker', schemaVersion: 2, count: 2,
  settings: { theme: 'dark', currency: 'EUR', hourlyRate: 42, defaultStart: '08:15',
    salaryRarityThresholds: { week: [100, null, null, null, 50000], month: null, year: null } },
  entries: [
    { id: 'night', date: '2026-02-28', start: '22:30', end: '02:30', notes: 'Ночная смена', updatedAt: 12 },
    { id: 'trash', date: '2026-02-27', orderCount: 2, orderShiftCount: 3, deletedAt: 25,
      compensation: { hourlyRate: 0, orderPrice: 125, currency: 'RUB', orderShiftsEnabled: true } }
  ],
  trash: ['trash']
};
