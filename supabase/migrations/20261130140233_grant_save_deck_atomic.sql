-- v1 Hardened PR 3: grant save_deck_atomic to authenticated
grant execute on function public.save_deck_atomic(uuid, text, jsonb, text, boolean, text) to authenticated;
