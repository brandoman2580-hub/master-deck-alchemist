/**
 * Exact hypergeometric draw math for Opening Hand & Hypergeometric Lab.
 * Pure utilities — no RNG in probability APIs. Fisher–Yates is opt-in for draw lab.
 */

import {
  INTERACTION_MASK,
  RoleFlags,
  hasFlag,
  isInteraction,
  isStarter,
  toUint32,
} from "./bitmask-decoder";

/** Going-first opening hand size. */
export const HAND_SIZE_FIRST = 5;
/** Going-second opening hand size. */
export const HAND_SIZE_SECOND = 6;

export type HandSize = typeof HAND_SIZE_FIRST | typeof HAND_SIZE_SECOND;

/**
 * Binomial coefficient C(n, k) via multiplicative formula (avoids large factorials).
 * Returns 0 for invalid ranges; never throws.
 */
export function combinations(n: number, k: number): number {
  if (!Number.isFinite(n) || !Number.isFinite(k)) return 0;
  if (k < 0 || n < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const kk = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= kk; i += 1) {
    result = (result * (n - kk + i)) / i;
  }
  return Math.round(result);
}

/**
 * Hypergeometric PMF: P(X = k) when drawing `n` from population `N` with `K` successes.
 */
export function hypergeometricPMF(
  N: number,
  K: number,
  n: number,
  k: number,
): number {
  if (N < 0 || K < 0 || n < 0 || k < 0) return 0;
  if (n > N || K > N || k > n || k > K) return 0;
  const denom = combinations(N, n);
  if (denom === 0) return 0;
  return combinations(K, k) * combinations(N - K, n - k) / denom;
}

/**
 * P(X >= minK) via summing the PMF (exact for small YGO deck sizes).
 */
export function hypergeometricAtLeast(
  N: number,
  K: number,
  n: number,
  minK: number,
): number {
  if (minK <= 0) return 1;
  if (K < minK || n < minK) return 0;
  const maxK = Math.min(K, n);
  let p = 0;
  for (let k = minK; k <= maxK; k += 1) {
    p += hypergeometricPMF(N, K, n, k);
  }
  return p;
}

/** P(X >= 1) = 1 − P(X = 0). */
export function probabilityAtLeastOne(
  N: number,
  K: number,
  n: number,
): number {
  if (K <= 0 || n <= 0 || N <= 0) return 0;
  if (K >= N) return 1;
  return 1 - hypergeometricPMF(N, K, n, 0);
}

/** Starter access KPI: P(≥1 starter) for going 1st (5) or 2nd (6). */
export function starterAccessProbability(
  deckSize: number,
  starterCount: number,
  handSize: HandSize,
): number {
  return probabilityAtLeastOne(deckSize, starterCount, handSize);
}

/** P(≥2 interaction pieces) — Hand Traps / Board Breakers. */
export function interactionAtLeastTwoProbability(
  deckSize: number,
  interactionCount: number,
  handSize: HandSize,
): number {
  return hypergeometricAtLeast(deckSize, interactionCount, handSize, 2);
}

/** P(≥1 Garnet/Brick). */
export function brickProbability(
  deckSize: number,
  brickCount: number,
  handSize: HandSize,
): number {
  return probabilityAtLeastOne(deckSize, brickCount, handSize);
}

export type LabHandLabel = "Playable" | "Brick" | "Interaction-Heavy";

/**
 * Deterministic draw-lab classification from per-card role masks.
 *
 * - Interaction-Heavy: ≥2 interaction pieces (HT / BB)
 * - Brick: ≥1 garnet/brick and no starter
 * - Playable: ≥1 starter (and not interaction-heavy)
 * - Brick (fallback): no starter
 */
export function classifyLabHand(roleMasks: readonly number[]): LabHandLabel {
  let starters = 0;
  let interaction = 0;
  for (const m of roleMasks) {
    if (isStarter(m)) starters += 1;
    if (isInteraction(m)) interaction += 1;
  }
  if (interaction >= 2) return "Interaction-Heavy";
  // No starter ⇒ Brick (includes garnet-only / extender-only hands).
  if (starters === 0) return "Brick";
  return "Playable";
}

/**
 * Fisher–Yates shuffle (in-place). Optional RNG for deterministic tests.
 */
export function fisherYatesShuffle<T>(
  items: T[],
  random: () => number = Math.random,
): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
  return items;
}

/**
 * Deal an opening hand from role-mask deck copies.
 */
export function dealOpeningHand(
  roleMasks: readonly number[],
  handSize: HandSize,
  random: () => number = Math.random,
): number[] {
  const pool = [...roleMasks];
  fisherYatesShuffle(pool, random);
  return pool.slice(0, Math.min(handSize, pool.length));
}

/** Count copies matching a predicate over role masks. */
export function countMatching(
  roleMasks: readonly number[],
  predicate: (mask: number) => boolean,
): number {
  let n = 0;
  for (const m of roleMasks) {
    if (predicate(m)) n += 1;
  }
  return n;
}

export function countStarters(roleMasks: readonly number[]): number {
  return countMatching(roleMasks, isStarter);
}

export function countInteraction(roleMasks: readonly number[]): number {
  return countMatching(roleMasks, (m) =>
    (toUint32(m) & INTERACTION_MASK) !== 0,
  );
}

export function countBricks(roleMasks: readonly number[]): number {
  return countMatching(roleMasks, (m) => hasFlag(m, RoleFlags.GARNET_BRICK));
}
