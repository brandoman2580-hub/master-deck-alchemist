"use client";

import { useQuery } from "@tanstack/react-query";
import {
  cardIntelligenceQueryKey,
  fetchCardIntelligenceMap,
} from "@/lib/query/card-intelligence";
import type { CardIntelligenceRow } from "@/types/card-intelligence";

export type UseCardIntelligenceResult = {
  intelligence: Map<number, CardIntelligenceRow>;
  isLoading: boolean;
  isFetching: boolean;
  error: string | null;
};

/**
 * TanStack Query wrapper for `card_intelligence` rows keyed by card IDs.
 */
export function useCardIntelligence(
  cardIds: readonly number[],
): UseCardIntelligenceResult {
  const enabled = cardIds.length > 0;

  const query = useQuery({
    queryKey: cardIntelligenceQueryKey(cardIds),
    queryFn: () => fetchCardIntelligenceMap(cardIds),
    enabled,
    staleTime: 60 * 60 * 1000,
    gcTime: 2 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const errorMessage =
    query.error instanceof Error
      ? query.error.message
      : query.error
        ? "Failed to load card intelligence"
        : null;

  return {
    intelligence: query.data ?? new Map(),
    isLoading: enabled && query.isLoading,
    isFetching: query.isFetching,
    error: errorMessage,
  };
}
