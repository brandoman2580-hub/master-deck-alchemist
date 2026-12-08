/**
 * Types for public.card_intelligence + PR3 RPCs.
 * Bit flag constants live in lib/bitmask-decoder.ts.
 */

export interface CardIntelligenceRow {
  card_id: number;
  role_bitmask: number;
  lock_bitmask: number;
  utility_score: number | null;
  updated_at: string;
}

export interface ReplacementCandidate {
  card_id: number;
  name: string;
  role_bitmask: number;
  lock_bitmask: number;
  utility_score: number | null;
  archetype: string | null;
}

export interface GetReplacementCandidatesArgs {
  p_deck_id: string;
  p_needed_role_mask: number;
  p_avoid_lock_mask?: number;
  p_limit?: number;
}

export interface SaveDeckAtomicArgs {
  p_deck_id: string;
  p_title: string;
  p_cards_json: {
    main: unknown[];
    extra: unknown[];
    side: unknown[];
  };
  p_mode?: string;
  p_is_pinned?: boolean;
  p_deck_hash?: string | null;
}
