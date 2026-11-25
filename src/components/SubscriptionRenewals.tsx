import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { toast } from './Toast'
import { CalendarClock, Plus, X } from 'lucide-react'

// Yearly tool & software renewals (scan tools, key tools, programming subs).
// Data: public.fin_subscriptions (term='yearly'); renewal date = `expires`.

type Category = 'scan_tool' | 'key_tool' | 'programming' | 'service_info' | 'other'

interface Sub {
  id: string
  vendor: string
  category: Category | null
  cost: number
  expires: string | null
  note: string | null
  oem: string | null
  service_line: string | null
  pool: string
}

const CATEGORY_LABEL: Record<Category, string> = {
  scan_tool: 'Scan tool',
  key_tool: 'Key tool',
  programming: 'Programming',
  service_info: 'Service info',
  other: 'Other',
}

const FILTERS: { key: 'all' | Category; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'scan_tool', label: 'Scan tools' },
  { key: 'key_tool', label: 'Key tools' },
  { key: 'programming', label: 'Programming' },
]

const fmt = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

function daysUntil(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const due = new Date(y, m - 1, d)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((due.getTime() - today.getTime()) / 86400000)
}

function fmtDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function addYear(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function dueLabel(expires: string | null): { text: string; cls: string } {
  if (!expires) return { text: 'Set renewal date', cls: 'text-[var(--color-muted)] italic' }
  const n = daysUntil(expires)
  if (n < 0) return { text: `${fmtDate(expires)} · ${-n}d overdue`, cls: 'text-red-400 font-semibold' }
  if (n === 0) return { text: `${fmtDate(expires)} · due today`, cls: 'text-red-400 font-semibold' }
  if (n <= 30) return { text: `${fmtDate(expires)} · ${n}d`, cls: 'text-amber-400 font-semibold' }
  return { text: `${fmtDate(expires)} · ${n}d`, cls: 'text-[var(--color-muted)]' }
}

const EMPTY = { vendor: '', category: 'scan_tool' as Category, cost: '', expires: '', note: '' }

export default function SubscriptionRenewals({ onChanged }: { onChanged?: () => void }) {
  const [subs, setSubs] = useState<Sub[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'all' | Category>('all')
  const [editingId, setEditingId] = useState<string | 'new' | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)

  async function load() {
    const { data, error } = await supabase
      .from('fin_subscriptions')
      .select('id,vendor,category,cost,expires,note,oem,service_line,pool')
      .eq('term', 'yearly')
    if (error) {
      toast('Could not load renewals: ' + error.message)
    } else {
      setSubs((data || []) as Sub[])
    }
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  const sorted = useMemo(() => {
    const list = subs.filter(s => filter === 'all' || s.category === filter)
    return list.sort((a, b) => {
      if (a.expires && b.expires) return a.expires.localeCompare(b.expires)
      if (a.expires) return -1
      if (b.expires) return 1
      return b.cost - a.cost
    })
  }, [subs, filter])

  const totals = useMemo(() => {
    const all = subs.reduce((s, x) => s + x.cost, 0)
    const tools = subs.filter(x => x.category === 'scan_tool' || x.category === 'key_tool').reduce((s, x) => s + x.cost, 0)
    const due = subs.filter(x => x.expires && daysUntil(x.expires) <= 60)
    return { all, tools, dueCost: due.reduce((s, x) => s + x.cost, 0), dueCount: due.length }
  }, [subs])

  function startEdit(s: Sub) {
    setEditingId(s.id)
    setForm({
      vendor: s.vendor,
      category: (s.category || 'other') as Category,
      cost: String(s.cost),
      expires: s.expires || '',
      note: s.note || '',
    })
  }

  function startNew() {
    setEditingId('new')
    setForm({ ...EMPTY, category: filter === 'all' ? 'scan_tool' : filter })
  }

  async function save(extra?: { expires?: string }) {
    const cost = Number(form.cost)
    if (!form.vendor.trim()) return toast('Enter a name')
    if (!Number.isFinite(cost) || cost < 0) return toast('Enter a valid yearly cost')
    setSaving(true)
    const isProg = form.category === 'programming'
    const row: Record<string, unknown> = {
      vendor: form.vendor.trim(),
      category: form.category,
      cost,
      expires: (extra?.expires ?? form.expires) || null,
      note: form.note.trim() || null,
      updated_at: new Date().toISOString(),
    }
    let error
    if (editingId === 'new') {
      row.term = 'yearly'
      row.pool = isProg ? 'programming' : 'shared'
      row.service_line = isProg ? 'programming' : null
      ;({ error } = await supabase.from('fin_subscriptions').insert(row))
    } else {
      const current = subs.find(s => s.id === editingId)
      // keep the programming section in sync if category changes
      if (current && (current.category === 'programming') !== isProg) {
        row.pool = isProg ? 'programming' : 'shared'
        row.service_line = isProg ? 'programming' : null
      }
      ;({ error } = await supabase.from('fin_subscriptions').update(row).eq('id', editingId!))
    }
    setSaving(false)
    if (error) return toast('Save failed: ' + error.message)
    toast(extra?.expires ? `Marked renewed — next due ${fmtDate(extra.expires)}` : 'Saved')
    setEditingId(null)
    await load()
    onChanged?.()
  }

  async function remove() {
    if (editingId === 'new' || !editingId) return
    const s = subs.find(x => x.id === editingId)
    if (!confirm(`Delete ${s?.vendor}? This removes it from the yearly costs.`)) return
    const { error } = await supabase.from('fin_subscriptions').delete().eq('id', editingId)
    if (error) return toast('Delete failed: ' + error.message)
    toast('Deleted')
    setEditingId(null)
    await load()
    onChanged?.()
  }

  const editor = (
    <div className="bg-[var(--color-bg)] rounded-lg p-3 space-y-2 border border-[var(--color-primary)]/40">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold">{editingId === 'new' ? 'Add renewal' : 'Edit renewal'}</p>
        <button onClick={() => setEditingId(null)} className="p-1 text-[var(--color-muted)]" aria-label="Close"><X size={16} /></button>
      </div>
      <input
        value={form.vendor}
        onChange={e => setForm({ ...form, vendor: e.target.value })}
        placeholder="Tool or software (e.g. Autel Ultra)"
        className="w-full bg-[var(--color-surface)] rounded-md px-3 py-2 text-sm min-h-[40px]"
      />
      <div className="grid grid-cols-2 gap-2">
        <select
          value={form.category}
          onChange={e => setForm({ ...form, category: e.target.value as Category })}
          className="bg-[var(--color-surface)] rounded-md px-2 py-2 text-sm min-h-[40px]"
        >
          {(Object.keys(CATEGORY_LABEL) as Category[]).map(c => (
            <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
          ))}
        </select>
        <input
          value={form.cost}
          onChange={e => setForm({ ...form, cost: e.target.value.replace(/[^0-9.]/g, '') })}
          inputMode="decimal"
          placeholder="$ per year"
          className="bg-[var(--color-surface)] rounded-md px-3 py-2 text-sm min-h-[40px]"
        />
      </div>
      <label className="block text-[10px] text-[var(--color-muted)] uppercase tracking-wider">Renewal / expiration date</label>
      <input
        type="date"
        value={form.expires}
        onChange={e => setForm({ ...form, expires: e.target.value })}
        className="w-full bg-[var(--color-surface)] rounded-md px-3 py-2 text-sm min-h-[40px]"
      />
      <input
        value={form.note}
        onChange={e => setForm({ ...form, note: e.target.value })}
        placeholder="Note (serial #, account, who renews it)"
        className="w-full bg-[var(--color-surface)] rounded-md px-3 py-2 text-sm min-h-[40px]"
      />
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          disabled={saving}
          onClick={() => save()}
          className="px-4 py-2 rounded-md bg-[var(--color-primary)] text-white text-sm font-semibold min-h-[40px] disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
        {editingId !== 'new' && form.expires && (
          <button
            disabled={saving}
            onClick={() => save({ expires: addYear(form.expires) })}
            className="px-4 py-2 rounded-md bg-green-600/20 text-green-400 text-sm font-semibold min-h-[40px]"
          >
            Mark renewed (+1 yr)
          </button>
        )}
        {editingId !== 'new' && (
          <button onClick={remove} className="px-4 py-2 rounded-md text-red-400 text-sm min-h-[40px] ml-auto">
            Delete
          </button>
        )}
      </div>
    </div>
  )

  return (
    <div className="bg-[var(--color-surface)] rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarClock size={16} className="text-[var(--color-primary)]" />
          <h2 className="text-sm font-semibold uppercase tracking-wider">Tool & Software Renewals</h2>
        </div>
        <button
          onClick={startNew}
          className="flex items-center gap-1 px-3 py-1 text-xs rounded-md bg-[var(--color-primary)] text-white min-h-[32px]"
        >
          <Plus size={14} /> Add
        </button>
      </div>

      <div className="bg-[var(--color-bg)] rounded-lg p-3 grid grid-cols-3 gap-2 text-center">
        <div>
          <p className="text-[9px] text-[var(--color-muted)]">All Yearly</p>
          <p className="text-xs font-semibold">{fmt(totals.all)}/yr</p>
        </div>
        <div>
          <p className="text-[9px] text-[var(--color-muted)]">Scan + Key Tools</p>
          <p className="text-xs font-semibold">{fmt(totals.tools)}/yr</p>
        </div>
        <div>
          <p className="text-[9px] text-[var(--color-muted)]">Due in 60 Days</p>
          <p className={`text-xs font-semibold ${totals.dueCount ? 'text-amber-400' : ''}`}>
            {totals.dueCount ? `${fmt(totals.dueCost)} (${totals.dueCount})` : '—'}
          </p>
        </div>
      </div>

      <div className="flex gap-1 flex-wrap">
        {FILTERS.map(f => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`px-3 py-1 text-xs rounded-md min-h-[32px] transition-colors ${
              filter === f.key ? 'bg-[var(--color-primary)] text-white' : 'bg-[var(--color-bg)] text-[var(--color-muted)]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {editingId === 'new' && editor}

      {loading ? (
        <p className="text-xs text-[var(--color-muted)]">Loading…</p>
      ) : sorted.length === 0 ? (
        <p className="text-xs text-[var(--color-muted)]">Nothing here yet. Tap Add.</p>
      ) : (
        <div className="space-y-1">
          {sorted.map(s =>
            editingId === s.id ? (
              <div key={s.id}>{editor}</div>
            ) : (
              <button
                key={s.id}
                onClick={() => startEdit(s)}
                className="w-full text-left bg-[var(--color-bg)] rounded-lg px-3 py-2 flex items-center justify-between gap-3 min-h-[48px]"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{s.vendor}</p>
                  <p className="text-[10px] text-[var(--color-muted)] truncate">
                    {CATEGORY_LABEL[(s.category || 'other') as Category]}
                    {s.note ? ` · ${s.note}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold">{fmt(s.cost)}/yr</p>
                  <p className={`text-[10px] ${dueLabel(s.expires).cls}`}>{dueLabel(s.expires).text}</p>
                </div>
              </button>
            )
          )}
        </div>
      )}
    </div>
  )
}
