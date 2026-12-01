-- v1 Hardened PR 3: save_deck_atomic RPC (JSON decks)

create or replace function public.save_deck_atomic(
  p_deck_id uuid,
  p_title text,
  p_cards_json jsonb,
  p_mode text default 'Master Duel',
  p_is_pinned boolean default false,
  p_deck_hash text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_result public.decks;
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_cards jsonb := coalesce(
    p_cards_json,
    jsonb_build_object(
      'main', '[]'::jsonb,
      'extra', '[]'::jsonb,
      'side', '[]'::jsonb
    )
  );
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if v_title is null then
    raise exception 'title required' using errcode = '22023';
  end if;

  if jsonb_typeof(v_cards) <> 'object' then
    raise exception 'cards_json must be an object' using errcode = '22023';
  end if;

  insert into public.decks as d (
    id,
    user_id,
    name,
    cards,
    mode,
    is_pinned,
    deck_hash,
    updated_at
  )
  values (
    p_deck_id,
    v_user,
    v_title,
    v_cards,
    coalesce(nullif(btrim(p_mode), ''), 'Master Duel'),
    coalesce(p_is_pinned, false),
    p_deck_hash,
    now()
  )
  on conflict (id) do update
  set
    name = excluded.name,
    cards = excluded.cards,
    mode = excluded.mode,
    is_pinned = excluded.is_pinned,
    deck_hash = coalesce(excluded.deck_hash, d.deck_hash),
    updated_at = now()
  where d.user_id = v_user
  returning * into v_result;

  if v_result.id is null then
    raise exception 'deck not found or not owned' using errcode = 'P0002';
  end if;

  return to_jsonb(v_result);
end;
$$;
