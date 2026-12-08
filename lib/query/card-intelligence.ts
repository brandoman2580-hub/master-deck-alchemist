import { fetchCardIntelligenceByIds } from "@/lib/data/card-intelligence";
import type { CardIntelligenceRow } from "@/types/card-intelligence";

export const CARD_INTELLIGENCE_QUERY_KEY = "card-intelligence" as const;

/**
 * Stable query key for a sorted set of card IDs.
 */
export function cardIntelligenceQueryKey(
  cardIds: readonly number[],
): readonly [typeof CARD_INTELLIGENCE_QUERY_KEY, string] {
  const sorted = [...new Set(cardIds)].sort((a, b) => a - b);
  return [CARD_INTELLIGENCE_QUERY_KEY, sorted.join(",")];
}

/**
 * TanStack queryFn: Map card_id → card_intelligence row.
 */
export async function fetchCardIntelligenceMap(
  cardIds: readonly number[],
): Promise<Map<number, CardIntelligenceRow>> {
  return fetchCardIntelligenceByIds(cardIds);
}
