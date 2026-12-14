export const tiers = ['gray', 'green', 'blue', 'purple', 'orange', 'mythic'];

// Two work days per ISO week. The second day splits the same earnings between
// an untimed order and a zero-rate shift, exercising both nested headings.
export function cardSeed(theme) {
  const thresholds = [100, 200, 300, 400, 500];
  const entries = tiers.flatMap((tier, i) => {
    const date = offset => new Date(Date.UTC(2026, 1, 23 + i * 7 + offset)).toISOString().slice(0, 10);
    const compensation = { currency: 'RUB', hourlyRate: 0, orderPrice: 50 + i * 100 };
    const shift = { start: '08:00', end: '10:00', compensation };
    const order = { hasOrder: true, orderCount: 1, orderShiftCount: 1, notes: 'Delivery', compensation };
    return [
      { id: tier, date: date(0), ...shift, ...order },
      { id: tier + '-shift', date: date(6), ...shift },
      { id: tier + '-order', date: date(6), ...order }
    ];
  });
  entries.push({ id: 'off', date: '2026-04-11' },
    { id: 'off-a', date: '2026-04-12' }, { id: 'off-b', date: '2026-04-12' });
  return {
    settings: { theme, orderShiftsEnabled: true, earningsColorThresholds: thresholds,
      salaryRarityThresholds: { week: thresholds.map(n => 2 * n) } },
    entries
  };
}

// Runs in WebKit. Reject unknown backgrounds rather than assuming a white canvas.
export function cardText(root) {
  function surface(element) {
    for (let node = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none' || style.opacity !== '1') break;
      if (style.backgroundColor !== 'rgba(0, 0, 0, 0)') return style.backgroundColor;
    }
    throw Error('Cannot resolve surface for ' + element.className);
  }
  const samples = [];
  for (const el of root.querySelectorAll('.entry-summary *, .wt-period-no-work')) {
    if (!el.getClientRects().length || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    samples.push({ role: el.className, ink: getComputedStyle(el).color, background: surface(el) });
  }
  // Check the exposed delete action on both sides of the swipe threshold.
  const row = root.querySelector('.swipe-row');
  const action = row.querySelector(':scope > :is(.swipe-back, .wt-period-delete)');
  row.classList.add('is-swiping');
  for (const ready of [false, true]) {
    row.classList.toggle('swipe-ready', ready);
    const style = getComputedStyle(action);
    if (style.visibility !== 'visible') throw Error('Missing swipe action');
    samples.push({ role: action.className, ink: style.color, background: surface(action) });
  }
  row.classList.remove('swipe-ready', 'is-swiping');
  return samples;
}
