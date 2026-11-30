-- v1 Hardened PR 3: Strategist replacement pool + atomic JSON deck save (part 1/3).
-- Keeps decks.cards JSONB short-term (no deck_cards rewrite).

alter table public.decks
  add column if not exists deck_hash text;

comment on column public.decks.deck_hash is
  'Optional content hash for Strategist/cache; populated by save_deck_atomic when provided.';
