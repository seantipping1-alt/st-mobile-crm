// Shared bonus rules — used by the CRM pages AND the Netlify functions.
// Keep this file free of browser/Node-only imports.

export const BONUS_FLOOR = 14_000
export const BONUS_TOP = 20_000
export const MIN_RATE = 0.02
export const MAX_RATE = 0.04

// Down-month rule (added Dec 2026): if a month ends below $0, that shortfall
// carries into the next month(s) and must be earned back before any bonus is
// figured. It keeps carrying until fully paid back. Months before this one are
// ignored (November 2026 does not count).
export const CARRYOVER_START_MONTH = '2026-12'

/** Sliding scale: 0 below $14k, 2% at $14k, up to 4% at $20k+. */
export function getBonusRate(profit: number): number {
  if (profit >= BONUS_TOP) return MAX_RATE
  if (profit >= BONUS_FLOOR) return MIN_RATE + (MAX_RATE - MIN_RATE) * ((profit - BONUS_FLOOR) / (BONUS_TOP - BONUS_FLOOR))
  return 0
}

/**
 * Shortfall still owed coming INTO `targetMonth` (a positive number, or 0).
 * `profitByMonth` maps 'YYYY-MM' -> final net profit for that month.
 * Only months from CARRYOVER_START_MONTH up to (not including) targetMonth count.
 * Months with no data are treated as $0 (no change to what's owed).
 */
export function getCarryoverIn(profitByMonth: Record<string, number>, targetMonth: string): number {
  if (targetMonth <= CARRYOVER_START_MONTH) return 0
  let owed = 0
  let [y, m] = CARRYOVER_START_MONTH.split('-').map(Number)
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`
    if (key >= targetMonth) break
    const profit = profitByMonth[key] ?? 0
    const afterPayback = profit - owed
    owed = afterPayback < 0 ? -afterPayback : 0
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return Math.round(owed * 100) / 100
}

/** Profit the bonus is figured on, after paying back any carried shortfall. */
export function getBonusProfit(profitByMonth: Record<string, number>, month: string, profit: number) {
  const carryoverIn = getCarryoverIn(profitByMonth, month)
  const adjustedProfit = Math.round((profit - carryoverIn) * 100) / 100
  return { carryoverIn, adjustedProfit, bonusRate: getBonusRate(adjustedProfit) }
}
