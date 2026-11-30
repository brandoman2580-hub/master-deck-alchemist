import { encodeRoles } from "@/lib/bitmask-decoder";
import {
  HAND_SIZE_FIRST,
  HAND_SIZE_SECOND,
  brickProbability,
  classifyLabHand,
  combinations,
  countBricks,
  countInteraction,
  countStarters,
  dealOpeningHand,
  hypergeometricAtLeast,
  hypergeometricPMF,
  interactionAtLeastTwoProbability,
  probabilityAtLeastOne,
  starterAccessProbability,
} from "@/lib/hypergeometric";

/** Absolute tolerance for exact hypergeo vs known fractions. */
const EPS = 1e-6;

describe("hypergeometric — combinations", () => {
  it("matches known small values", () => {
    expect(combinations(5, 2)).toBe(10);
    expect(combinations(40, 5)).toBe(658008);
    expect(combinations(40, 0)).toBe(1);
    expect(combinations(10, 11)).toBe(0);
  });
});

describe("hypergeometric — PMF / at-least", () => {
  it("P(X>=1) for N=40 K=3 n=5 matches closed form within 1e-6", () => {
    // C(37,5)/C(40,5) = 435897/658008
    const expected = 1 - 435897 / 658008;
    expect(probabilityAtLeastOne(40, 3, 5)).toBeCloseTo(expected, 6);
    expect(
      Math.abs(probabilityAtLeastOne(40, 3, 5) - expected),
    ).toBeLessThan(EPS);
  });

  it("P(X>=1) for N=40 K=3 n=6 matches closed form within 1e-6", () => {
    const c40_6 = combinations(40, 6);
    const c37_6 = combinations(37, 6);
    const expected = 1 - c37_6 / c40_6;
    expect(probabilityAtLeastOne(40, 3, 6)).toBeCloseTo(expected, 6);
    expect(
      Math.abs(probabilityAtLeastOne(40, 3, 6) - expected),
    ).toBeLessThan(EPS);
  });

  it("PMF sums to ~1 over support", () => {
    const N = 40;
    const K = 9;
    const n = 5;
    let sum = 0;
    for (let k = 0; k <= Math.min(K, n); k += 1) {
      sum += hypergeometricPMF(N, K, n, k);
    }
    expect(Math.abs(sum - 1)).toBeLessThan(EPS);
  });

  it("at-least-2 equals 1 − P(0) − P(1)", () => {
    const N = 40;
    const K = 12;
    const n = 5;
    const direct = hypergeometricAtLeast(N, K, n, 2);
    const viaComplement =
      1 -
      hypergeometricPMF(N, K, n, 0) -
      hypergeometricPMF(N, K, n, 1);
    expect(Math.abs(direct - viaComplement)).toBeLessThan(EPS);
  });
});

describe("hypergeometric — KPI helpers (5/6 hand sizes)", () => {
  const deck = 40;
  const starters = 9;
  const interaction = 12;
  const bricks = 3;

  it("starterAccessProbability for going 1st / 2nd", () => {
    expect(starterAccessProbability(deck, starters, HAND_SIZE_FIRST)).toBe(
      probabilityAtLeastOne(deck, starters, 5),
    );
    expect(starterAccessProbability(deck, starters, HAND_SIZE_SECOND)).toBe(
      probabilityAtLeastOne(deck, starters, 6),
    );
  });

  it("interactionAtLeastTwoProbability", () => {
    expect(
      interactionAtLeastTwoProbability(deck, interaction, HAND_SIZE_FIRST),
    ).toBe(hypergeometricAtLeast(deck, interaction, 5, 2));
  });

  it("brickProbability", () => {
    expect(brickProbability(deck, bricks, HAND_SIZE_FIRST)).toBe(
      probabilityAtLeastOne(deck, bricks, 5),
    );
  });
});

describe("hypergeometric — draw lab classification", () => {
  const starter = encodeRoles(["STARTER"]);
  const extender = encodeRoles(["EXTENDER"]);
  const ht = encodeRoles(["HAND_TRAP"]);
  const bb = encodeRoles(["BOARD_BREAKER"]);
  const brick = encodeRoles(["GARNET_BRICK"]);

  it("labels Playable when ≥1 starter and <2 interaction", () => {
    expect(classifyLabHand([starter, extender, brick, ht, extender])).toBe(
      "Playable",
    );
  });

  it("labels Brick when no starter", () => {
    expect(classifyLabHand([extender, brick, extender, extender, extender])).toBe(
      "Brick",
    );
  });

  it("labels Interaction-Heavy when ≥2 HT/BB", () => {
    expect(classifyLabHand([ht, bb, extender, extender, starter])).toBe(
      "Interaction-Heavy",
    );
  });

  it("dealOpeningHand respects hand size with deterministic RNG", () => {
    const pool = Array.from({ length: 40 }, (_, i) =>
      i < 9 ? starter : extender,
    );
    let seq = 0;
    const random = () => {
      // Deterministic pseudo-random in [0,1)
      seq += 1;
      return (seq % 97) / 97;
    };
    const hand = dealOpeningHand(pool, HAND_SIZE_FIRST, random);
    expect(hand).toHaveLength(5);
  });

  it("counts starters / interaction / bricks on a sample main", () => {
    const masks = [
      starter,
      starter,
      ht,
      bb,
      brick,
      extender,
    ];
    expect(countStarters(masks)).toBe(2);
    expect(countInteraction(masks)).toBe(2);
    expect(countBricks(masks)).toBe(1);
  });
});
