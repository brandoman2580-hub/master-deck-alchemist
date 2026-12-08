/**
 * Strategist PR5 hardening — grounding, soft-direct strip, empty-pool refuse.
 * Aligns with docs/strategist-test-plan.md automated §3, §6–7.
 */

import {
  fingerprintHand,
  formatCandidatePoolForPrompt,
  groundRecommendationsInPool,
  hardenCoachPayload,
  mapReplacementCandidateRows,
  refuseIfEmptyPoolForAdds,
  stripForbiddenRedirectHint,
} from "@/lib/strategist/hardening";
import {
  assertStrategistAuth,
  assertDeckProfilePresent,
  mapUpstreamFailure,
} from "@/lib/groq-guardrails";

describe("strategist hardening — auth/deck gates (plan #1–2)", () => {
  it("rejects unauthenticated", () => {
    expect(assertStrategistAuth("").ok).toBe(false);
  });

  it("rejects empty deck profile", () => {
    expect(
      assertDeckProfilePresent({ cardCount: 0, deckHash: "" }).ok,
    ).toBe(false);
  });
});

describe("strategist hardening — candidate grounding (plan #3)", () => {
  const pool = mapReplacementCandidateRows([
    { card_id: 1, name: "Ash Blossom & Joyous Spring", role_bitmask: 8 },
    { card_id: 2, name: "Infinite Impermanence", role_bitmask: 8 },
  ]);

  it("maps RPC rows and formats compact prompt context", () => {
    expect(pool).toHaveLength(2);
    const block = formatCandidatePoolForPrompt(pool, 12);
    expect(block).toContain("REPLACEMENT_CANDIDATES");
    expect(block).toContain("Ash Blossom");
    expect(block).not.toContain("invent");
  });

  it("strips out-of-pool add recommendations; keeps cuts", () => {
    const grounded = groundRecommendationsInPool(
      [
        { cardId: "1", action: "add" as const },
        { cardId: "999", action: "add" as const },
        { cardId: "40", action: "cut" as const },
      ],
      pool,
    );
    expect(grounded.map((g) => g.cardId)).toEqual(["1", "40"]);
  });

  it("hardenCoachPayload drops forbidden redirect + out-of-pool synergies", () => {
    const hardened = hardenCoachPayload(
      {
        answer: "Add Ash.",
        redirectHint: "workshop_combos",
        recommendations: [
          { cardId: "1", cardName: "Ash" },
          { cardId: "77", cardName: "Invented" },
        ],
        synergies: [
          { cardId: 2, title: "Imperm" },
          { cardId: 88, title: "Fake" },
        ],
        ctas: [
          { label: "Tune ratios", href: "/workshop" },
          { label: "Open combo board", href: "/workshop/combos" },
        ],
      },
      pool,
    );
    expect(hardened.redirectHint).toBeNull();
    expect(hardened.recommendations?.map((r) => r.cardId)).toEqual(["1"]);
    expect(hardened.synergies?.map((s) => s.title)).toEqual(["Imperm"]);
    expect(hardened.ctas).toEqual([{ label: "Tune ratios", href: "/workshop" }]);
  });
});

describe("strategist hardening — empty pool + upstream (plan #6)", () => {
  it("refuses discover_synergy / optimize when pool empty", () => {
    expect(refuseIfEmptyPoolForAdds({ mode: "qa", poolSize: 0 }).ok).toBe(true);
    const refused = refuseIfEmptyPoolForAdds({
      mode: "discover_synergy",
      poolSize: 0,
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe("empty_candidates");
  });

  it("maps upstream failure stably", () => {
    expect(mapUpstreamFailure(503).code).toBe("upstream_failure");
  });
});

describe("strategist hardening — no combo soft-directs (plan #7)", () => {
  it("strips workshop_combos / workshop_matchups hints", () => {
    expect(stripForbiddenRedirectHint("workshop_combos")).toBeUndefined();
    expect(stripForbiddenRedirectHint("workshop_matchups")).toBeUndefined();
    expect(stripForbiddenRedirectHint("meta_panel")).toBe("meta_panel");
  });

  it("fingerprints hands stably for cache keys", () => {
    expect(fingerprintHand([3, 1, 2])).toBe("1,2,3");
    expect(fingerprintHand([])).toBeNull();
  });
});
