import { useState, useEffect } from 'react'
import { TrendingUp, TrendingDown, Target, Calendar, RefreshCw } from 'lucide-react'
import { BONUS_FLOOR as FLOOR, BONUS_TOP as TOP, getBonusRate, getCarryoverIn } from '../lib/bonusRules'

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount)
}

function getZoneLabel(profit: number): string {
  if (profit >= TOP) return 'Max Rate'
  if (profit >= FLOOR) return 'On the Scale'
  return 'No Bonus'
}

function getZoneColor(profit: number): string {
  if (profit >= TOP) return '#22C55E'
  if (profit >= FLOOR) return '#F59E0B'
  return '#64748B'
}

interface Snapshot {
  month: string
  snapshot_date: string
  revenue: number
  expenses: number
  profit: number
  bonus_rate: number
  days_elapsed: number
  days_in_month: number
  carryover_in?: number | null
  adjusted_profit?: number | null
}

/** Shortfall carried into a month: use what the server saved; fall back to figuring it here. */
function carryoverFor(m: Snapshot, all: Snapshot[]): number {
  if (m.carryover_in != null) return Number(m.carryover_in) || 0
  const byMonth: Record<string, number> = {}
  for (const s of all) byMonth[s.month] = Number(s.profit) || 0
  return getCarryoverIn(byMonth, m.month)
}

