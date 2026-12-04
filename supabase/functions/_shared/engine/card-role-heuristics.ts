/**
 * Shared multi-role card heuristics for Facts Brain + Strategist.
 * Curated `card_strategy_weights` rows always win; this is the fallback only.
 */

import type { CardRoleTag, EngineFormat } from "./types.ts";

export type HeuristicRoleSlug =
  | "starter"
  | "extender"
  | "hand_trap"
  | "board_breaker"
  | "endboard"
  | "lock";

export interface HeuristicCardInput {
  id?: number;
  name?: string;
  type: string;
  desc?: string | null;
  atk?: number | string | null;
}

export interface StrategyWeightCoverageRow {
  cardId: string;
  format: EngineFormat;
  role: CardRoleTag | string;
}

export interface RoleCoverageSourceStats {
  totalCards: number;
  curatedCards: number;
  heuristicOnlyCards: number;
  /** Fraction of unique cards that have at least one curated weight row. */
  curatedCoverageRatio: number;
}

/** Fusion / Synchro / Xyz / Link monsters (incl. Pendulum hybrids) live in the Extra Deck. */
export function isExtraDeckMonsterType(type: string | null | undefined): boolean {
  return /\b(fusion|synchro|xyz|link)\b/i.test(type || "");
}

const HAND_SELF_COST =
  /\b(discard this card|this card from your hand|reveal this card in your hand)\b/;
const OPPONENT_TURN_CONTEXT =
  /\(quick effect\)|during your opponent's|during either player's|when a card or effect is activated|(if|when) your opponent (activates|normal|special|adds|draws)/;

/**
 * Hand trap = the card's own effect is used from the hand in response to the
 * opponent. Both halves must sit in the same effect clause; a Quick Effect
 * elsewhere in the text (e.g. Blue-Eyes Jet Dragon) does not count.
 */
function isHandActivatedDisruptionText(desc: string, type: string): boolean {
  if (type.includes("spell")) return false;
  if (type.includes("trap")) {
    return desc.includes("activate this card from your hand");
  }
  const clauses = desc.split(/(?<=[.●])\s+|\n+/);
  return clauses.some(
    (clause) => HAND_SELF_COST.test(clause) && OPPONENT_TURN_CONTEXT.test(clause),
  );
}

/**
 * Detect strategic roles from official card text (multi-label).
 * Extra Deck monsters are never starters, extenders, or hand traps; Spells are
 * never hand traps; Normal Monsters have no effect text to classify.
 */
export function detectHeuristicRoleSlugs(
  card: HeuristicCardInput,
): HeuristicRoleSlug[] {
  const roles: HeuristicRoleSlug[] = [];
  const desc = (card.desc || "").toLowerCase();
  const type = (card.type || "").toLowerCase();
  const atk = Number(card.atk ?? 0);
  const isNormal =
    type.includes("normal monster") || type === "normal tuner monster";
  const isExtraDeckMonster = isExtraDeckMonsterType(type);
  const isMainDeckEngine = !isNormal && !isExtraDeckMonster;

  const isHandActivatedDisruption =
    isMainDeckEngine && isHandActivatedDisruptionText(desc, type);

  if (isHandActivatedDisruption) {
    roles.push("hand_trap");
  }

  if (
    isMainDeckEngine &&
    !isHandActivatedDisruption &&
    (desc.includes("search") ||
      (desc.includes("add") &&
        desc.includes("from your deck") &&
        desc.includes("to your hand")) ||
      (desc.includes("special summon") && desc.includes("from your deck")) ||
      (desc.includes("set 1") && desc.includes("from your deck")))
  ) {
    roles.push("starter");
  }

  if (
    isMainDeckEngine &&
    !isHandActivatedDisruption &&
    ((desc.includes("special summon") &&
      (desc.includes("from your hand") ||
        desc.includes("from your gy") ||
        desc.includes("from your graveyard"))) ||
      (desc.includes("send 1") && desc.includes("from your deck to the gy")) ||
      desc.includes("mill") ||
      (desc.includes("discard") && desc.includes("draw")))
  ) {
    roles.push("extender");
  }

  if (
    desc.includes("destroy all") ||
    desc.includes("banish all") ||
    desc.includes("return all") ||
    desc.includes("send all") ||
    (desc.includes("destroy") && desc.includes("opponent")) ||
    (desc.includes("banish") && desc.includes("opponent") && desc.includes("controls"))
  ) {
    roles.push("board_breaker");
  }

  const isExtraType =
    type.includes("synchro") ||
    type.includes("xyz") ||
    type.includes("fusion") ||
    type.includes("link") ||
    type.includes("pendulum");

  if (
    ((desc.includes("cannot be") || desc.includes("unaffected")) &&
      type.includes("monster")) ||
    (atk >= 2500 && desc.includes("negate")) ||
    (isExtraType &&
      (desc.includes("negate") ||
        desc.includes("unaffected") ||
        desc.includes("cannot be destroyed")))
  ) {
    roles.push("endboard");
  }

  if (
    desc.includes("cannot special summon") ||
    desc.includes("floodgate") ||
    desc.includes("neither player can") ||
    desc.includes("each player can only")
  ) {
    roles.push("lock");
  }

  return [...new Set(roles)];
}

