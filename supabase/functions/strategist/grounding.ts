/**
 * Deno mirror of lib/strategist/grounding.ts (PR 5b).
 * Query-aware Strategist grounding, exact deck manifest, token-budgeted card
 * texts, candidate pool diversity, and prose↔CTA alignment.
 */

import {
  detectHeuristicRoleSlugs,
  isExtraDeckMonsterType,
} from "../_shared/engine/card-role-heuristics.ts";

const RoleFlags = {
  STARTER: 1 << 0,
  ONE_CARD_COMBO: 1 << 1,
  EXTENDER: 1 << 2,
  HAND_TRAP: 1 << 3,
  BOARD_BREAKER: 1 << 4,
  ENGINE_REQUIREMENT: 1 << 5,
  GARNET_BRICK: 1 << 6,
  DEFENSIVE_TRAP: 1 << 7,
} as const;

function toUint32(mask: number): number {
  return mask >>> 0;
}

export interface GroundingDeckEntry {
  cardId: number;
  count?: number;
}

export interface GroundingDeck {
  mainDeck: GroundingDeckEntry[];
  extraDeck: GroundingDeckEntry[];
  sideDeck: GroundingDeckEntry[];
}

export interface GroundingCard {
  id: number;
  name: string;
  type?: string | null;
  race?: string | null;
  attribute?: string | null;
  level?: number | null;
  atk?: string | number | null;
  def?: string | number | null;
  archetype?: string | null;
  desc?: string | null;
}

export interface ManifestEntry {
  name: string;
  normalizedName: string;
  count: number;
  cardIds: number[];
  section: "main" | "extra" | "side";
  type: string;
  race?: string | null;
  attribute?: string | null;
  level?: number | null;
  archetype?: string | null;
  desc?: string | null;
}

export interface DeckManifestSummary {
  mainTotal: number;
  extraTotal: number;
  sideTotal: number;
  totalCards: number;
  mainMonsters: number;
  mainSpells: number;
  mainTraps: number;
  extraSynchro: number;
  extraFusion: number;
  extraXyz: number;
  extraLink: number;
  isMainLegal: boolean;
  isExtraLegal: boolean;
  isSideLegal: boolean;
  primaryArchetype: string | null;
}

export interface DeckManifest {
  main: ManifestEntry[];
  extra: ManifestEntry[];
  side: ManifestEntry[];
  summary: DeckManifestSummary;
}

export type QueryIntent =
  | "ed_summon"
  | "hand_traps"
  | "board_breakers"
  | "starters_consistency"
  | "extenders"
  | "extra_deck"
  | "archetype_support"
  | "cuts_ratios"
  | "matchup"
  | "vague_upgrade"
  | "general_qa";

export interface GroundedCandidate {
  cardId: string;
  name: string;
  type?: string | null;
  archetype?: string | null;
  desc?: string | null;
  roleBitmask?: number;
  utilityScore?: number | null;
}

export interface AlignedRecommendation {
  cardId: number;
  cardName: string;
  reason: string;
  priority: "high" | "medium" | "low";
  canAdd: boolean;
  synergyScore: number;
}

export const TOKEN_BUDGET_CHARS = {
  manifestMax: 2800,
  cardTextsMax: 4800,
  namedCardDescCap: 520,
  deckCardDescCap: 280,
  candidatePoolMax: 2400,
  candidateDescCap: 200,
} as const;

export function normalizeCardNameKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function isSpellType(type: string): boolean {
  return type.toLowerCase().includes("spell");
}

function isTrapType(type: string): boolean {
  return type.toLowerCase().includes("trap");
}

function isNormalMonster(type: string): boolean {
  const t = type.toLowerCase();
  return t.includes("normal monster") || t === "normal tuner monster";
}

function formatShortMeta(entry: ManifestEntry): string {
  const parts: string[] = [entry.type];
  if (
    entry.level != null &&
    !isSpellType(entry.type) &&
    !isTrapType(entry.type)
  ) {
    parts.push(`Lv ${entry.level}`);
  }
  if (entry.attribute && entry.race) {
    parts.push(`${entry.attribute} ${entry.race}`);
  }
  return parts.join(", ");
}

