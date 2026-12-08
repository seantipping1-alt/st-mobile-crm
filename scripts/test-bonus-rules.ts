// Quick check of the down-month carryover rule. Run: npx tsx scripts/test-bonus-rules.ts
import { getCarryoverIn, getBonusProfit } from '../src/lib/bonusRules'

let fails = 0
function check(label: string, got: number, want: number) {
  const ok = Math.abs(got - want) < 0.005
  if (!ok) fails++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: got ${got}, want ${want}`)
}

// Sean's example: one month -5,000, next +10,000 -> figured on 5,000 -> no bonus
let p: Record<string, number> = { '2026-12': -5000, '2027-01': 10000 }
let r = getBonusProfit(p, '2027-01', 10000)
check('example carryover', r.carryoverIn, 5000)
check('example adjusted', r.adjustedProfit, 5000)
check('example rate (under $14k floor)', r.bonusRate, 0)

// Stacking: Dec -5k, Jan +3k (still 2k short), Feb +10k -> 8k
p = { '2026-12': -5000, '2027-01': 3000, '2027-02': 10000 }
check('Jan carry', getCarryoverIn(p, '2027-01'), 5000)
check('Feb carry (still owed)', getCarryoverIn(p, '2027-02'), 2000)
check('Feb adjusted', getBonusProfit(p, '2027-02', 10000).adjustedProfit, 8000)

// Two negative months in a row add up
p = { '2026-12': -5000, '2027-01': -3000, '2027-02': 30000 }
check('back-to-back negatives', getCarryoverIn(p, '2027-02'), 8000)
check('rate on 22k after payback = 4%', getBonusProfit(p, '2027-02', 30000).bonusRate, 0.04)

// Fully paid back -> nothing carries
p = { '2026-12': -5000, '2027-01': 20000, '2027-02': 15000 }
check('paid back, nothing carries', getCarryoverIn(p, '2027-02'), 0)
check('Jan adjusted 15k -> 2.33%', Math.round(getBonusProfit(p, '2027-01', 20000).bonusRate * 10000) / 10000, 0.0233)

// November 2026 ignored; December gets no carryover
p = { '2026-11': -9782, '2026-12': 10708 }
check('Nov ignored -> Dec carry 0', getCarryoverIn(p, '2026-12'), 0)
check('earlier months ignored', getCarryoverIn({ '2026-11': -9782 }, '2027-01'), 0)

// Year rollover still walks months correctly
p = { '2026-12': -1000, '2027-01': 0, '2027-02': 0, '2027-12': 0 }
check('carries across a year with flat months', getCarryoverIn(p, '2028-01'), 1000)

console.log(fails ? `\n${fails} FAILED` : '\nAll passed')
process.exit(fails ? 1 : 0)