/**
 * Reject curated role tags the card's printed type makes impossible, so a bad
 * `card_strategy_weights` row cannot list an Extra Deck boss as a Starter or a
 * Spell as a Hand Trap.
 */
export function isRoleAllowedForCardType(
  role: CardRoleTag | string,
  cardType: string | null | undefined,
): boolean {
  const type = (cardType || "").toLowerCase();
  const isNormal =
    type.includes("normal monster") || type === "normal tuner monster";
  if (role === "Starter" || role === "Extender") {
    return !isNormal && !isExtraDeckMonsterType(type);
  }
  if (role === "Hand Trap") {
    return !isNormal && !isExtraDeckMonsterType(type) && !type.includes("spell");
  }
  return true;
}

/**
 * Map heuristic slugs onto Facts Brain `card_role_tag` enum values.
 */
export function heuristicSlugsToCardRoleTags(
  slugs: HeuristicRoleSlug[],
): CardRoleTag[] {
  const mapped: CardRoleTag[] = [];
  for (const slug of slugs) {
    switch (slug) {
      case "starter":
        mapped.push("Starter");
        break;
      case "extender":
        mapped.push("Extender");
        break;
      case "hand_trap":
        mapped.push("Hand Trap");
        break;
      case "board_breaker":
        mapped.push("Board Breaker");
        break;
      case "endboard":
        mapped.push("Endboard");
        break;
      case "lock":
        mapped.push("Lock");
        break;
      default:
        break;
    }
  }
  return [...new Set(mapped)];
}

/**
 * Measure how many unique deck cards have curated weights vs heuristic-only.
 */
export function measureWeightCoverage(
  cardIds: Array<number | string>,
  weights: StrategyWeightCoverageRow[],
  format: EngineFormat,
): RoleCoverageSourceStats {
  const uniqueIds = [
    ...new Set(
      cardIds
        .map((id) => String(id))
        .filter((id) => id.length > 0 && id !== "NaN"),
    ),
  ];
  const curatedIds = new Set(
    weights
      .filter((w) => w.format === format)
      .map((w) => String(w.cardId)),
  );
  let curatedCards = 0;
  for (const id of uniqueIds) {
    if (curatedIds.has(id)) curatedCards += 1;
  }
  const totalCards = uniqueIds.length;
  const heuristicOnlyCards = Math.max(0, totalCards - curatedCards);
  return {
    totalCards,
    curatedCards,
    heuristicOnlyCards,
    curatedCoverageRatio: totalCards === 0 ? 0 : curatedCards / totalCards,
  };
}
