/**
 * @jest-environment jsdom
 */
import { webcrypto } from "node:crypto";
import { renderHook } from "@testing-library/react";
import { clearSignedInDeckState } from "@/lib/deck/clear-signed-in-deck-state";
import {
  readLiveDeckSession,
  writeLiveDeckSession,
} from "@/lib/deck/live-deck-session";
import { useLiveDeckStore } from "@/store/liveDeckStore";
import { useRecommendedCardsStore } from "@/store/recommendedCardsStore";
import { useUserStore } from "@/store/useUserStore";
import { useSupabaseUserSync } from "@/hooks/useSupabaseUserSync";
import type { ClientDeck } from "@/types/deck";
import type { Card } from "@/types/card";

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto });
}

type AuthCallback = (event: string, session: { user: unknown } | null) => void;
let authCallback: AuthCallback | null = null;

jest.mock("@/utils/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: () => Promise.resolve({ data: { user: { id: "user-1" } } }),
      onAuthStateChange: (cb: AuthCallback) => {
        authCallback = cb;
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      },
    },
  }),
}));

const BLUE_EYES = {
  id: 89631139,
  name: "Blue-Eyes White Dragon",
  type: "Normal Monster",
  deckInstanceId: "inst-1",
} as unknown as Card;

const SIGNED_IN_DECK: ClientDeck = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  name: "Blue-Eyes",
  mainDeck: [BLUE_EYES],
  extraDeck: [],
  sideDeck: [],
  deckFormat: "Master Duel",
};

function seedSignedInState(): void {
  useLiveDeckStore.getState().hydrateDeck(SIGNED_IN_DECK);
  writeLiveDeckSession(SIGNED_IN_DECK, false);
  useRecommendedCardsStore.getState().setRecommendedCardIds([14558127]);
}

function expectSignedOutState(): void {
  const deck = useLiveDeckStore.getState().currentDeck;
  expect(deck.id).not.toBe(SIGNED_IN_DECK.id);
  expect(deck.name).toBe("New Deck");
  expect(deck.mainDeck).toHaveLength(0);
  expect(useLiveDeckStore.getState().isDirty).toBe(false);
  expect(readLiveDeckSession()).toBeNull();
  expect(useRecommendedCardsStore.getState().recommendedCardIds.size).toBe(0);
}

describe("clearSignedInDeckState", () => {
  beforeEach(() => {
    sessionStorage.clear();
    authCallback = null;
  });

  it("resets the live deck, its sessionStorage mirror, and recommendation badges", () => {
    seedSignedInState();
    expect(readLiveDeckSession()?.currentDeck.id).toBe(SIGNED_IN_DECK.id);

    clearSignedInDeckState();

    expectSignedOutState();
  });

  it("runs on the SIGNED_OUT auth event so other tabs and token expiry reset too", () => {
    renderHook(() => useSupabaseUserSync());
    expect(authCallback).not.toBeNull();
    seedSignedInState();

    authCallback?.("TOKEN_REFRESHED", { user: { id: "user-1" } });
    expect(useLiveDeckStore.getState().currentDeck.id).toBe(SIGNED_IN_DECK.id);

    authCallback?.("SIGNED_OUT", null);
    expectSignedOutState();
    expect(useUserStore.getState().user).toBeNull();
  });
});
