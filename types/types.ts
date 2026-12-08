/**
 * Compatibility barrel for production v1 UI imports (`@/types/types`).
 * Prefer importing from `@/types/deck`, `@/types/search`, etc. in new code.
 */
export type { SignupFormState } from "@/types/auth";

export type {
  BanStatus,
  ClientDeck,
  Deck,
  DeckCard,
  DeckFormat,
  DeckMode,
  DeckSection,
  DeckType,
  PersistedDeck,
} from "@/types/deck";

export type {
  CountedCard,
  DeckFormat1,
  DeckFormat2,
  DeckFormat3,
  DeckFormat4,
  ImportedDeck,
  NormalizedDeck,
} from "@/types/deck-import";

export type { FilterConfig, SearchParams } from "@/types/search";

/** @deprecated Legacy auth provider union used by older login UI. */
export type AuthProvider = "google" | "facebook" | "discord" | "apple";
