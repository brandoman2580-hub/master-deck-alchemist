-- v1 Hardened PR 3: revoke default public execute on save_deck_atomic
revoke all on function public.save_deck_atomic(uuid, text, jsonb, text, boolean, text) from public;
