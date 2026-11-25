-- 008: Tool & software renewal tracking on fin_subscriptions
-- Adds a category so scan tools, key tools and programming software can be grouped,
-- lets the owner (Sean) add/edit/delete subscriptions from the Financial Advisor page,
-- and fixes Hexprog's yearly cost ($500 -> $350, per Sean 2026-11-24).
-- Renewal date uses the existing `expires` column.

alter table public.fin_subscriptions add column if not exists category text;

update public.fin_subscriptions set category = case
  when service_line = 'programming' then 'programming'
  when note ilike '%key tool%' then 'key_tool'
  when note ilike '%scan tool%' then 'scan_tool'
  when term = 'monthly' then 'service_info'
  else 'other'
end
where category is null;

alter table public.fin_subscriptions
  drop constraint if exists fin_subscriptions_category_check;
alter table public.fin_subscriptions
  add constraint fin_subscriptions_category_check
  check (category in ('scan_tool','key_tool','programming','service_info','other'));

update public.fin_subscriptions set cost = 350, updated_at = now()
where vendor = 'Hexprog' and term = 'yearly';

-- Owner can manage subscriptions (read policy owner_read already exists)
drop policy if exists owner_insert on public.fin_subscriptions;
drop policy if exists owner_update on public.fin_subscriptions;
drop policy if exists owner_delete on public.fin_subscriptions;
create policy owner_insert on public.fin_subscriptions for insert to authenticated
  with check (auth.uid() = '095969b8-e5da-45a1-a26e-483fac0cc94c'::uuid);
create policy owner_update on public.fin_subscriptions for update to authenticated
  using (auth.uid() = '095969b8-e5da-45a1-a26e-483fac0cc94c'::uuid)
  with check (auth.uid() = '095969b8-e5da-45a1-a26e-483fac0cc94c'::uuid);
create policy owner_delete on public.fin_subscriptions for delete to authenticated
  using (auth.uid() = '095969b8-e5da-45a1-a26e-483fac0cc94c'::uuid);
