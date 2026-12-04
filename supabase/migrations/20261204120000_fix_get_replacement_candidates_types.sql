-- Fix get_replacement_candidates PL/pgSQL RETURN QUERY column type alignment.
-- public.cards.id is integer (int4) in live schemas while returns table declares
-- card_id bigint (int8), causing PostgreSQL 42804:
-- "structure of query does not match function result type".
-- Cast every returned column explicitly to match the declared output signature.

create or replace function public.get_replacement_candidates(
  p_deck_id uuid,
  p_needed_role_mask integer,
  p_avoid_lock_mask integer default 0,
  p_limit integer default 8
)
returns table (
  card_id bigint,
  name text,
  role_bitmask integer,
  lock_bitmask integer,
  utility_score smallint,
  archetype text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_cards jsonb;
  v_mode text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 8), 24));
  v_needed integer := coalesce(p_needed_role_mask, 0);
  v_avoid integer := coalesce(p_avoid_lock_mask, 0);
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select d.cards, d.mode::text
  into v_cards, v_mode
  from public.decks d
  where d.id = p_deck_id
    and d.user_id = v_user;

  if not found then
    raise exception 'deck not found or not owned' using errcode = 'P0002';
  end if;

  if v_needed = 0 then
    return;
  end if;

  return query
  with deck_ids as (
    select distinct (elem->>'id')::bigint as id
    from jsonb_array_elements(
      case
        when jsonb_typeof(coalesce(v_cards->'main', '[]'::jsonb)) = 'array'
          then coalesce(v_cards->'main', '[]'::jsonb)
        else '[]'::jsonb
      end
      || case
        when jsonb_typeof(coalesce(v_cards->'extra', '[]'::jsonb)) = 'array'
          then coalesce(v_cards->'extra', '[]'::jsonb)
        else '[]'::jsonb
      end
      || case
        when jsonb_typeof(coalesce(v_cards->'side', '[]'::jsonb)) = 'array'
          then coalesce(v_cards->'side', '[]'::jsonb)
        else '[]'::jsonb
      end
    ) as elem
    where (elem->>'id') ~ '^[0-9]+$'
  ),
  forbidden as (
    select lower(b.card_name::text) as card_name
    from public.master_duel_banlist b
    where coalesce(v_mode, 'Master Duel') ilike '%master%'
      and b.ban_status = 'Forbidden'
  )
  select
    c.id::bigint as card_id,
    c.name::text as name,
    ci.role_bitmask::integer as role_bitmask,
    ci.lock_bitmask::integer as lock_bitmask,
    ci.utility_score::smallint as utility_score,
    c.archetype::text as archetype
  from public.card_intelligence ci
  inner join public.cards c on c.id::bigint = ci.card_id
  where (ci.role_bitmask & v_needed) <> 0
    and (ci.lock_bitmask & v_avoid) = 0
    and not exists (select 1 from deck_ids d where d.id = c.id::bigint)
    and not exists (
      select 1 from forbidden f where f.card_name = lower(c.name::text)
    )
  order by
    ci.utility_score desc nulls last,
    c.name::text asc
  limit v_limit;
end;
$$;

revoke all on function public.get_replacement_candidates(uuid, integer, integer, integer) from public;
grant execute on function public.get_replacement_candidates(uuid, integer, integer, integer) to authenticated;
