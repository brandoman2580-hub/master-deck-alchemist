-- T-13 / hand-trap chip: scrub poisoned HAND_TRAP bits and restore real staples.
-- Live card_intelligence had ~4500+ false HAND_TRAP (bit 8) tags, so after the
-- top staples were already in a deck, get_replacement_candidates returned
-- Tearlaments Cryme-style normal traps / unrelated monsters as "hand traps".

-- 1) Expand curated MASTER_DUEL Hand Trap staples (skip Solemn — not hand traps).
INSERT INTO public.card_strategy_weights (card_id, format, strategy, role, synergy_weight, is_boss)
SELECT c.id::text, 'MASTER_DUEL', v.strategy::public.yugioh_play_strategy, 'Hand Trap'::public.card_role_tag, v.weight, false
FROM (
  VALUES
    ('Ash Blossom & Joyous Spring', 'Control', 0.97),
    ('Maxx "C"', 'Control', 0.96),
    ('Infinite Impermanence', 'Control', 0.96),
    ('Droll & Lock Bird', 'Control', 0.93),
    ('Nibiru, the Primal Being', 'Control', 0.91),
    ('Effect Veiler', 'Control', 0.86),
    ('Ghost Ogre & Snow Rabbit', 'Control', 0.88),
    ('Ghost Belle & Haunted Mansion', 'Control', 0.86),
    ('Ghost Mourner & Moonlit Chill', 'Control', 0.82),
    ('Skull Meister', 'Control', 0.78),
    ('Dimension Shifter', 'Control', 0.90),
    ('Fantastical Dragon Phantazmay', 'Control', 0.84),
    ('Mulcharmy Fuwalos', 'Control', 0.93),
    ('Mulcharmy Purulia', 'Control', 0.93),
    ('Mulcharmy Meowls', 'Control', 0.90),
    ('Dominus Impulse', 'Control', 0.88),
    ('Dominus Purge', 'Control', 0.86)
) AS v(card_name, strategy, weight)
JOIN public.cards c ON c.name = v.card_name
ON CONFLICT (card_id, format, strategy, role) DO UPDATE
SET
  synergy_weight = EXCLUDED.synergy_weight,
  is_boss = EXCLUDED.is_boss;

-- Same staples for TCG format when that format is used.
INSERT INTO public.card_strategy_weights (card_id, format, strategy, role, synergy_weight, is_boss)
SELECT c.id::text, 'TCG', v.strategy::public.yugioh_play_strategy, 'Hand Trap'::public.card_role_tag, v.weight, false
FROM (
  VALUES
    ('Ash Blossom & Joyous Spring', 'Control', 0.97),
    ('Maxx "C"', 'Control', 0.96),
    ('Infinite Impermanence', 'Control', 0.96),
    ('Droll & Lock Bird', 'Control', 0.93),
    ('Nibiru, the Primal Being', 'Control', 0.91),
    ('Effect Veiler', 'Control', 0.86),
    ('Ghost Ogre & Snow Rabbit', 'Control', 0.88),
    ('Ghost Belle & Haunted Mansion', 'Control', 0.86),
    ('Ghost Mourner & Moonlit Chill', 'Control', 0.82),
    ('Skull Meister', 'Control', 0.78),
    ('Dimension Shifter', 'Control', 0.90),
    ('Fantastical Dragon Phantazmay', 'Control', 0.84),
    ('Mulcharmy Fuwalos', 'Control', 0.93),
    ('Mulcharmy Purulia', 'Control', 0.93),
    ('Mulcharmy Meowls', 'Control', 0.90),
    ('Dominus Impulse', 'Control', 0.88),
    ('Dominus Purge', 'Control', 0.86)
) AS v(card_name, strategy, weight)
JOIN public.cards c ON c.name = v.card_name
ON CONFLICT (card_id, format, strategy, role) DO UPDATE
SET
  synergy_weight = EXCLUDED.synergy_weight,
  is_boss = EXCLUDED.is_boss;

-- Drop mis-tagged Solemn counters from Hand Trap weights if present.
DELETE FROM public.card_strategy_weights w
USING public.cards c
WHERE w.card_id = c.id::text
  AND c.name IN ('Solemn Judgment', 'Solemn Strike')
  AND w.role = 'Hand Trap'::public.card_role_tag;

-- 2) Clear every HAND_TRAP bit, then restore only text-verified + curated cards.
UPDATE public.card_intelligence
SET role_bitmask = (role_bitmask & ~8);

-- Curated Hand Trap weights (upsert so missing intelligence rows are created)
WITH curated AS (
  SELECT
    w.card_id::bigint AS card_id,
    MAX(w.synergy_weight) AS synergy_weight
  FROM public.card_strategy_weights w
  WHERE w.role = 'Hand Trap'::public.card_role_tag
    AND w.card_id ~ '^[0-9]+$'
  GROUP BY w.card_id
)
INSERT INTO public.card_intelligence (
  card_id,
  role_bitmask,
  lock_bitmask,
  utility_score,
  updated_at
)
SELECT
  curated.card_id,
  8,
  0,
  LEAST(99, ROUND(curated.synergy_weight * 100)::int)::smallint,
  now()
FROM curated
ON CONFLICT (card_id) DO UPDATE
SET
  role_bitmask = public.card_intelligence.role_bitmask | 8,
  utility_score = GREATEST(
    COALESCE(public.card_intelligence.utility_score, 0)::int,
    LEAST(99, ROUND(EXCLUDED.utility_score::numeric)::int)
  )::smallint,
  updated_at = now();

-- Trap hand traps (Imperm pattern)
UPDATE public.card_intelligence ci
SET role_bitmask = ci.role_bitmask | 8
FROM public.cards c
WHERE c.id = ci.card_id
  AND c.type ILIKE '%trap%'
  AND lower(c.desc) LIKE '%activate this card from your hand%';

-- Monster hand traps: discard/send-from-hand cost in the same spirit as edge heuristics.
-- Keep this conservative: require Quick Effect / opponent-turn wording plus a hand cost.
UPDATE public.card_intelligence ci
SET role_bitmask = ci.role_bitmask | 8
FROM public.cards c
WHERE c.id = ci.card_id
  AND c.type ILIKE '%monster%'
  AND c.type !~* '(fusion|synchro|xyz|link)'
  AND (
    lower(c.desc) ~ '(discard this card|this card from your hand|reveal this card in your hand)'
  )
  AND (
    lower(c.desc) ~ '\(quick effect\)'
    OR lower(c.desc) LIKE '%during your opponent''s%'
    OR lower(c.desc) LIKE '%during either player''s%'
    OR lower(c.desc) LIKE '%when a card or effect is activated%'
    OR lower(c.desc) LIKE '%if your opponent%'
    OR lower(c.desc) LIKE '%when your opponent%'
  );

-- Ensure Tearlaments Cryme specifically does not keep HAND_TRAP.
UPDATE public.card_intelligence ci
SET role_bitmask = ci.role_bitmask & ~8
FROM public.cards c
WHERE c.id = ci.card_id
  AND c.name = 'Tearlaments Cryme';