export default function BonusTrackerPage() {
  const [data, setData] = useState<{ months: Snapshot[] } | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function loadData() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/bonus-data')
      if (!res.ok) throw new Error('Failed to load bonus data')
      const d = await res.json()
      setData(d)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  async function refreshFromQB() {
    setRefreshing(true)
    setError(null)
    try {
      const res = await fetch('/api/bonus-refresh', { method: 'POST' })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({ error: 'Refresh failed' }))
        throw new Error(errData.error || 'Refresh failed')
      }
      const d = await res.json()
      setData(d)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setRefreshing(false)
    }
  }

  useEffect(() => { loadData() }, [])

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin w-6 h-6 border-2 border-[var(--color-primary)] border-t-transparent rounded-full" />
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="text-center">
          <p className="text-[var(--color-muted)] mb-4">{error || 'No data available'}</p>
          <button onClick={loadData} className="text-[var(--color-primary)] text-sm">Try Again</button>
        </div>
      </div>
    )
  }

  const current = data.months[0]
  const pastMonths = data.months.slice(1)

  if (!current) {
    return (
      <div className="p-4 md:p-6 max-w-2xl md:max-w-5xl mx-auto">
        <h1 className="text-xl font-bold mb-4">Bonus Tracker</h1>
        <p className="text-[var(--color-muted)]">No bonus data yet. Data syncs daily at 6 AM.</p>
      </div>
    )
  }

  const profit = current.profit
  // Down-month rule: any shortfall still owed from earlier months comes off first
  const carryover = carryoverFor(current, data.months)
  const bonusProfit = profit - carryover
  const rate = getBonusRate(bonusProfit)
  const zoneLabel = getZoneLabel(bonusProfit)
  const zoneColor = getZoneColor(bonusProfit)

  // Projection based on pace
  const paceMultiplier = current.days_elapsed > 0 ? current.days_in_month / current.days_elapsed : 1
  const projectedRevenue = current.revenue * paceMultiplier
  const projectedExpenses = current.expenses * paceMultiplier
  const projectedProfit = projectedRevenue - projectedExpenses
  const projectedBonusProfit = projectedProfit - carryover
  const projectedRate = getBonusRate(projectedBonusProfit)
  const projectedZoneLabel = getZoneLabel(projectedBonusProfit)
  const projectedZoneColor = getZoneColor(projectedBonusProfit)

  // Progress bar: 0 to TOP, clamped
  const progressPct = Math.min(Math.max(bonusProfit / TOP, 0), 1) * 100
  const floorPct = (FLOOR / TOP) * 100

  // Month label
  const [yr, mo] = current.month.split('-')
  const monthLabel = `${MONTH_NAMES[parseInt(mo) - 1]} ${yr}`

  // Profit needed to hit floor / top (after any carried shortfall)
  const revenueToFloor = Math.max(0, FLOOR - bonusProfit)
  const revenueToTop = Math.max(0, TOP - bonusProfit)

  return (
    <div className="p-4 md:p-6 max-w-2xl md:max-w-5xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Bonus Tracker</h1>
          <p className="text-xs text-[var(--color-muted)]">{monthLabel} · Updated {current.snapshot_date}</p>
        </div>
        <button
          onClick={refreshFromQB}
          disabled={refreshing}
          className="p-2 text-[var(--color-muted)] hover:text-white transition disabled:opacity-50"
          title="Pull latest numbers from QuickBooks"
        >
          <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Current Status Card */}
      <div className="bg-[var(--color-surface)] rounded-xl p-4 space-y-4">
        {/* Profit & Rate */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-[var(--color-muted)] uppercase tracking-wider">Current Profit</p>
            <p className="text-2xl font-bold">{formatCurrency(profit)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-[var(--color-muted)] uppercase tracking-wider">Bonus Rate</p>
            <p className="text-2xl font-bold" style={{ color: zoneColor }}>
              {rate > 0 ? `${(rate * 100).toFixed(1)}%` : '—'}
            </p>
          </div>
        </div>

        {/* Carried shortfall from a down month */}
        {carryover > 0 && (
          <div className="rounded-lg p-3 text-xs space-y-1" style={{ background: '#EF444415', border: '1px solid #EF444440' }}>
            <div className="flex justify-between">
              <span className="text-red-300">Shortfall carried in from a down month</span>
              <span className="font-semibold text-red-300">−{formatCurrency(carryover)}</span>
            </div>
            <div className="flex justify-between text-[var(--color-muted)]">
              <span>Profit the bonus is figured on</span>
              <span className="font-semibold text-white">{formatCurrency(bonusProfit)}</span>
            </div>
          </div>
        )}

        {/* Status badge */}
        <div className="flex items-center gap-2">
          <span className="text-xs px-2 py-1 rounded-full font-medium" style={{ background: `${zoneColor}20`, color: zoneColor }}>
            {zoneLabel}
          </span>
          {bonusProfit < FLOOR && (
            <span className="text-xs text-[var(--color-muted)]">
              {formatCurrency(revenueToFloor)} more profit to start bonus
            </span>
          )}
          {bonusProfit >= FLOOR && bonusProfit < TOP && (
            <span className="text-xs text-[var(--color-muted)]">
              {formatCurrency(revenueToTop)} more profit to hit max rate
            </span>
          )}
        </div>

        {/* Progress Bar */}
        <div className="space-y-1">
          <div className="relative h-4 rounded-full overflow-hidden" style={{ background: '#1E293B' }}>
            {/* Floor marker */}
            <div className="absolute top-0 bottom-0 w-px" style={{ left: `${floorPct}%`, background: '#475569', zIndex: 2 }} />
            {/* Fill */}
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${progressPct}%`,
                background: bonusProfit >= TOP
                  ? 'linear-gradient(90deg, #F59E0B, #22C55E)'
                  : bonusProfit >= FLOOR
                    ? 'linear-gradient(90deg, #F59E0B, #EAB308)'
                    : '#64748B',
              }}
            />
          </div>
          <div className="flex justify-between text-[10px] text-[var(--color-muted)]">
            <span>$0</span>
            <span style={{ marginLeft: `${floorPct - 10}%` }}>$14k (2%)</span>
            <span>$20k (4%)</span>
          </div>
        </div>

        {/* Revenue & Expenses */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-[var(--color-bg)] rounded-lg p-3">
            <div className="flex items-center gap-1.5 mb-1">
              <TrendingUp size={14} className="text-green-400" />
              <span className="text-xs text-[var(--color-muted)]">Revenue</span>
            </div>
            <p className="text-lg font-semibold text-green-400">{formatCurrency(current.revenue)}</p>
          </div>
          <div className="bg-[var(--color-bg)] rounded-lg p-3">
            <div className="flex items-center gap-1.5 mb-1">
              <TrendingDown size={14} className="text-red-400" />
              <span className="text-xs text-[var(--color-muted)]">Expenses</span>
            </div>
            <p className="text-lg font-semibold text-red-400">{formatCurrency(current.expenses)}</p>
          </div>
        </div>
      </div>

      {/* Projection Card */}
      {current.days_elapsed < current.days_in_month && (
        <div className="bg-[var(--color-surface)] rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <Target size={16} className="text-[var(--color-primary)]" />
            <p className="text-sm font-medium">Month-End Projection</p>
            <span className="text-xs text-[var(--color-muted)]">({current.days_elapsed} of {current.days_in_month} days)</span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <p className="text-xs text-[var(--color-muted)]">Projected Profit</p>
              <p className="text-lg font-semibold">{formatCurrency(projectedProfit)}</p>
            </div>
            <div>
              <p className="text-xs text-[var(--color-muted)]">Projected Rate</p>
              <p className="text-lg font-semibold" style={{ color: projectedZoneColor }}>
                {projectedRate > 0 ? `${(projectedRate * 100).toFixed(1)}%` : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-[var(--color-muted)]">Status</p>
              <p className="text-sm font-medium mt-1" style={{ color: projectedZoneColor }}>{projectedZoneLabel}</p>
            </div>
          </div>
        </div>
      )}

      {/* How It Works */}
      <div className="bg-[var(--color-surface)] rounded-xl p-4">
        <p className="text-sm font-medium mb-2">How It Works</p>
        <p className="text-xs text-[var(--color-muted)] leading-relaxed">
          Each month rides on company profit. Bonus kicks in at $14,000 profit (2% of your salary)
          and climbs to 4% at $20,000+. Below $14,000, no bonus that month. Calculated at month-end,
          paid the following month. Multiply the rate by your salary for your number.
        </p>
        <p className="text-xs text-[var(--color-muted)] leading-relaxed mt-2">
          Down months: if the shop finishes a month below $0, that shortfall carries into the next
          month before any bonus is figured. We have to earn it back first, and it keeps carrying
          until it's paid back. Example: one month ends at −$5,000 and the next does +$10,000. The
          bonus is figured on $5,000, not $10,000. (Starts with December 2026.)
        </p>
      </div>

      {/* Past Months */}
      {pastMonths.length > 0 && (
        <div className="bg-[var(--color-surface)] rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <Calendar size={16} className="text-[var(--color-muted)]" />
            <p className="text-sm font-medium">Past Months</p>
          </div>
          <div className="space-y-2">
            {pastMonths.map((m) => {
              const [y, mo2] = m.month.split('-')
              const mLabel = `${MONTH_NAMES[parseInt(mo2) - 1]} ${y}`
              const mCarry = carryoverFor(m, data.months)
              const mBonusProfit = m.profit - mCarry
              const mRate = getBonusRate(mBonusProfit)
              const mColor = getZoneColor(mBonusProfit)
              const mZone = getZoneLabel(mBonusProfit)
              return (
                <div key={m.month} className="flex items-center justify-between py-2 border-b border-gray-800 last:border-0">
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-medium w-16">{mLabel}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: `${mColor}20`, color: mColor }}>
                      {mZone}
                    </span>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-xs text-[var(--color-muted)]">
                      {formatCurrency(m.profit)} profit
                      {mCarry > 0 && <span className="text-red-300"> (−{formatCurrency(mCarry)} carried)</span>}
                    </span>
                    <span className="text-sm font-semibold w-12 text-right" style={{ color: mColor }}>
                      {mRate > 0 ? `${(mRate * 100).toFixed(1)}%` : '—'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
