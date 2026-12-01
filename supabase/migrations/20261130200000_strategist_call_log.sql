-- v1 Hardened PR 5: per-user Strategist uncached-call budget log (rolling 24h)

create table if not exists public.strategist_call_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  cache_key text not null,
  created_at timestamptz not null default now()
);

create index if not exists strategist_call_log_user_created_idx
  on public.strategist_call_log (user_id, created_at desc);

comment on table public.strategist_call_log is
  'Uncached Strategist Groq calls. Rolling 24h count caps free-tier budget at 5.';

alter table public.strategist_call_log enable row level security;

-- Service role (Edge) writes; users may read their own rows for diagnostics.
drop policy if exists strategist_call_log_select_own on public.strategist_call_log;
create policy strategist_call_log_select_own
  on public.strategist_call_log
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- No direct client inserts/updates/deletes — Edge uses service role.
revoke insert, update, delete on public.strategist_call_log from authenticated, anon;
grant select on public.strategist_call_log to authenticated;
grant all on public.strategist_call_log to service_role;
