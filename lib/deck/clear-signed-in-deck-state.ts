import { clearLiveDeckSession } from "@/lib/deck/live-deck-session";
import { useLiveDeckStore } from "@/store/liveDeckStore";
import { useRecommendedCardsStore } from "@/store/recommendedCardsStore";

/**
 * Reset the Workshop to its signed-out state.
 * Must run before any post-sign-out reload: the live deck is mirrored to
 * sessionStorage, which survives `location.reload()` and would be restored.
 */
export function clearSignedInDeckState(): void {
  clearLiveDeckSession();
  useLiveDeckStore.getState().clearDeck();
  useRecommendedCardsStore.getState().clearRecommendedCards();
}
