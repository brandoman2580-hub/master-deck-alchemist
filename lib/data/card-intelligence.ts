import type { CardIntelligenceRow } from "@/types/card-intelligence";
import { createClient } from "@/utils/supabase/client";

/**
 * Fetch role/lock bitmasks for a set of card IDs from `card_intelligence`.
 * Chunks `.in()` queries to stay under PostgREST URL limits.
 */
export async function fetchCardIntelligenceByIds(
  cardIds: readonly number[],
): Promise<Map<number, CardIntelligenceRow>> {
  const unique = [...new Set(cardIds.filter((id) => Number.isFinite(id) && id > 0))];
  const out = new Map<number, CardIntelligenceRow>();
  if (unique.length === 0) return out;

  const supabase = createClient();
  const chunkSize = 200;

  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from("card_intelligence")
      .select("card_id, role_bitmask, lock_bitmask, utility_score, updated_at")
      .in("card_id", chunk);

    if (error) {
      throw new Error(`Failed to load card intelligence: ${error.message}`);
    }

    for (const row of data ?? []) {
      const typed = row as CardIntelligenceRow;
      out.set(typed.card_id, typed);
    }
  }

  return out;
}
