import { encodeRoles } from "@/lib/bitmask-decoder";
import {
  computeLabAnalytics,
  expandMainDeckForLab,
  formatProbabilityPercent,
  heuristicRoleMask,
  resolveRoleMask,
  roleBadgeLabels,
} from "@/lib/deck-tester/lab-deck";
import type { CardIntelligenceRow } from "@/types/card-intelligence";
import {
  HAND_SIZE_FIRST,
  HAND_SIZE_SECOND,
  probabilityAtLeastOne,
} from "@/lib/hypergeometric";

const EPS = 1e-6;

describe("lab-deck — role resolution", () => {
  it("prefers non-zero card_intelligence over heuristics", () => {
    const card = {
      id: 1,
      name: "Ash Blossom",
      type: "Monster",
      desc: "negate",
    };
    const intel = new Map<number, CardIntelligenceRow>([
      [
        1,
        {
          card_id: 1,
          role_bitmask: encodeRoles(["HAND_TRAP"]),
          lock_bitmask: 0,
          utility_score: 90,
          updated_at: "2026-01-01",
        },
      ],
    ]);
    expect(resolveRoleMask(card, intel)).toBe(encodeRoles(["HAND_TRAP"]));
  });

  it("falls back to heuristics when intelligence missing", () => {
    const card = {
      id: 2,
      name: "Searcher",
      type: "Spell Card",
      desc: "Add 1 monster from your Deck to your hand.",
    };
    const mask = heuristicRoleMask(card);
    expect(mask & encodeRoles(["STARTER"])).toBe(encodeRoles(["STARTER"]));
    expect(resolveRoleMask(card, new Map())).toBe(mask);
  });
});

describe("lab-deck — expand + KPIs", () => {
  it("expands counted copies and computes going 1st/2nd KPIs within 1e-6", () => {
    const starter = encodeRoles(["STARTER"]);
    const ht = encodeRoles(["HAND_TRAP"]);
    const brick = encodeRoles(["GARNET_BRICK"]);
    const extender = encodeRoles(["EXTENDER"]);

    const intel = new Map<number, CardIntelligenceRow>([
      [10, { card_id: 10, role_bitmask: starter, lock_bitmask: 0, utility_score: 1, updated_at: "" }],
      [20, { card_id: 20, role_bitmask: ht, lock_bitmask: 0, utility_score: 1, updated_at: "" }],
      [30, { card_id: 30, role_bitmask: brick, lock_bitmask: 0, utility_score: 1, updated_at: "" }],
      [40, { card_id: 40, role_bitmask: extender, lock_bitmask: 0, utility_score: 1, updated_at: "" }],
    ]);

    const copies = expandMainDeckForLab(
      [
        { id: 10, name: "S", type: "Monster", count: 9 },
        { id: 20, name: "HT", type: "Monster", count: 9 },
        { id: 30, name: "B", type: "Monster", count: 3 },
        { id: 40, name: "E", type: "Monster", count: 19 },
      ],
      intel,
    );

    expect(copies).toHaveLength(40);
    const analytics = computeLabAnalytics(copies);
    expect(analytics.counts.starters).toBe(9);
    expect(analytics.counts.interaction).toBe(9);
    expect(analytics.counts.bricks).toBe(3);

    const expectedStarter5 = probabilityAtLeastOne(40, 9, HAND_SIZE_FIRST);
    expect(
      Math.abs(analytics.goingFirst.starterAccess - expectedStarter5),
    ).toBeLessThan(EPS);

    const expectedStarter6 = probabilityAtLeastOne(40, 9, HAND_SIZE_SECOND);
    expect(
      Math.abs(analytics.goingSecond.starterAccess - expectedStarter6),
    ).toBeLessThan(EPS);
  });

  it("formats probabilities as percents", () => {
    expect(formatProbabilityPercent(0.5)).toBe("50.0%");
    expect(roleBadgeLabels(encodeRoles(["STARTER", "EXTENDER"]))).toEqual([
      "Starter",
      "Extender",
    ]);
    expect(roleBadgeLabels(0)).toEqual(["Generic"]);
  });
});
