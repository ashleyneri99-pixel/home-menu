begin;

alter table public.menu_sync add column if not exists telegram_days jsonb;
alter table public.menu_sync drop constraint if exists telegram_days_size;
alter table public.menu_sync add constraint telegram_days_size check (
  telegram_days is null or (jsonb_typeof(telegram_days) = 'object'
    and octet_length(telegram_days::text) <= 2000000)
);

create table if not exists public.telegram_connections (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  telegram_id bigint not null unique,
  account_label text not null,
  timezone text not null default 'Europe/Moscow'
);

create table if not exists public.telegram_pairing (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  code uuid not null unique default gen_random_uuid(),
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  telegram_id bigint,
  account_label text
);

alter table public.telegram_connections enable row level security;
alter table public.telegram_pairing enable row level security;
revoke all on public.telegram_connections, public.telegram_pairing from public, anon, authenticated;
grant select, insert, update, delete on public.telegram_connections, public.telegram_pairing to service_role;
grant select on public.menu_sync to service_role;

create or replace function public.confirm_telegram_connection(
  profile_id uuid, pairing_code uuid, expected_telegram_id bigint, zone text
) returns boolean language plpgsql set search_path = '' as $$
declare
  candidate public.telegram_pairing%rowtype;
begin
  delete from public.telegram_pairing
   where owner_id = profile_id and code = pairing_code
     and telegram_id = expected_telegram_id and expires_at > now()
   returning * into candidate;
  if not found then return false; end if;

  insert into public.telegram_connections (owner_id, telegram_id, account_label, timezone)
  values (profile_id, candidate.telegram_id, candidate.account_label, zone)
  on conflict (owner_id) do update set
    telegram_id = excluded.telegram_id, account_label = excluded.account_label,
    timezone = excluded.timezone;
  return true;
end;
$$;

create or replace function public.disconnect_telegram(profile_id uuid)
returns void language sql set search_path = '' as $$
  delete from public.telegram_pairing where owner_id = profile_id;
  delete from public.telegram_connections where owner_id = profile_id;
$$;

revoke all on function public.confirm_telegram_connection(uuid,uuid,bigint,text) from public, anon, authenticated;
revoke all on function public.disconnect_telegram(uuid) from public, anon, authenticated;
grant execute on function public.confirm_telegram_connection(uuid,uuid,bigint,text) to service_role;
grant execute on function public.disconnect_telegram(uuid) to service_role;

commit;
