/**
 * Opening Hand & Hypergeometric Lab — deck expansion + KPI assembly.
 * Prefers `card_intelligence` bitmasks; falls back to text heuristics.
 */

import {
  RoleFlags,
  decodeRoles,
  encodeRoles,
  type RoleFlagName,
} from "@/lib/bitmask-decoder";
import {
  HAND_SIZE_FIRST,
  HAND_SIZE_SECOND,
  brickProbability,
  countBricks,
  countInteraction,
  countStarters,
  interactionAtLeastTwoProbability,
  starterAccessProbability,
  type HandSize,
} from "@/lib/hypergeometric";
import {
  detectHeuristicRoleSlugs,
  type HeuristicRoleSlug,
} from "@/lib/engine/card-role-heuristics";
import type { CardIntelligenceRow } from "@/types/card-intelligence";

/** Minimal card shape needed to expand a main-deck lab pool. */
export interface LabCardInput {
  id: number;
  name: string;
  type: string;
  desc?: string | null;
  atk?: number | string | null;
  card_images?: { image_url_small?: string; image_url?: string }[];
  /** Optional quantity when deck stores counted rows instead of copies. */
  count?: number;
}

/** One physical main-deck copy for shuffle / KPI math. */
export interface LabCardCopy {
  cardId: number;
  name: string;
  roleMask: number;
  imageUrlSmall?: string;
}

export interface LabDeckCounts {
  deckSize: number;
  starters: number;
  interaction: number;
  bricks: number;
}

export interface LabHandKpis {
  handSize: HandSize;
  starterAccess: number;
  interactionAtLeastTwo: number;
  brickChance: number;
}

export interface LabAnalytics {
  counts: LabDeckCounts;
  goingFirst: LabHandKpis;
  goingSecond: LabHandKpis;
}

const ROLE_LABELS: Record<RoleFlagName, string> = {
  STARTER: "Starter",
  ONE_CARD_COMBO: "1-Card Combo",
  EXTENDER: "Extender",
  HAND_TRAP: "Hand Trap",
  BOARD_BREAKER: "Board Breaker",
  ENGINE_REQUIREMENT: "Engine",
  GARNET_BRICK: "Brick",
  DEFENSIVE_TRAP: "Trap",
};

function heuristicSlugToRoles(slugs: HeuristicRoleSlug[]): RoleFlagName[] {
  const roles: RoleFlagName[] = [];
  for (const slug of slugs) {
    switch (slug) {
      case "starter":
        roles.push("STARTER");
        break;
      case "extender":
        roles.push("EXTENDER");
        break;
      case "hand_trap":
        roles.push("HAND_TRAP");
        break;
      case "board_breaker":
        roles.push("BOARD_BREAKER");
        break;
      case "endboard":
        roles.push("ENGINE_REQUIREMENT");
        break;
      case "lock":
        roles.push("DEFENSIVE_TRAP");
        break;
      default:
        break;
    }
  }
  return [...new Set(roles)];
}

/**
 * Encode a role bitmask from card text when DB intelligence is missing/zero.
 */
export function heuristicRoleMask(card: LabCardInput): number {
  return encodeRoles(heuristicSlugToRoles(detectHeuristicRoleSlugs(card)));
}

/**
 * Resolve role mask: DB wins when non-zero; otherwise heuristic fallback.
 */
export function resolveRoleMask(
  card: LabCardInput,
  intelligence: ReadonlyMap<number, CardIntelligenceRow> | null | undefined,
): number {
  const row = intelligence?.get(card.id);
  if (row && row.role_bitmask !== 0) return row.role_bitmask >>> 0;
  return heuristicRoleMask(card);
}

/**
 * Expand main-deck cards into per-copy lab entries (one shuffleable copy each).
 */
export function expandMainDeckForLab(
  cards: readonly LabCardInput[],
  intelligence?: ReadonlyMap<number, CardIntelligenceRow> | null,
): LabCardCopy[] {
  const out: LabCardCopy[] = [];
  for (const card of cards) {
    const copies = Math.max(1, card.count ?? 1);
    const roleMask = resolveRoleMask(card, intelligence);
    const imageUrlSmall =
      card.card_images?.[0]?.image_url_small ||
      card.card_images?.[0]?.image_url;
    for (let i = 0; i < copies; i += 1) {
      out.push({
        cardId: card.id,
        name: card.name,
        roleMask,
        imageUrlSmall,
      });
    }
  }
  return out;
}

export function labDeckCounts(copies: readonly LabCardCopy[]): LabDeckCounts {
  const roleMasks = copies.map((c) => c.roleMask);
  return {
    deckSize: copies.length,
    starters: countStarters(roleMasks),
    interaction: countInteraction(roleMasks),
    bricks: countBricks(roleMasks),
  };
}

function kpisForHandSize(
  counts: LabDeckCounts,
  handSize: HandSize,
): LabHandKpis {
  return {
    handSize,
    starterAccess: starterAccessProbability(
      counts.deckSize,
      counts.starters,
      handSize,
    ),
    interactionAtLeastTwo: interactionAtLeastTwoProbability(
      counts.deckSize,
      counts.interaction,
      handSize,
    ),
    brickChance: brickProbability(counts.deckSize, counts.bricks, handSize),
  };
}

/**
 * Exact hypergeo KPIs for going 1st (5) and going 2nd (6).
 */
export function computeLabAnalytics(
  copies: readonly LabCardCopy[],
): LabAnalytics {
  const counts = labDeckCounts(copies);
  return {
    counts,
    goingFirst: kpisForHandSize(counts, HAND_SIZE_FIRST),
    goingSecond: kpisForHandSize(counts, HAND_SIZE_SECOND),
  };
}

/** Human-readable role badges for a mask (empty → Generic). */
export function roleBadgeLabels(roleMask: number): string[] {
  const names = decodeRoles(roleMask).map((n) => ROLE_LABELS[n]);
  return names.length > 0 ? names : ["Generic"];
}

/** Whether a mask carries any interaction (HT ∪ BB). */
export function hasInteractionRole(roleMask: number): boolean {
  return (
    (roleMask >>> 0 &
      (RoleFlags.HAND_TRAP | RoleFlags.BOARD_BREAKER)) !==
    0
  );
}

export function formatProbabilityPercent(p: number): string {
  if (!Number.isFinite(p)) return "—";
  return `${(p * 100).toFixed(1)}%`;
}
