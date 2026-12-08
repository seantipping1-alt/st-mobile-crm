// Server-side helpers for bonus snapshots (used by bonus-refresh and qb-scheduled-sync).
import { CARRYOVER_START_MONTH, getBonusProfit } from '../../src/lib/bonusRules'

/** Latest snapshot profit for each month from CARRYOVER_START_MONTH on. */
export async function loadFinalProfits(supabaseUrl: string, supabaseKey: string): Promise<Record<string, number>> {
  const res = await fetch(
    `${supabaseUrl}/rest/v1/bonus_snapshots?select=month,profit,snapshot_date&month=gte.${CARRYOVER_START_MONTH}&order=month.asc,snapshot_date.desc`,
    { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, Accept: 'application/json' } }
  )
  if (!res.ok) throw new Error(`Could not load bonus snapshots: ${res.status}`)
  const rows: { month: string; profit: number | string }[] = await res.json()
  const out: Record<string, number> = {}
  for (const r of rows) {
    if (!(r.month in out)) out[r.month] = Number(r.profit) || 0
  }
  return out
}

/** Builds the snapshot fields that depend on the bonus rules. */
export function bonusFields(profitByMonth: Record<string, number>, month: string, profit: number) {
  const { carryoverIn, adjustedProfit, bonusRate } = getBonusProfit(profitByMonth, month, profit)
  return {
    carryover_in: carryoverIn,
    adjusted_profit: adjustedProfit,
    bonus_rate: Math.round(bonusRate * 10000) / 10000,
  }
}