export function buildDeckManifest(
  deck: GroundingDeck,
  allCards: readonly GroundingCard[],
): DeckManifest {
  const cardById = new Map<number, GroundingCard>();
  for (const card of allCards) {
    cardById.set(card.id, card);
  }

  const buildSection = (
    entries: readonly GroundingDeckEntry[],
    section: "main" | "extra" | "side",
  ): ManifestEntry[] => {
    const byName = new Map<string, ManifestEntry>();
    for (const entry of entries) {
      const card = cardById.get(entry.cardId);
      const name = card?.name?.trim() || `Unknown Card #${entry.cardId}`;
      const key = normalizeCardNameKey(name) || `id:${entry.cardId}`;
      const qty = Math.max(1, Math.floor(entry.count ?? 1));
      const existing = byName.get(key);
      if (existing) {
        existing.count += qty;
        if (!existing.cardIds.includes(entry.cardId)) {
          existing.cardIds.push(entry.cardId);
        }
        if (!existing.desc && card?.desc) {
          existing.desc = card.desc;
        }
      } else {
        byName.set(key, {
          name,
          normalizedName: key,
          count: qty,
          cardIds: [entry.cardId],
          section,
          type: card?.type?.trim() || "Card",
          race: card?.race ?? null,
          attribute: card?.attribute ?? null,
          level: card?.level ?? null,
          archetype: card?.archetype ?? null,
          desc: card?.desc ?? null,
        });
      }
    }
    return [...byName.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
  };

  const main = buildSection(deck.mainDeck, "main");
  const extra = buildSection(deck.extraDeck, "extra");
  const side = buildSection(deck.sideDeck, "side");

  let mainTotal = 0;
  let mainMonsters = 0;
  let mainSpells = 0;
  let mainTraps = 0;
  const archetypeCounts = new Map<string, number>();

  for (const m of main) {
    mainTotal += m.count;
    if (isSpellType(m.type)) mainSpells += m.count;
    else if (isTrapType(m.type)) mainTraps += m.count;
    else mainMonsters += m.count;
    if (m.archetype?.trim()) {
      archetypeCounts.set(
        m.archetype.trim(),
        (archetypeCounts.get(m.archetype.trim()) ?? 0) + m.count,
      );
    }
  }

  let extraTotal = 0;
  let extraSynchro = 0;
  let extraFusion = 0;
  let extraXyz = 0;
  let extraLink = 0;
  for (const e of extra) {
    extraTotal += e.count;
    const t = e.type.toLowerCase();
    if (t.includes("synchro")) extraSynchro += e.count;
    else if (t.includes("fusion")) extraFusion += e.count;
    else if (t.includes("xyz")) extraXyz += e.count;
    else if (t.includes("link")) extraLink += e.count;
    if (e.archetype?.trim()) {
      archetypeCounts.set(
        e.archetype.trim(),
        (archetypeCounts.get(e.archetype.trim()) ?? 0) + e.count,
      );
    }
  }

  const sideTotal = side.reduce((sum, s) => sum + s.count, 0);

  let primaryArchetype: string | null = null;
  let bestArchCount = 0;
  for (const [arch, count] of archetypeCounts) {
    if (count > bestArchCount) {
      primaryArchetype = arch;
      bestArchCount = count;
    }
  }

  return {
    main,
    extra,
    side,
    summary: {
      mainTotal,
      extraTotal,
      sideTotal,
      totalCards: mainTotal + extraTotal + sideTotal,
      mainMonsters,
      mainSpells,
      mainTraps,
      extraSynchro,
      extraFusion,
      extraXyz,
      extraLink,
      isMainLegal: mainTotal >= 40 && mainTotal <= 60,
      isExtraLegal: extraTotal <= 15,
      isSideLegal: sideTotal <= 15,
      primaryArchetype,
    },
  };
}

export function formatDeckManifestForPrompt(
  manifest: DeckManifest,
  formatLabel: string = "Master Duel",
): string {
  const s = manifest.summary;
  const lines: string[] = [
    "# LIVE_DECK_SUMMARY (computed in code — authoritative)",
    `- Format: ${formatLabel} (legal Main Deck: 40–60 cards; Extra: 0–15; Side: 0–15)`,
    `- Totals: Main ${s.mainTotal} (${s.mainMonsters} Monsters, ${s.mainSpells} Spells, ${s.mainTraps} Traps) | Extra ${s.extraTotal} (Synchro ${s.extraSynchro}, Fusion ${s.extraFusion}, Xyz ${s.extraXyz}, Link ${s.extraLink}) | Side ${s.sideTotal}`,
    `- Legality: Main=${s.isMainLegal ? "LEGAL" : "ILLEGAL"}, Extra=${s.isExtraLegal ? "LEGAL" : "ILLEGAL"}, Side=${s.isSideLegal ? "LEGAL" : "ILLEGAL"}${s.mainTotal >= 40 && s.mainTotal <= 44 ? " (40–44 cards is normal and legal; do NOT call it an error or major brick driver)" : ""}`,
    `- Primary archetype: ${s.primaryArchetype ?? "Mixed / Unclassified"}`,
    "",
    "# FULL_DECK_MANIFEST (exact copy counts — NEVER contradict these counts)",
    `## MAIN DECK (${s.mainTotal} cards)`,
  ];

  for (const entry of manifest.main) {
    lines.push(`- ${entry.name} x${entry.count} (${formatShortMeta(entry)})`);
  }

  lines.push(`## EXTRA DECK (${s.extraTotal} cards)`);
  if (manifest.extra.length === 0) {
    lines.push("- (empty)");
  } else {
    for (const entry of manifest.extra) {
      lines.push(`- ${entry.name} x${entry.count} (${formatShortMeta(entry)})`);
    }
  }

  lines.push(`## SIDE DECK (${s.sideTotal} cards)`);
  if (manifest.side.length === 0) {
    lines.push("- (empty)");
  } else {
    for (const entry of manifest.side) {
      lines.push(`- ${entry.name} x${entry.count} (${formatShortMeta(entry)})`);
    }
  }

  return lines.join("\n");
}

export interface DeckRoleBreakdown {
  starters: ManifestEntry[];
  extenders: ManifestEntry[];
  handTraps: ManifestEntry[];
  boardBreakers: ManifestEntry[];
  /** Main Deck cards whose text has no starter, extender, or hand-trap effect. */
  other: ManifestEntry[];
  /** Extra Deck monsters; listed separately because they can never open a hand. */
  extraDeck: ManifestEntry[];
}

/**
 * Per-card role lists from each card's database type and text. Only Main Deck
 * cards can be starters, extenders, or hand traps.
 */
export function buildDeckRoleBreakdown(manifest: DeckManifest): DeckRoleBreakdown {
  const breakdown: DeckRoleBreakdown = {
    starters: [],
    extenders: [],
    handTraps: [],
    boardBreakers: [],
    other: [],
    extraDeck: [...manifest.extra],
  };
  for (const entry of manifest.main) {
    if (isExtraDeckMonsterType(entry.type)) {
      breakdown.extraDeck.push(entry);
      continue;
    }
    const slugs = detectHeuristicRoleSlugs({ type: entry.type, desc: entry.desc });
    if (slugs.includes("starter")) breakdown.starters.push(entry);
    if (slugs.includes("extender")) breakdown.extenders.push(entry);
    if (slugs.includes("hand_trap")) breakdown.handTraps.push(entry);
    if (slugs.includes("board_breaker")) breakdown.boardBreakers.push(entry);
    if (
      !slugs.includes("starter") &&
      !slugs.includes("extender") &&
      !slugs.includes("hand_trap")
    ) {
      breakdown.other.push(entry);
    }
  }
  return breakdown;
}

const ROLE_QUESTION_RE =
  /\b(starters?|extenders?|hand\s*traps?|hts?|roles?|openers?|interruptions?|board\s*breakers?)\b/i;

export function isRoleQuestion(question: string, intent: QueryIntent): boolean {
  return (
    intent === "hand_traps" ||
    intent === "starters_consistency" ||
    intent === "extenders" ||
    ROLE_QUESTION_RE.test(question)
  );
}

export function formatDeckRolesForPrompt(breakdown: DeckRoleBreakdown): string {
  const list = (entries: ManifestEntry[]): string => {
    if (entries.length === 0) return "none";
    const copies = entries.reduce((sum, e) => sum + e.count, 0);
    return `${copies} copies — ${entries.map((e) => `${e.name} x${e.count}`).join("; ")}`;
  };
  return [
    "# DECK_ROLES (computed in code from each card's database type and text — authoritative)",
    "When asked which cards are starters, extenders, or hand traps, use these lists exactly. Do not move a card into a list it is not in. Extra Deck monsters are never starters, extenders, or hand traps. Spells are never hand traps.",
    `- Starters: ${list(breakdown.starters)}`,
    `- Extenders: ${list(breakdown.extenders)}`,
    `- Hand traps: ${list(breakdown.handTraps)}`,
    `- Board breakers: ${list(breakdown.boardBreakers)}`,
    `- Main Deck cards with no starter/extender/hand-trap text (payoffs, bosses, other spells/traps): ${list(breakdown.other)}`,
    `- Extra Deck (summoned during combos, never in the opening hand): ${list(breakdown.extraDeck)}`,
  ].join("\n");
}

export function classifyQueryIntent(question: string): QueryIntent {
  const q = question.trim().toLowerCase();
  if (
    /\b(how\s+(do|can|should)\s+i\s+(best\s+)?summon|summon\s+.{2,60}|bring\s+out|make\s+.{2,40}(dragon|knight|king|spirit|tyrant|synchro|fusion|xyz|link)|materials?\s+(for|to)|synchro\s+summon|fusion\s+summon|xyz\s+summon|link\s+summon)\b/i
      .test(q)
  ) {
    return "ed_summon";
  }
  if (
    /\b(hand\s*traps?|hts?|interruption|interruptions|disruption)\b/i.test(q)
  ) {
    return "hand_traps";
  }
  if (
    /\b(board\s*breakers?|breakers?|going\s+second|break\s+boards?|backrow\s+removal|floodgate)\b/i
      .test(q)
  ) {
    return "board_breakers";
  }
  if (/\b(extenders?|extend|play\s+through|follow[- ]?up)\b/i.test(q)) {
    return "extenders";
  }
  if (
    /\b(extra\s*deck|synchro|fusion|xyz|link|boss\s+monster)\b/i.test(q) &&
    /\b(add|recommend|suggest|replace|upgrade|improve|cut|options?)\b/i.test(q)
  ) {
    return "extra_deck";
  }
  // Ratio / copy-count asks must win over "consistency" — the Tune ratios chip
  // prompt contains both words and was mis-routed to starters_consistency.
  if (
    /\b(cut|cuts|trim|shave|ratio|ratios|copies|copy|pitch|40\s*cards?|41\s*cards?)\b/i
      .test(q)
  ) {
    return "cuts_ratios";
  }
  if (
    /\b(starters?|consistency|brick|bricking|bricky|openers?|unplayable)\b/i
      .test(q)
  ) {
    return "starters_consistency";
  }
  if (
    /\b(vs\.?|versus|against|matchup|snake[- ]?eye|tenpai|yubel|branded|fiendsmith|ryzeal|maliss|labrynth|kashtira|tearlaments)\b/i
      .test(q)
  ) {
    return "matchup";
  }
  if (
    /\b(synergy|synergies|tech|techs|package|splash|support|add|recommend|suggest|upgrade)\b/i
      .test(q)
  ) {
    return "archetype_support";
  }
  if (
    /^(make\s+it\s+better|improve\s+(it|this|my\s+deck)|fix\s+(it|this|my\s+deck)|help\s*(me)?|any\s+tips\??|thoughts\??|rate\s+(it|this|my\s+deck))\b/i
      .test(q)
  ) {
    return "vague_upgrade";
  }
  return "general_qa";
}

export function extractQueryCardNames(
  question: string,
  entities: readonly string[] = [],
  deckCards: readonly { name: string }[] = [],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const trimmed = raw.trim().replace(/[?.!,;]+$/, "").trim();
    const key = normalizeCardNameKey(trimmed);
    if (!trimmed || key.length < 3 || seen.has(key)) return;
    seen.add(key);
    out.push(trimmed);
  };

  for (const e of entities) push(e);

  const normalizedQuestion = normalizeCardNameKey(question);
  const sortedDeck = [...deckCards].sort(
    (a, b) => b.name.length - a.name.length,
  );
  for (const card of sortedDeck) {
    const cardKey = normalizeCardNameKey(card.name);
    if (cardKey.length >= 4 && normalizedQuestion.includes(cardKey)) {
      push(card.name);
    }
  }

  for (const m of question.matchAll(/["'“”]([^"'“”]{3,80})["'“”]/g)) {
    if (m[1]) push(m[1]);
  }

  const titleRegex =
    /\b([A-Z][A-Za-z0-9'":-]+(?:[\s-]+(?:of|the|and|&|with|in|to|for|on|at|from|by)?[\s-]*[A-Z0-9][A-Za-z0-9'":-]*){1,7})\b/g;
  for (const m of question.matchAll(titleRegex)) {
    const phrase = m[1]?.trim();
    if (!phrase) continue;
    if (
      /^(What|Why|How|Where|When|Which|Show|Find|Convert|Optimize|Bridge|Rework|Should|Would|Could|Can)\b/i
        .test(phrase)
    ) {
      continue;
    }
    push(phrase);
  }

  return out.slice(0, 16);
}

function trimEffect(desc: string | null | undefined, maxChars: number): string {
  const clean = (desc || "").replace(/\s+/g, " ").trim();
  if (!clean) return "(no effect text)";
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

export interface RelevantCardTextItem {
  id: number;
  name: string;
  section: "main" | "extra" | "side" | "external";
  type: string;
  text: string;
  isNamed: boolean;
}

export function selectRelevantCardTexts(args: {
  question: string;
  intent: QueryIntent;
  manifest: DeckManifest;
  namedCards: readonly GroundingCard[];
  maxTotalChars?: number;
  namedDescCap?: number;
  deckDescCap?: number;
}): RelevantCardTextItem[] {
  const {
    question,
    intent,
    manifest,
    namedCards,
    maxTotalChars = TOKEN_BUDGET_CHARS.cardTextsMax,
    namedDescCap = TOKEN_BUDGET_CHARS.namedCardDescCap,
    deckDescCap = TOKEN_BUDGET_CHARS.deckCardDescCap,
  } = args;

  const qLower = question.toLowerCase();
  const namedKeys = new Set(namedCards.map((c) => normalizeCardNameKey(c.name)));
  const allManifestEntries: ManifestEntry[] = [
    ...manifest.extra,
    ...manifest.main,
    ...manifest.side,
  ];
  const manifestByKey = new Map(
    allManifestEntries.map((e) => [e.normalizedName, e]),
  );

  const items: RelevantCardTextItem[] = [];
  const includedKeys = new Set<string>();
  let usedChars = 0;

  const tryAdd = (item: RelevantCardTextItem): boolean => {
    const key = normalizeCardNameKey(item.name);
    if (includedKeys.has(key)) return false;
    const cost = item.name.length + item.type.length + item.text.length + 24;
    if (usedChars + cost > maxTotalChars && items.length > 0) return false;
    includedKeys.add(key);
    usedChars += cost;
    items.push(item);
    return true;
  };

  for (const card of namedCards) {
    const key = normalizeCardNameKey(card.name);
    const inDeck = manifestByKey.get(key);
    const type = card.type?.trim() || inDeck?.type || "Card";
    const text = isNormalMonster(type)
      ? "Normal Monster (no effect)."
      : trimEffect(card.desc ?? inDeck?.desc, namedDescCap);
    tryAdd({
      id: card.id,
      name: card.name,
      section: inDeck?.section ?? "external",
      type,
      text,
      isNamed: true,
    });
  }

  const namedTextCombined = namedCards
    .map((c) => `${c.name} ${c.desc ?? ""}`.toLowerCase())
    .join(" ");

  const scoredDeck = allManifestEntries
    .filter((e) => !includedKeys.has(e.normalizedName))
    .map((entry) => {
      const desc = (entry.desc || "").toLowerCase();
      const type = entry.type.toLowerCase();
      let score = 0;

      if (namedKeys.has(entry.normalizedName)) score += 100;

      if (intent === "ed_summon" || intent === "extra_deck") {
        if (entry.section === "extra") score += 25;
        if (type.includes("tuner")) score += 35;
        if (
          desc.includes("synchro") ||
          desc.includes("fusion") ||
          desc.includes("xyz") ||
          desc.includes("link")
        ) {
          score += 28;
        }
        if (desc.includes("special summon")) score += 18;
        if (
          manifest.summary.primaryArchetype &&
          entry.archetype?.toLowerCase() ===
            manifest.summary.primaryArchetype.toLowerCase()
        ) {
          score += 12;
        }
        if (namedTextCombined.includes(entry.name.toLowerCase())) score += 45;
      } else if (
        intent === "hand_traps" ||
        intent === "board_breakers" ||
        intent === "matchup"
      ) {
        if (
          desc.includes("from your hand") ||
          desc.includes("discard this card")
        ) {
          score += 32;
        }
        if (
          desc.includes("negate") ||
          desc.includes("destroy") ||
          desc.includes("banish")
        ) {
          score += 18;
        }
        if (entry.section === "main") score += 10;
      } else {
        if (entry.section === "main") score += 15;
        if (entry.count >= 2) score += 8;
        if (desc.includes("add") && desc.includes("deck")) score += 18;
        if (desc.includes("special summon")) score += 14;
        if (entry.section === "extra") score += 6;
      }

      for (const word of qLower.split(/\W+/)) {
        if (
          word.length >= 4 &&
          (entry.name.toLowerCase().includes(word) || desc.includes(word))
        ) {
          score += 10;
        }
      }

      if (isNormalMonster(entry.type)) {
        score -= 10;
      }

      return { entry, score };
    })
    .sort((a, b) => b.score - a.score || b.entry.count - a.entry.count);

  for (const { entry } of scoredDeck) {
    const text = isNormalMonster(entry.type)
      ? "Normal Monster (no effect)."
      : trimEffect(entry.desc, deckDescCap);
    const added = tryAdd({
      id: entry.cardIds[0] ?? 0,
      name: entry.name,
      section: entry.section,
      type: entry.type,
      text,
      isNamed: false,
    });
    if (!added && usedChars >= maxTotalChars - 120) break;
  }

  return items;
}

export function formatRelevantCardTextsForPrompt(
  items: readonly RelevantCardTextItem[],
): string {
  if (items.length === 0) return "";
  const lines = [
    "# RELEVANT_CARD_TEXTS (official DB text — ground mechanics & summoning materials here)",
  ];
  for (const item of items) {
    const tag = item.section === "external" ? "DB" : item.section.toUpperCase();
    lines.push(`- [${tag}] ${item.name} (${item.type}): ${item.text}`);
  }
  return lines.join("\n");
}

export function roleMaskForQueryIntent(intent: QueryIntent): number {
  switch (intent) {
    case "hand_traps":
      return toUint32(RoleFlags.HAND_TRAP);
    case "board_breakers":
    case "matchup":
      return toUint32(RoleFlags.BOARD_BREAKER | RoleFlags.HAND_TRAP);
    case "starters_consistency":
    case "cuts_ratios":
      return toUint32(RoleFlags.STARTER | RoleFlags.ONE_CARD_COMBO);
    case "extenders":
      return toUint32(RoleFlags.EXTENDER);
    case "extra_deck":
    case "ed_summon":
      return toUint32(RoleFlags.ENGINE_REQUIREMENT | RoleFlags.EXTENDER);
    case "archetype_support":
    case "vague_upgrade":
    case "general_qa":
    default:
      return toUint32(
        RoleFlags.STARTER |
          RoleFlags.EXTENDER |
          RoleFlags.HAND_TRAP |
          RoleFlags.BOARD_BREAKER,
      );
  }
}

export function candidateSearchTermsForIntent(
  intent: QueryIntent,
  primaryArchetype: string | null,
): string[] {
  switch (intent) {
    case "hand_traps":
      return [
        "from your hand to the GY",
        "discard this card; negate",
        "activate this card from your hand",
        "discard this card; Special Summon",
      ];
    case "board_breakers":
      return [
        "negate the effects of all face-up monsters your opponent currently controls",
        "destroy all Spell and Trap Cards your opponent controls",
        "Tribute 1 monster your opponent controls",
        "banish all cards",
      ];
    case "matchup":
      return [
        "from your hand to the GY",
        "discard this card; negate",
        "activate this card from your hand",
        "negate the effects of all face-up monsters your opponent currently controls",
        "destroy all Spell and Trap Cards your opponent controls",
      ];
    case "extenders":
      return primaryArchetype
        ? [primaryArchetype, "Special Summon this card from your hand"]
        : ["Special Summon this card from your hand"];
    case "starters_consistency":
    case "archetype_support":
      return primaryArchetype
        ? [primaryArchetype, "from your Deck to your hand"]
        : ["from your Deck to your hand"];
    case "extra_deck":
    case "ed_summon":
      return primaryArchetype ? [primaryArchetype] : ["1 Tuner +"];
    case "cuts_ratios":
    case "vague_upgrade":
    case "general_qa":
    default:
      return primaryArchetype
        ? [primaryArchetype, "from your hand to the GY"]
        : ["from your hand to the GY"];
  }
}

export function isCardLegalToAdd(args: {
  cardName: string;
  currentCopiesInDeck: number;
  banlist: Record<string, string>;
}): boolean {
  const key = normalizeCardNameKey(args.cardName);
  const raw =
    args.banlist[args.cardName] ??
    Object.entries(args.banlist).find(
      ([n]) => normalizeCardNameKey(n) === key,
    )?.[1];
  const status = (raw || "").trim().toLowerCase();
  const maxCopies =
    status === "forbidden" || status === "banned"
      ? 0
      : status === "limited"
      ? 1
      : status === "semi-limited" || status === "semi limited"
      ? 2
      : 3;
  return maxCopies > 0 && args.currentCopiesInDeck < maxCopies;
}

export function filterCandidatePool(args: {
  candidates: readonly GroundedCandidate[];
  manifest: DeckManifest;
  banlist: Record<string, string>;
  priorRecommendedCardIds?: readonly (string | number)[];
  rejectedCardIds?: readonly (string | number)[];
  allowRevisitPrior?: boolean;
  limit?: number;
}): GroundedCandidate[] {
  const {
    candidates,
    manifest,
    banlist,
    priorRecommendedCardIds = [],
    rejectedCardIds = [],
    allowRevisitPrior = false,
    limit = 12,
  } = args;

  const deckIds = new Set<string>();
  const deckNames = new Set<string>();
  for (const entry of [...manifest.main, ...manifest.extra, ...manifest.side]) {
    deckNames.add(entry.normalizedName);
    for (const id of entry.cardIds) deckIds.add(String(id));
  }

  const priorSet = new Set(priorRecommendedCardIds.map((id) => String(id).trim()));
  const rejectedSet = new Set(rejectedCardIds.map((id) => String(id).trim()));
  const seenNames = new Set<string>();

  const out: GroundedCandidate[] = [];
  for (const cand of candidates) {
    const id = String(cand.cardId).trim();
    const normName = normalizeCardNameKey(cand.name);
    if (!id || !normName) continue;
    if (seenNames.has(normName)) continue;
    if (deckIds.has(id) || deckNames.has(normName)) continue;
    if (rejectedSet.has(id)) continue;
    if (!allowRevisitPrior && priorSet.has(id)) continue;
    if (
      !isCardLegalToAdd({
        cardName: cand.name,
        currentCopiesInDeck: 0,
        banlist,
      })
    ) {
      continue;
    }
    seenNames.add(normName);
    out.push(cand);
    if (out.length >= limit) break;
  }

  return out;
}

export function formatQueryCandidatePoolForPrompt(
  pool: readonly GroundedCandidate[],
  intent: QueryIntent,
  maxTotalChars: number = TOKEN_BUDGET_CHARS.candidatePoolMax,
  descCap: number = TOKEN_BUDGET_CHARS.candidateDescCap,
): string {
  if (pool.length === 0) {
    return "# CANDIDATE_POOL\n(none available — do not invent out-of-deck card adds)";
  }
  const lines = [
    `# CANDIDATE_POOL (intent=${intent}; legal out-of-deck adds only — recommend adds ONLY from here)`,
  ];
  let used = lines[0].length;
  for (const c of pool) {
    const desc = trimEffect(c.desc, descCap);
    const meta = c.type ? ` (${c.type})` : "";
    const line = `- id=${c.cardId} | ${c.name}${meta}: ${desc}`;
    if (used + line.length + 1 > maxTotalChars && lines.length > 1) break;
    lines.push(line);
    used += line.length + 1;
  }
  return lines.join("\n");
}

function answerMentionsCardName(answer: string, cardName: string): boolean {
  const cleanName = cardName.trim();
  if (cleanName.length < 3) return false;
  if (answer.toLowerCase().includes(cleanName.toLowerCase())) return true;
  const normAnswer = normalizeCardNameKey(answer);
  const normName = normalizeCardNameKey(cleanName);
  if (normName.length >= 5 && normAnswer.includes(normName)) return true;
  return false;
}

export function alignRecommendationsToAnswer(args: {
  answer: string;
  modelRecommendedIds?: readonly (string | number)[];
  modelRecommendations?: readonly {
    cardId?: string | number;
    cardName?: string;
    title?: string;
    reason?: string;
    effectLines?: string[];
  }[];
  candidatePool: readonly GroundedCandidate[];
  verifiedExternalCards?: readonly GroundingCard[];
  manifest: DeckManifest;
  banlist: Record<string, string>;
  limit?: number;
}): AlignedRecommendation[] {
  const {
    answer,
    modelRecommendedIds = [],
    modelRecommendations = [],
    candidatePool,
    verifiedExternalCards = [],
    manifest,
    banlist,
    limit = 6,
  } = args;

  if (!answer.trim()) return [];

  const deckCopiesByName = new Map<string, number>();
  for (const entry of [...manifest.main, ...manifest.extra, ...manifest.side]) {
    deckCopiesByName.set(
      entry.normalizedName,
      (deckCopiesByName.get(entry.normalizedName) ?? 0) + entry.count,
    );
  }

  const catalog: GroundedCandidate[] = [...candidatePool];
  const seenIds = new Set(catalog.map((c) => String(c.cardId)));
  for (const ext of verifiedExternalCards) {
    const id = String(ext.id);
    if (!seenIds.has(id)) {
      seenIds.add(id);
      catalog.push({
        cardId: id,
        name: ext.name,
        type: ext.type,
        archetype: ext.archetype,
        desc: ext.desc,
      });
    }
  }

  const preferredIds = new Set<string>([
    ...modelRecommendedIds.map((id) => String(id).trim()),
    ...modelRecommendations
      .map((r) => (r.cardId != null ? String(r.cardId).trim() : ""))
      .filter(Boolean),
  ]);

  const reasonById = new Map<string, string>();
  for (const rec of modelRecommendations) {
    const id = rec.cardId != null ? String(rec.cardId).trim() : "";
    const reason =
      rec.reason?.trim() ||
      (rec.effectLines ?? []).join(". ").trim() ||
      "";
    if (id && reason) reasonById.set(id, reason);
  }

  const mentioned = catalog
    .filter((card) => answerMentionsCardName(answer, card.name))
    .filter((card) => {
      const copies = deckCopiesByName.get(normalizeCardNameKey(card.name)) ?? 0;
      return isCardLegalToAdd({
        cardName: card.name,
        currentCopiesInDeck: copies,
        banlist,
      });
    })
    .sort((a, b) => {
      const aPref = preferredIds.has(String(a.cardId)) ? 1 : 0;
      const bPref = preferredIds.has(String(b.cardId)) ? 1 : 0;
      if (aPref !== bPref) return bPref - aPref;
      const aIdx = answer.toLowerCase().indexOf(a.name.toLowerCase());
      const bIdx = answer.toLowerCase().indexOf(b.name.toLowerCase());
      return (aIdx < 0 ? 99999 : aIdx) - (bIdx < 0 ? 99999 : bIdx);
    });

  const deduped: AlignedRecommendation[] = [];
  const seenNames = new Set<string>();
  for (const card of mentioned) {
    const key = normalizeCardNameKey(card.name);
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    const idStr = String(card.cardId);
    const numId = Number(idStr);
    if (!Number.isFinite(numId) || numId <= 0) continue;
    const reason = reasonById.get(idStr) || trimEffect(card.desc, 160);
    deduped.push({
      cardId: numId,
      cardName: card.name,
      reason,
      priority: deduped.length < 2 ? "high" : "medium",
      canAdd: true,
      synergyScore: 0.8,
    });
    if (deduped.length >= limit) break;
  }

  return deduped;
}

/**
 * Bump when candidate-pool / grounding semantics change so poisoned 24h
 * `deck_assistant_cache` rows (e.g. pre-#35 Cryme hand-trap answers, lone
 * dash list formatting from bold-lift) miss.
 */
export const STRATEGIST_ADVICE_CACHE_SCHEMA = 3;

export function buildIntentAwareCacheKey(args: {
  deckHash: string;
  userQuery: string;
  intent: QueryIntent;
  handFingerprint?: string | null;
}): string {
  const normalizedQuery = args.userQuery
    .trim()
    .toLowerCase()
    .replace(/[^\w\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const hand = args.handFingerprint?.trim()
    ? `|hand:${args.handFingerprint.trim()}`
    : "";
  return `${args.deckHash}|v${STRATEGIST_ADVICE_CACHE_SCHEMA}:${args.intent}:${normalizedQuery}${hand}`;
}

function isLoneListMarker(line: string): boolean {
  return /^([-*•]|\d{1,2}\.)$/.test(line.trim());
}

function liftInlineBoldHeadings(segment: string): string {
  return segment.replace(
    /([^\n])[ \t]*(\*\*[^*\n]{2,80}\*\*)[ \t]*(?=\S)/g,
    "$1\n\n$2\n\n",
  );
}

/**
 * Normalize markdown so mid-flow bold "headings" and lists are scannable.
 * Models often emit `**Heading**` inline; push those onto their own lines.
 * Preserve `- **Card**: …` list titles (do not leave lone `-` lines).
 */
export function normalizeAnswerMarkdown(text: string): string {
  let out = text.replace(/\r\n/g, "\n");
  out = out.replace(/([^\n])[ \t]+([-*•])[ \t]+(?=\S)/g, "$1\n$2 ");
  out = out.replace(/([^\n])[ \t]+(\d{1,2}\.)[ \t]+(?=\S)/g, "$1\n$2 ");

  const rebuilt: string[] = [];
  const pushParts = (parts: string[], listPrefix?: string) => {
    let first = true;
    for (const part of parts) {
      const cleaned = part.replace(/[ \t]+$/g, "");
      if (isLoneListMarker(cleaned)) continue;
      if (!cleaned) {
        if (!first) rebuilt.push("");
        continue;
      }
      if (first && listPrefix) {
        rebuilt.push(`${listPrefix} ${cleaned}`);
      } else {
        rebuilt.push(cleaned);
      }
      first = false;
    }
  };

  for (const rawLine of out.split("\n")) {
    const line = rawLine.replace(/[ \t]+$/g, "");
    if (isLoneListMarker(line)) {
      continue;
    }

    const listMatch = line.trim().match(/^([-*•]|\d{1,2}\.)\s+(.*)$/);
    if (listMatch) {
      const marker = listMatch[1]!;
      const body = listMatch[2]!;
      if (
        /^\*\*[^*\n]+\*\*/.test(body) ||
        /^(Add|Increase|Decrease|Cut|Keep|Trim|Remove|Run|Play)\b[\s\S]*\*\*[^*\n]+\*\*/i.test(
          body,
        )
      ) {
        rebuilt.push(`${marker} ${body}`);
        continue;
      }
      pushParts(liftInlineBoldHeadings(body).split("\n"), marker);
      continue;
    }

    pushParts(liftInlineBoldHeadings(line).split("\n"));
  }

  out = rebuilt.join("\n");
  out = out.replace(/\n{3,}/g, "\n\n");
  return out.trim();
}

export function sanitizeUserFacingAnswer(text: string): string {
  let out = text;
  out = out.replace(/\bMAIN_OVER_MINIMUM\b/gi, "");
  out = out.replace(/\bLOW_STARTER_DENSITY\b/gi, "");
  out = out.replace(/\bLOW_INTERACTION\b/gi, "");
  out = out.replace(/\bPACKAGE_LOCK_CONFLICT\b/gi, "");
  out = out.replace(/\(?\s*evidence\s*:\s*[^)\n]+\)?/gi, "");
  out = out.replace(/\b(?:condition|variant|restriction):[a-z0-9_.:->]+/gi, "");
  out = out.replace(/\bcard:\d+\b/gi, "");
  // Player-facing leaks: "variant 14558127", "candidate 37478723", passcodes
  out = out.replace(
    /\b(?:variant|candidate|passcode|card[_\s-]?id|card\s*#)\s*[:=#-]?\s*\d{5,}\b/gi,
    "",
  );
  out = out.replace(/\(\s*(?:id|passcode|variant|candidate)\s*[:=]?\s*\d{5,}\s*\)/gi, "");
  out = out.replace(/\(\s*[%≈,;\s]*\)/g, "");
  out = out.replace(/\(\s*%,\s*/g, "(");
  // Collapse horizontal whitespace only — preserve newlines for markdown
  out = out.replace(/[^\S\n]{2,}/g, " ");
  out = out.replace(/[ \t]+\n/g, "\n");
  out = normalizeAnswerMarkdown(out);
  return out.trim();
}
