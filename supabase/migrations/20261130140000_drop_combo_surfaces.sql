-- v1 Hardened PR 3: remove combo board + Facts Brain combo_templates surfaces.
-- Non-destructive to decks/cards/meta. Live decks.cards JSON untouched.

drop table if exists public.deck_combo_lines cascade;
drop table if exists public.combo_templates cascade;

comment on schema public is
  'PR3: deck_combo_lines and combo_templates dropped; strategist uses card_intelligence + RPCs.';
