/**
 * Groq Strategist guardrail stubs (PR 2).
 * Aligned with docs/strategist-test-plan.md automated section.
 * Offline: uses __tests__/mocks/offline-clients — zero network.
 */

import {
  GROQ_CACHE_TTL_MS,
  GROQ_RESUME_LATER_MESSAGE,
  GROQ_UNCACHED_CALL_LIMIT,
  assertDeckProfilePresent,
  assertStrategistAuth,
  buildStrategistCacheKey,
  commitUncachedStrategistCall,
  createInMemoryGroqGuardrailStore,
  evaluateStrategistCall,
  filterRecommendationsToPool,
  mapUpstreamFailure,
  refuseEmptyCandidatePool,
  remainingUncachedBudget,
  sanitizeSoftDirectCtas,
  stripsForbiddenSoftDirects,
} from "@/lib/groq-guardrails";
import {
  createOfflineGroqMock,
  createOfflineSupabaseMock,
} from "@/__tests__/mocks/offline-clients";

const HOUR = 60 * 60 * 1000;
const NOW = 1_700_000_000_000;

describe("groq-guardrails — offline mocks", () => {
  it("Groq mock records calls without network", async () => {
    const groq = createOfflineGroqMock({ responseText: "ok" });
    await groq.chatCompletionsCreate({
      model: "openai/gpt-oss-120b",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(groq.callCount).toBe(1);
  });

  it("Supabase mock returns stub user / candidates", async () => {
    const sb = createOfflineSupabaseMock({
      userId: "user-1",
      candidates: [{ cardId: "c1", name: "Ash" }],
    });
    const { data } = await sb.auth.getUser();
    expect(data.user?.id).toBe("user-1");
    const rpc = await sb.rpc("get_replacement_candidates", {});
    expect(rpc.data).toEqual([{ cardId: "c1", name: "Ash" }]);
  });
});

describe("groq-guardrails — auth & deck gates (strategist-test-plan #1–2)", () => {
  it("rejects unauthenticated requests", () => {
    const r = assertStrategistAuth(null);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("auth_required");
  });

  it("accepts signed-in user id", () => {
    const r = assertStrategistAuth("abc");
    expect(r).toEqual({ ok: true, userId: "abc" });
  });

  it("rejects empty deck profile", () => {
    const r = assertDeckProfilePresent({ cardCount: 0, deckHash: "" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("deck_required");
  });

  it("accepts non-empty deck with hash", () => {
    expect(
      assertDeckProfilePresent({ cardCount: 40, deckHash: "deadbeef" }),
    ).toEqual({ ok: true });
  });
});

describe("groq-guardrails — candidate grounding (strategist-test-plan #3)", () => {
  it("strips recommendations outside the candidate pool", () => {
    const pool = [{ cardId: "a" }, { cardId: "b" }];
    const recs = [
      { cardId: "a", action: "add" as const },
      { cardId: "z", action: "add" as const },
      { cardId: "b", action: "cut" as const },
    ];
    expect(filterRecommendationsToPool(recs, pool)).toEqual([
      { cardId: "a", action: "add" },
      { cardId: "b", action: "cut" },
    ]);
  });

  it("refuses advice when candidate pool is empty", () => {
    const err = refuseEmptyCandidatePool();
    expect(err.code).toBe("empty_candidates");
    expect(err.message.length).toBeGreaterThan(10);
  });
});

describe("groq-guardrails — cache TTL 24h (strategist-test-plan #4)", () => {
  it("builds cache key from deck_hash + intent (+ hand)", () => {
    expect(buildStrategistCacheKey("abc", "Ratio advice")).toBe(
      "abc|ratio advice",
    );
    expect(buildStrategistCacheKey("abc", "Ratio advice", "h1,h2")).toBe(
      "abc|ratio advice|hand:h1,h2",
    );
  });

  it("identical key within TTL → cache hit, 0 Groq, budget unchanged", () => {
    const store = createInMemoryGroqGuardrailStore<string>();
    const userId = "u1";
    const key = buildStrategistCacheKey("hash1", "improve starters");
    const groq = createOfflineGroqMock();

    const first = evaluateStrategistCall(store, {
      userId,
      cacheKey: key,
      nowMs: NOW,
    });
    expect(first.allowed && !first.cacheHit).toBe(true);
    if (first.allowed && !first.cacheHit) {
      expect(first.groqCalls).toBe(1);
    }

    // Simulate the one allowed Groq call + commit
    void groq.chatCompletionsCreate({
      model: "openai/gpt-oss-120b",
      messages: [],
    });
    commitUncachedStrategistCall(store, {
      userId,
      cacheKey: key,
      response: "advice-1",
      nowMs: NOW,
    });
    expect(groq.callCount).toBe(1);
    expect(remainingUncachedBudget(store, userId)).toBe(
      GROQ_UNCACHED_CALL_LIMIT - 1,
    );

    const hit = evaluateStrategistCall(store, {
      userId,
      cacheKey: key,
      nowMs: NOW + 12 * HOUR,
    });
    expect(hit).toMatchObject({
      allowed: true,
      cacheHit: true,
      response: "advice-1",
      groqCalls: 0,
      remainingBudget: GROQ_UNCACHED_CALL_LIMIT - 1,
    });
    expect(groq.callCount).toBe(1); // still no extra call
  });

  it("expires cache after 24h", () => {
    const store = createInMemoryGroqGuardrailStore<string>();
    const key = buildStrategistCacheKey("h", "intent");
    commitUncachedStrategistCall(store, {
      userId: "u",
      cacheKey: key,
      response: "old",
      nowMs: NOW,
    });
    const after = evaluateStrategistCall(store, {
      userId: "u",
      cacheKey: key,
      nowMs: NOW + GROQ_CACHE_TTL_MS + 1,
    });
    expect(after.allowed && !after.cacheHit).toBe(true);
  });
});

describe("groq-guardrails — 5-call budget lock (strategist-test-plan #5)", () => {
  it("allows 5 distinct uncached calls then locks the 6th", async () => {
    const store = createInMemoryGroqGuardrailStore<string>();
    const groq = createOfflineGroqMock();
    const userId = "budget-user";

    for (let i = 0; i < GROQ_UNCACHED_CALL_LIMIT; i += 1) {
      const key = buildStrategistCacheKey("deck", `intent-${i}`);
      const ev = evaluateStrategistCall(store, {
        userId,
        cacheKey: key,
        nowMs: NOW + i,
      });
      expect(ev.allowed).toBe(true);
      if (ev.allowed && !ev.cacheHit) {
        await groq.chatCompletionsCreate({
          model: "openai/gpt-oss-120b",
          messages: [{ role: "user", content: `q${i}` }],
        });
        commitUncachedStrategistCall(store, {
          userId,
          cacheKey: key,
          response: `r${i}`,
          nowMs: NOW + i,
        });
      }
    }

    expect(groq.callCount).toBe(5);
    expect(remainingUncachedBudget(store, userId)).toBe(0);

    const sixth = evaluateStrategistCall(store, {
      userId,
      cacheKey: buildStrategistCacheKey("deck", "intent-6"),
      nowMs: NOW + 10,
    });
    expect(sixth).toEqual({
      allowed: false,
      reason: "budget_exhausted",
      message: GROQ_RESUME_LATER_MESSAGE,
      remainingBudget: 0,
      groqCalls: 0,
    });
    expect(groq.callCount).toBe(5); // no 6th Groq call
  });

  it("restores budget after 24h window (resume-later)", () => {
    const store = createInMemoryGroqGuardrailStore<string>();
    const userId = "u-window";
    for (let i = 0; i < GROQ_UNCACHED_CALL_LIMIT; i += 1) {
      commitUncachedStrategistCall(store, {
        userId,
        cacheKey: buildStrategistCacheKey("d", `old-${i}`),
        response: `o${i}`,
        nowMs: NOW,
      });
    }
    expect(remainingUncachedBudget(store, userId, NOW + 1000)).toBe(0);

    const later = NOW + GROQ_CACHE_TTL_MS + 1;
    expect(remainingUncachedBudget(store, userId, later)).toBe(
      GROQ_UNCACHED_CALL_LIMIT,
    );
    const next = evaluateStrategistCall(store, {
      userId,
      cacheKey: buildStrategistCacheKey("d", "fresh"),
      nowMs: later,
    });
    expect(next.allowed && !next.cacheHit).toBe(true);
  });

  it("cache hit after lock still returns advice without Groq", () => {
    const store = createInMemoryGroqGuardrailStore<string>();
    const userId = "u-lock";
    const key = buildStrategistCacheKey("d", "same");

    for (let i = 0; i < GROQ_UNCACHED_CALL_LIMIT; i += 1) {
      commitUncachedStrategistCall(store, {
        userId,
        cacheKey: buildStrategistCacheKey("d", `burn-${i}`),
        response: `x${i}`,
        nowMs: NOW + i,
      });
    }
    // Seed a cached entry for `same` as if it was one of the five
    commitUncachedStrategistCall(store, {
      userId: "other",
      cacheKey: key,
      response: "cached-ok",
      nowMs: NOW,
    });
    // Manually place in store for this key (shared cache by key)
    store.cache.set(key, { response: "cached-ok", storedAtMs: NOW });

    const hit = evaluateStrategistCall(store, {
      userId,
      cacheKey: key,
      nowMs: NOW + 1000,
    });
    expect(hit).toMatchObject({
      allowed: true,
      cacheHit: true,
      response: "cached-ok",
      groqCalls: 0,
    });
  });
});

describe("groq-guardrails — failure mapping (strategist-test-plan #6)", () => {
  it("maps Groq 5xx to stable error shape", async () => {
    const groq = createOfflineGroqMock({ failWithStatus: 503 });
    const res = await groq.chatCompletionsCreate({
      model: "openai/gpt-oss-120b",
      messages: [],
    });
    expect(res.ok).toBe(false);
    const mapped = mapUpstreamFailure(res.status);
    expect(mapped.ok).toBe(false);
    expect(mapped.code).toBe("upstream_failure");
  });
});

describe("groq-guardrails — no combo soft-directs (strategist-test-plan #7)", () => {
  it("rejects combo-board / matchup soft-direct CTAs", () => {
    expect(stripsForbiddenSoftDirects("Open Combo Board")).toBe(false);
    expect(stripsForbiddenSoftDirects("View matchups sheet")).toBe(false);
    expect(stripsForbiddenSoftDirects("Tune your ratios")).toBe(true);
  });

  it("sanitizeSoftDirectCtas drops forbidden entries", () => {
    const cleaned = sanitizeSoftDirectCtas([
      { label: "Tune ratios", href: "/workshop" },
      { label: "Open combo-board", href: "/workshop/combos" },
      { label: "Matchup plan", href: "/workshop/matchups" },
    ]);
    expect(cleaned).toEqual([{ label: "Tune ratios", href: "/workshop" }]);
  });
});
