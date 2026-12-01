-- v1 Hardened PR 3: additive card_intelligence bitmasks (roles + locks).
-- Encoded from card_strategy_weights in this migration; heuristics fill gaps via scripts/encode-card-intelligence.ts.

create table if not exists public.card_intelligence (
  card_id bigint primary key references public.cards (id) on delete cascade,
  role_bitmask integer not null default 0,
  lock_bitmask integer not null default 0,
  utility_score smallint,
  updated_at timestamptz not null default now(),
  constraint card_intelligence_role_bitmask_nonneg check (role_bitmask >= 0),
  constraint card_intelligence_lock_bitmask_nonneg check (lock_bitmask >= 0)
);

create index if not exists card_intelligence_role_bitmask_idx
  on public.card_intelligence using btree (role_bitmask);

create index if not exists card_intelligence_utility_score_idx
  on public.card_intelligence using btree (utility_score desc nulls last);

comment on table public.card_intelligence is
  '32-bit role/lock masks for Deck Tester hypergeo + Strategist replacement pools.';
comment on column public.card_intelligence.role_bitmask is
  'RoleFlags: STARTER=1 EXTENDER=4 HAND_TRAP=8 BOARD_BREAKER=16 ENGINE_REQUIREMENT=32 GARNET_BRICK=64 DEFENSIVE_TRAP=128 ONE_CARD_COMBO=2';
comment on column public.card_intelligence.lock_bitmask is
  'LockFlags: DARK=1 EXTRA_DECK=2 LINK=4 NORMAL_SUMMON=8 GY=16';

alter table public.card_intelligence enable row level security;

drop policy if exists card_intelligence_select_public on public.card_intelligence;
create policy card_intelligence_select_public
  on public.card_intelligence
  for select
  to anon, authenticated
  using (true);

-- Service role / migrations populate; clients are read-only.
revoke insert, update, delete on public.card_intelligence from anon, authenticated;
grant select on public.card_intelligence to anon, authenticated;

-- Seed from curated card_strategy_weights (OR-aggregate roles; max synergy → utility).
-- RoleFlags align with lib/bitmask-decoder.ts.
with mapped as (
  select
    w.card_id::bigint as card_id,
    bit_or(
      case w.role::text
        when 'Starter' then 1
        when 'Extender' then 4
        when 'Hand Trap' then 8
        when 'Board Breaker' then 16
        when 'Endboard' then 32
        when 'Chokepoint' then 32
        when 'Bait' then 32
        when 'Lock' then 128
        else 0
      end
    )::integer as role_bitmask,
    bit_or(
      case
        when w.role::text = 'Lock' then 1
        else 0
      end
    )::integer as lock_bitmask,
    greatest(
      0,
      least(
        100,
        round(max(w.synergy_weight) * 100)::integer
      )
    )::smallint as utility_score
  from public.card_strategy_weights w
  where w.card_id ~ '^[0-9]+$'
  group by w.card_id::bigint
)
insert into public.card_intelligence (
  card_id,
  role_bitmask,
  lock_bitmask,
  utility_score,
  updated_at
)
select
  m.card_id,
  m.role_bitmask,
  m.lock_bitmask,
  m.utility_score,
  now()
from mapped m
inner join public.cards c on c.id = m.card_id
on conflict (card_id) do update
set
  role_bitmask = excluded.role_bitmask | card_intelligence.role_bitmask,
  lock_bitmask = excluded.lock_bitmask | card_intelligence.lock_bitmask,
  utility_score = greatest(
    coalesce(card_intelligence.utility_score, 0),
    coalesce(excluded.utility_score, 0)
  ),
  updated_at = now();
