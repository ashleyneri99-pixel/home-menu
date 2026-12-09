
begin;
create table if not exists public.menu_sync (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object'
    and payload ?& array['rows','planner','menu']
    and octet_length(payload::text) <= 1000000
  ),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
alter table public.menu_sync enable row level security;
revoke all on table public.menu_sync from anon, authenticated;
grant select, insert, update on table public.menu_sync to authenticated;
create policy menu_sync_read on public.menu_sync for select to authenticated
  using (owner_id = (select auth.uid()));
create policy menu_sync_create on public.menu_sync for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy menu_sync_update on public.menu_sync for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
commit;
