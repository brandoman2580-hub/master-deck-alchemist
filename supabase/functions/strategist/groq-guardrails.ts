/**
 * Deno mirror of lib/groq-guardrails.ts for Strategist Edge (PR 5).
 * Keep in sync with the Node/Jest source of truth.
 */

export const GROQ_UNCACHED_CALL_LIMIT = 5;
export const GROQ_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export const GROQ_RESUME_LATER_MESSAGE =
  "You've used your 5 Strategist analyses for now. Come back later — cached advice for the same deck still works.";

export const GROQ_AUTH_REQUIRED_MESSAGE = "Sign in to use Strategist.";

export const GROQ_DECK_REQUIRED_MESSAGE =
  "Add cards to your deck profile before asking Strategist for advice.";

export const GROQ_EMPTY_CANDIDATES_MESSAGE =
  "No legal replacement candidates for this deck. Strategist cannot recommend adds/cuts without a candidate pool.";

export const GROQ_UPSTREAM_FAILURE_MESSAGE =
  "Strategist is temporarily unavailable. Try again in a moment.";

export type StrategistErrorCode =
  | "auth_required"
  | "deck_required"
  | "budget_exhausted"
  | "empty_candidates"
  | "upstream_failure"
  | "invalid_hand";

export interface StrategistError {
  ok: false;
  code: StrategistErrorCode;
  message: string;
}

export function buildStrategistCacheKey(
  deckHash: string,
  promptIntent: string,
  handFingerprint?: string | null,
): string {
  const intent = promptIntent.trim().toLowerCase();
  const hand = handFingerprint?.trim()
    ? `|hand:${handFingerprint.trim()}`
    : "";
  return `${deckHash}|${intent}${hand}`;
}

export function assertStrategistAuth(
  userId: string | null | undefined,
): StrategistError | { ok: true; userId: string } {
  if (!userId || !userId.trim()) {
    return {
      ok: false,
      code: "auth_required",
      message: GROQ_AUTH_REQUIRED_MESSAGE,
    };
  }
  return { ok: true, userId: userId.trim() };
}

export function assertDeckProfilePresent(input: {
  cardCount?: number | null;
  deckHash?: string | null;
}): StrategistError | { ok: true } {
  const count = input.cardCount ?? 0;
  const hash = input.deckHash?.trim() ?? "";
  if (count <= 0 || !hash) {
    return {
      ok: false,
      code: "deck_required",
      message: GROQ_DECK_REQUIRED_MESSAGE,
    };
  }
  return { ok: true };
}

export function filterRecommendationsToPool<T extends { cardId: string }>(
  recommendations: readonly T[],
  candidatePool: readonly { cardId: string }[],
): T[] {
  const allowed = new Set(candidatePool.map((c) => c.cardId));
  return recommendations.filter((r) => allowed.has(r.cardId));
}

const FORBIDDEN_SOFT_DIRECT_PATTERNS = [
  /combo[-_\s]?board/i,
  /open\s+combos?/i,
  /matchup\s+(sheet|plan|flow)/i,
  /view\s+matchups?/i,
];

export function stripsForbiddenSoftDirects(text: string): boolean {
  return !FORBIDDEN_SOFT_DIRECT_PATTERNS.some((re) => re.test(text));
}

export function sanitizeSoftDirectCtas(
  ctas: readonly { label: string; href?: string }[],
): { label: string; href?: string }[] {
  return ctas.filter(
    (c) =>
      stripsForbiddenSoftDirects(c.label) &&
      (!c.href || stripsForbiddenSoftDirects(c.href)),
  );
}

export function mapUpstreamFailure(
  status?: number | null,
): StrategistError {
  void status;
  return {
    ok: false,
    code: "upstream_failure",
    message: GROQ_UPSTREAM_FAILURE_MESSAGE,
  };
}

export function refuseEmptyCandidatePool(): StrategistError {
  return {
    ok: false,
    code: "empty_candidates",
    message: GROQ_EMPTY_CANDIDATES_MESSAGE,
  };
}
