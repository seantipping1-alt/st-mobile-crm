-- 010: Down-month carryover for the bonus (starts with December 2026).
-- carryover_in   = shortfall from earlier negative months still owed coming into this month
-- adjusted_profit = profit - carryover_in (what the bonus rate is figured on)
alter table public.bonus_snapshots
  add column if not exists carryover_in numeric not null default 0,
  add column if not exists adjusted_profit numeric;

-- Existing rows: nothing was owed, so adjusted = profit.
update public.bonus_snapshots set adjusted_profit = profit where adjusted_profit is null;
