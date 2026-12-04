/**
 * Free-tier Groq Strategist guardrails (pure / in-memory).
 *
 * Contract (prd-decisions + strategist-test-plan):
 * - 5 uncached calls per user → lock with resume-later message
 * - Cache key: (deck_hash + prompt_intent) [+ hand fingerprint]
 * - TTL 24h; cache hits do not consume the 5-call budget
 * - Uncached call timestamps older than 24h fall off the budget (resume-later)
 *
 * PR 2 shipped pure helpers. PR 5 wires Edge/UI + 24h budget window.
 */

/** Max uncached Groq Strategist calls per user before lock. */
export const GROQ_UNCACHED_CALL_LIMIT = 5;

/** Response cache TTL — 24 hours. */
export const GROQ_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** UI-consumable lock copy when budget is exhausted. */
export const GROQ_RESUME_LATER_MESSAGE =
  "You've used your 5 Strategist analyses for now. Come back later — cached advice for the same deck still works.";

export const GROQ_AUTH_REQUIRED_MESSAGE =
  "Sign in to use Strategist.";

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

export interface StrategistCacheEntry<T = unknown> {
  response: T;
  storedAtMs: number;
}

export interface GuardrailBudgetState {
  /** Distinct uncached call timestamps (ms) for this user. */
  uncachedCallAtMs: number[];
}

/**
 * Build cache key from deck hash + intent (+ optional hand fingerprint).
 */
export function buildStrategistCacheKey(
  deckHash: string,
  promptIntent: string,
  handFingerprint?: string | null,
): string {
  const intent = promptIntent.trim().toLowerCase();
  const hand = handFingerprint?.trim() ? `|hand:${handFingerprint.trim()}` : "";
  return `${deckHash}|${intent}${hand}`;
}

/**
 * Auth gate stub — unauthenticated requests must not reach Groq.
 */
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

/**
 * Deck-required gate — missing/empty deck profile → structured error, no Groq.
 */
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

/**
 * Keep structured add recommendations inside the replacement candidate pool.
 */
export function filterRecommendationsToPool<T extends { cardId: string }>(
  recommendations: readonly T[],
  candidatePool: readonly { cardId: string }[],
): T[] {
  const allowed = new Set(candidatePool.map((c) => c.cardId));
  return recommendations.filter((r) => allowed.has(r.cardId));
}

/**
 * Soft-direct CTA deny-list for removed combo / matchup flows.
 */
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

/** In-memory cache + budget store for Jest / local stubs (offline). */
export interface InMemoryGroqGuardrailStore<T = unknown> {
  cache: Map<string, StrategistCacheEntry<T>>;
  budgets: Map<string, GuardrailBudgetState>;
}

export function createInMemoryGroqGuardrailStore<T = unknown>(): InMemoryGroqGuardrailStore<T> {
  return {
    cache: new Map(),
    budgets: new Map(),
  };
}

function getBudget(
  store: InMemoryGroqGuardrailStore,
  userId: string,
): GuardrailBudgetState {
  let state = store.budgets.get(userId);
  if (!state) {
    state = { uncachedCallAtMs: [] };
    store.budgets.set(userId, state);
  }
  return state;
}

/**
 * Prune uncached call timestamps outside the 24h window so users can resume later.
 */
export function pruneBudgetWindow(
  store: InMemoryGroqGuardrailStore,
  userId: string,
  nowMs: number,
): void {
  const state = getBudget(store, userId);
  state.uncachedCallAtMs = state.uncachedCallAtMs.filter(
    (t) => nowMs - t <= GROQ_CACHE_TTL_MS,
  );
}

/**
 * Remaining uncached call budget for a user.
 * When `nowMs` is provided, timestamps outside the rolling 24h window are pruned.
 */
export function remainingUncachedBudget(
  store: InMemoryGroqGuardrailStore,
  userId: string,
  nowMs?: number,
): number {
  if (nowMs != null) {
    pruneBudgetWindow(store, userId, nowMs);
  }
  const used = getBudget(store, userId).uncachedCallAtMs.length;
  return Math.max(0, GROQ_UNCACHED_CALL_LIMIT - used);
}

export function readStrategistCache<T>(
  store: InMemoryGroqGuardrailStore<T>,
  cacheKey: string,
  nowMs: number,
): StrategistCacheEntry<T> | null {
  const entry = store.cache.get(cacheKey);
  if (!entry) return null;
  if (nowMs - entry.storedAtMs > GROQ_CACHE_TTL_MS) {
    store.cache.delete(cacheKey);
    return null;
  }
  return entry;
}

export function writeStrategistCache<T>(
  store: InMemoryGroqGuardrailStore<T>,
  cacheKey: string,
  response: T,
  nowMs: number,
): void {
  store.cache.set(cacheKey, { response, storedAtMs: nowMs });
}

export type EvaluateStrategistCallResult<T> =
  | {
      allowed: true;
      cacheHit: true;
      response: T;
      remainingBudget: number;
      groqCalls: 0;
    }
  | {
      allowed: true;
      cacheHit: false;
      remainingBudget: number;
      groqCalls: 1;
    }
  | {
      allowed: false;
      reason: "budget_exhausted";
      message: string;
      remainingBudget: 0;
      groqCalls: 0;
    };

/**
 * Evaluate whether a Strategist call may proceed / hit cache / lock.
 * Does not invoke Groq — caller performs the call only when `allowed && !cacheHit`.
 */
export function evaluateStrategistCall<T>(
  store: InMemoryGroqGuardrailStore<T>,
  input: {
    userId: string;
    cacheKey: string;
    nowMs: number;
  },
): EvaluateStrategistCallResult<T> {
  const remaining = remainingUncachedBudget(
    store,
    input.userId,
    input.nowMs,
  );
  const cached = readStrategistCache(store, input.cacheKey, input.nowMs);
  if (cached) {
    return {
      allowed: true,
      cacheHit: true,
      response: cached.response,
      remainingBudget: remaining,
      groqCalls: 0,
    };
  }
  if (remaining <= 0) {
    return {
      allowed: false,
      reason: "budget_exhausted",
      message: GROQ_RESUME_LATER_MESSAGE,
      remainingBudget: 0,
      groqCalls: 0,
    };
  }
  return {
    allowed: true,
    cacheHit: false,
    remainingBudget: remaining,
    groqCalls: 1,
  };
}

/**
 * Record a successful uncached Groq call and store its response in cache.
 */
export function commitUncachedStrategistCall<T>(
  store: InMemoryGroqGuardrailStore<T>,
  input: {
    userId: string;
    cacheKey: string;
    response: T;
    nowMs: number;
  },
): { remainingBudget: number } {
  pruneBudgetWindow(store, input.userId, input.nowMs);
  const budget = getBudget(store, input.userId);
  budget.uncachedCallAtMs.push(input.nowMs);
  writeStrategistCache(store, input.cacheKey, input.response, input.nowMs);
  return {
    remainingBudget: remainingUncachedBudget(
      store,
      input.userId,
      input.nowMs,
    ),
  };
}
