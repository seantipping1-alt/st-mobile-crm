import type { Context } from '@netlify/functions'
import { loadFinalProfits, bonusFields } from '../lib/bonusSnapshot'

const QB_API_BASE = 'https://quickbooks.api.intuit.com/v3'

async function getTokens(supabaseUrl: string, supabaseKey: string) {
  const response = await fetch(
    `${supabaseUrl}/rest/v1/qb_tokens?order=updated_at.desc&limit=1`,
    {
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Accept': 'application/json',
      },
    }
  )
  if (!response.ok) throw new Error(`Failed to fetch tokens: ${await response.text()}`)
  const tokens = await response.json()
  return tokens.length ? tokens[0] : null
}

async function refreshAccessToken(
  tokenRecord: any,
  supabaseUrl: string,
  supabaseKey: string,
  clientId: string,
  clientSecret: string
) {
  const basicAuth = btoa(`${clientId}:${clientSecret}`)
  const response = await fetch('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokenRecord.refresh_token,
    }),
  })
  if (!response.ok) throw new Error(`Token refresh failed: ${await response.text()}`)

  const tokens = await response.json()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + tokens.expires_in * 1000).toISOString()
  const refreshTokenExpiresAt = tokens.x_refresh_token_expires_in
    ? new Date(now.getTime() + tokens.x_refresh_token_expires_in * 1000).toISOString()
    : null

  await fetch(`${supabaseUrl}/rest/v1/qb_tokens?id=eq.${tokenRecord.id}`, {
    method: 'PATCH',
    headers: {
      'apikey': supabaseKey,
      'Authorization': `Bearer ${supabaseKey}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=minimal',
    },
    body: JSON.stringify({
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: expiresAt,
      refresh_token_expires_at: refreshTokenExpiresAt,
      updated_at: now.toISOString(),
    }),
  })

  return tokens.access_token
}

async function getValidAccessToken(supabaseUrl: string, supabaseKey: string, clientId: string, clientSecret: string) {
  const tokenRecord = await getTokens(supabaseUrl, supabaseKey)
  if (!tokenRecord) throw new Error('QuickBooks not connected')

  let accessToken = tokenRecord.access_token
  const expiresAt = new Date(tokenRecord.expires_at)
  const now = new Date()
  const bufferMs = 5 * 60 * 1000

  if (now.getTime() >= expiresAt.getTime() - bufferMs) {
    accessToken = await refreshAccessToken(tokenRecord, supabaseUrl, supabaseKey, clientId, clientSecret)
  }

  return { accessToken, realmId: tokenRecord.realm_id }
}

export default async (request: Request, _context: Context) => {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405, headers: { 'Content-Type': 'application/json' },
    })
  }

  const supabaseUrl = Netlify.env.get('SUPABASE_URL')
  const supabaseKey = Netlify.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const clientId = Netlify.env.get('QB_CLIENT_ID')
  const clientSecret = Netlify.env.get('QB_CLIENT_SECRET')

  if (!supabaseUrl || !supabaseKey || !clientId || !clientSecret) {
    return new Response(JSON.stringify({ error: 'Missing env vars' }), {
      status: 500, headers: { 'Content-Type': 'application/json' },
    })
  }

  try {
    const { accessToken, realmId } = await getValidAccessToken(supabaseUrl, supabaseKey, clientId, clientSecret)

    const now = new Date()
    const year = now.getUTCFullYear()
    const month = now.getUTCMonth() // 0-indexed
    const today = now.toISOString().split('T')[0]
    const dayOfMonth = now.getUTCDate()

    async function pullPL(y: number, m: number) {
      const startDate = `${y}-${String(m + 1).padStart(2, '0')}-01`
      const lastDay = new Date(y, m + 1, 0).getDate()
      const endDate = `${y}-${String(m + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
      const plUrl = `${QB_API_BASE}/company/${realmId}/reports/ProfitAndLoss?start_date=${startDate}&end_date=${endDate}&accounting_method=Accrual&minorversion=65`
      const plRes = await fetch(plUrl, {
        headers: { 'Authorization': `Bearer ${accessToken}`, 'Accept': 'application/json' },
      })
      if (!plRes.ok) return { ok: false as const, status: plRes.status, lastDay }
      const plData = await plRes.json()
      let revenue = 0, netIncome = 0
      for (const row of (plData?.Rows?.Row || [])) {
        if (row.group === 'Income' && row.Summary) {
          revenue = parseFloat(row.Summary.ColData?.[1]?.value || '0')
        } else if (row.group === 'NetIncome' && row.Summary) {
          netIncome = parseFloat(row.Summary.ColData?.[1]?.value || '0')
        }
      }
      return { ok: true as const, revenue, profit: netIncome, expenses: revenue - netIncome, lastDay }
    }

    async function upsertSnapshot(snapshot: Record<string, unknown>) {
      return fetch(`${supabaseUrl}/rest/v1/bonus_snapshots?on_conflict=month,snapshot_date`, {
        method: 'POST',
        headers: {
          'apikey': supabaseKey!,
          'Authorization': `Bearer ${supabaseKey}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal,resolution=merge-duplicates',
        },
        body: JSON.stringify(snapshot),
      })
    }

    // Final profit per month (Dec 2026 on) — feeds the down-month carryover.
    const profitByMonth = await loadFinalProfits(supabaseUrl, supabaseKey)

    // Re-snapshot previous month for the first 10 days of each new month
    // (catches late QB categorization, weekend delays, backdated transactions).
    // Done BEFORE the current month so its final number feeds this month's carryover.
    if (dayOfMonth <= 10) {
      const prevDate = new Date(year, month - 1, 1)
      const prevYear = prevDate.getFullYear()
      const prevMonth = prevDate.getMonth()
      const prevMonthKey = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}`
      const prev = await pullPL(prevYear, prevMonth)
      if (prev.ok) {
        const prevRes = await upsertSnapshot({
          month: prevMonthKey,
          snapshot_date: today,
          revenue: prev.revenue,
          expenses: prev.expenses,
          profit: prev.profit,
          ...bonusFields(profitByMonth, prevMonthKey, prev.profit),
          days_elapsed: prev.lastDay,
          days_in_month: prev.lastDay,
        })
        if (!prevRes.ok) {
          console.error('Previous month snapshot upsert failed:', await prevRes.text().catch(() => 'unknown'))
        } else {
          profitByMonth[prevMonthKey] = prev.profit
          console.log(`Re-snapshotted previous month ${prevMonthKey} (day ${dayOfMonth} of new month)`)
        }
      } else {
        console.warn('Could not pull previous month P&L:', prev.status)
      }
    }

    // Live P&L for current month
    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`
    const cur = await pullPL(year, month)
    if (!cur.ok) throw new Error(`P&L report error: ${cur.status}`)
    const snapshotRes = await upsertSnapshot({
      month: monthKey,
      snapshot_date: today,
      revenue: cur.revenue,
      expenses: cur.expenses,
      profit: cur.profit,
      ...bonusFields(profitByMonth, monthKey, cur.profit),
      days_elapsed: dayOfMonth,
      days_in_month: cur.lastDay,
    })
    if (!snapshotRes.ok) {
      console.error('Bonus snapshot upsert failed:', await snapshotRes.text().catch(() => 'unknown'))
    }

    // Now return all months (same as bonus-data endpoint)
    const { data: snapshots, error } = await (await import('@supabase/supabase-js')).createClient(supabaseUrl, supabaseKey)
      .from('bonus_snapshots')
      .select('*')
      .order('month', { ascending: false })
      .order('snapshot_date', { ascending: false })
      .limit(365)

    if (error) throw error

    const byMonth: Record<string, any> = {}
    for (const snap of (snapshots || [])) {
      if (!byMonth[snap.month]) {
        byMonth[snap.month] = snap
      }
    }

    const months = Object.values(byMonth)
      .sort((a: any, b: any) => b.month.localeCompare(a.month))
      .slice(0, 12)

    return new Response(JSON.stringify({ months }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (err: any) {
    console.error('Bonus refresh error:', err.message)
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { 'Content-Type': 'application/json' },
    })
  }
}
