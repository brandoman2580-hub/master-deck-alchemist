import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  candidateSearchTermsForIntent,
  type GroundedCandidate,
  type QueryIntent,
  roleMaskForQueryIntent,
} from "./grounding.ts";
import { mapReplacementCandidateRows } from "./hardening.ts";
import {
  detectHeuristicRoleSlugs,
  isRoleAllowedForCardType,
} from "../_shared/engine/card-role-heuristics.ts";

const ROLE_FLAG_HAND_TRAP = 1 << 3;
const ROLE_FLAG_BOARD_BREAKER = 1 << 4;

type CandidateSource =
  | "rpc"
  | "strategy_weights"
  | "card_intelligence"
  | "archetype"
  | "text_search";

interface TaggedCandidate extends GroundedCandidate {
  source: CandidateSource;
  weightRoles?: Set<string>;
}

export interface FetchCandidatePoolArgs {
  supabaseUrl: string;
  authHeader: string;
  serviceSupabase: SupabaseClient;
  /** Optional override for unit tests to inject a mock user-scoped RPC client. */
  userClient?: SupabaseClient | null;
  deckId: string;
  format?: "TCG" | "MASTER_DUEL";
  queryIntent: QueryIntent;
  primaryArchetype: string | null | undefined;
}

function strategyRolesForIntent(intent: QueryIntent): string[] {
  switch (intent) {
    case "hand_traps":
      return ["Hand Trap"];
    case "board_breakers":
      return ["Board Breaker"];
    case "matchup":
      return ["Hand Trap", "Board Breaker"];
    case "starters_consistency":
      return ["Starter"];
    case "extenders":
      return ["Extender"];
    case "vague_upgrade":
    case "cuts_ratios":
    case "general_qa":
      return ["Hand Trap", "Board Breaker", "Starter", "Extender"];
    default:
      return [];
  }
}

function isHeuristicBoardBreaker(type: string, desc: string): boolean {
  const slugs = detectHeuristicRoleSlugs({ type, desc });
  if (slugs.includes("board_breaker")) return true;
  const lower = desc.toLowerCase();
  return (
    lower.includes("negate the effects of all face-up monsters your opponent") ||
    lower.includes("tribute 1 monster your opponent controls") ||
    lower.includes("halve their atk") ||
    lower.includes("if your opponent controls more cards than you do")
  );
}

/**
 * Hand-trap admission for the candidate pool.
 *
 * Live `card_intelligence.role_bitmask` is heavily poisoned (~thousands of false
 * HAND_TRAP bits on normal traps / ED monsters / spells). Never trust the bare
 * bitmask. Curated `card_strategy_weights` may nominate before hydration; once
 * effect text is present, printed-text heuristics are authoritative.
 */
function isCandidateHandTrap(cand: TaggedCandidate): boolean {
  const type = cand.type || "";
  if (type && !isRoleAllowedForCardType("Hand Trap", type)) return false;
  if (!cand.desc) {
    return Boolean(cand.weightRoles?.has("Hand Trap"));
  }
  return detectHeuristicRoleSlugs({ type, desc: cand.desc }).includes(
    "hand_trap",
  );
}

function isCandidateBoardBreaker(cand: TaggedCandidate): boolean {
  if (!cand.desc) {
    return (
      Boolean(cand.weightRoles?.has("Board Breaker")) ||
      ((cand.roleBitmask ?? 0) & ROLE_FLAG_BOARD_BREAKER) !== 0
    );
  }
  if (cand.weightRoles?.has("Board Breaker")) return true;
  return isHeuristicBoardBreaker(cand.type || "", cand.desc);
}

function isOffArchetypeTextHit(
  cand: TaggedCandidate,
  primaryArchetype: string | null | undefined,
): boolean {
  if (cand.source !== "text_search") return false;
  const candArch = (cand.archetype || "").trim().toLowerCase();
  if (!candArch) return false;
  const deckArch = (primaryArchetype || "").trim().toLowerCase();
  if (deckArch && (candArch.includes(deckArch) || deckArch.includes(candArch))) {
    return false;
  }
  // Generic staple archetypes like Kaiju/Mulcharmy/Dominus come from curated
  // strategy weights or RPC; random text-search hits with another archetype
  // (e.g. Tearlaments Cryme on a Blue-Eyes deck) are off-archetype noise.
  return true;
}

/**
 * Filter & order raw candidates so every prompt gets an intent-relevant pool
 * without off-archetype counter-trap/spell noise (e.g. Tearlaments Cryme for
 * hand-trap or matchup queries).
 */
export function refineCandidatesForIntent(
  rawCandidates: readonly TaggedCandidate[],
  queryIntent: QueryIntent,
  primaryArchetype: string | null | undefined,
): GroundedCandidate[] {
  const deduped = new Map<string, TaggedCandidate>();
  for (const cand of rawCandidates) {
    const key = String(cand.cardId).trim();
    if (!key || !cand.name?.trim()) continue;
    const existing = deduped.get(key);
    if (!existing) {
      deduped.set(key, {
        ...cand,
        weightRoles: cand.weightRoles ? new Set(cand.weightRoles) : undefined,
      });
    } else {
      existing.roleBitmask =
        (existing.roleBitmask ?? 0) | (cand.roleBitmask ?? 0);
      if (!existing.desc && cand.desc) existing.desc = cand.desc;
      if (!existing.type && cand.type) existing.type = cand.type;
      if (!existing.archetype && cand.archetype) {
        existing.archetype = cand.archetype;
      }
      if (cand.weightRoles) {
        existing.weightRoles ??= new Set();
        for (const r of cand.weightRoles) existing.weightRoles.add(r);
      }
      if (
        existing.source === "text_search" &&
        cand.source !== "text_search"
      ) {
        existing.source = cand.source;
      }
    }
  }

  const all = [...deduped.values()];

  if (queryIntent === "hand_traps") {
    return all
      .filter(
        (c) =>
          !isOffArchetypeTextHit(c, primaryArchetype) &&
          isCandidateHandTrap(c),
      )
      .map(stripTag);
  }

  if (queryIntent === "board_breakers") {
    return all
      .filter(
        (c) =>
          !isOffArchetypeTextHit(c, primaryArchetype) &&
          isCandidateBoardBreaker(c),
      )
      .map(stripTag);
  }

  if (queryIntent === "matchup") {
    const clean = all.filter((c) => !isOffArchetypeTextHit(c, primaryArchetype));
    const handTraps = clean.filter((c) => isCandidateHandTrap(c));
    const breakers = clean.filter(
      (c) => !isCandidateHandTrap(c) && isCandidateBoardBreaker(c),
    );
    // Interleave hand traps and board breakers so matchup pools always carry both.
    const interleaved: GroundedCandidate[] = [];
    const maxLen = Math.max(handTraps.length, breakers.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < handTraps.length) interleaved.push(stripTag(handTraps[i]));
      if (i < breakers.length) interleaved.push(stripTag(breakers[i]));
    }
    return interleaved;
  }

  return all
    .filter((c) => !isOffArchetypeTextHit(c, primaryArchetype))
    .map(stripTag);
}

function stripTag(cand: TaggedCandidate): GroundedCandidate {
  return {
    cardId: cand.cardId,
    name: cand.name,
    type: cand.type,
    archetype: cand.archetype,
    desc: cand.desc,
    roleBitmask: cand.roleBitmask,
  };
}

/**
 * Rebuild a fresh, intent-matched candidate pool for every Strategist prompt.
 * Order of sources:
 *   1. `get_replacement_candidates` RPC (role-masked, deck/banlist-filtered)
 *   2. Direct `card_strategy_weights` curated staples/roles fallback (and
 *      `card_intelligence` bitmask fallback if needed)
 *   3. On-archetype lookup + safe `.ilike("desc", ...)` DB search fallback
 *   4. Card metadata hydration + strict intent/off-archetype refinement
 */
export async function fetchQueryAwareCandidatePool(
  args: FetchCandidatePoolArgs,
): Promise<GroundedCandidate[]> {
  const rawCandidates: TaggedCandidate[] = [];
  const neededRoleMask = roleMaskForQueryIntent(args.queryIntent);
  const format = args.format ?? "MASTER_DUEL";
  let rpcSucceeded = false;
  let rpcCount = 0;

  // 1) Query role-masked replacement candidates via RPC
  const anonKey =
    Deno.env.get("SUPABASE_ANON_KEY") ||
    Deno.env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const userClient =
    args.userClient !== undefined
      ? args.userClient
      : anonKey
      ? createClient(args.supabaseUrl, anonKey, {
        global: { headers: { Authorization: args.authHeader } },
      })
      : null;

  if (userClient) {
    const { data, error } = await userClient.rpc("get_replacement_candidates", {
      p_deck_id: args.deckId,
      p_needed_role_mask: neededRoleMask,
      p_avoid_lock_mask: 0,
      p_limit: 24,
    });
    if (error) {
      console.warn(
        "[strategist] get_replacement_candidates failed; using direct DB fallback:",
        {
          code: error.code ?? null,
          message: error.message,
          details: error.details ?? null,
          hint: error.hint ?? null,
          queryIntent: args.queryIntent,
          neededRoleMask,
        },
      );
    } else {
      rpcSucceeded = true;
      const mapped = mapReplacementCandidateRows(
        (data ?? []) as Array<{
          card_id: number;
          name: string;
          role_bitmask: number;
          archetype?: string | null;
        }>,
      );
      rpcCount = mapped.length;
      for (const item of mapped) {
        rawCandidates.push({
          cardId: item.cardId,
          name: item.name,
          roleBitmask: item.roleBitmask,
          source: "rpc",
        });
      }
    }
  }

  // 2) Direct DB fallback / enrichment via curated `card_strategy_weights`.
  // Always enrich for hand-trap / breaker / matchup intents: RPC bitmasks are
  // noisy, and decks that already run the top staples would otherwise get a
  // pool of false-positive "HAND_TRAP" traps (e.g. Tearlaments Cryme).
  const desiredRoles = strategyRolesForIntent(args.queryIntent);
  const alwaysEnrichWeights =
    args.queryIntent === "hand_traps" ||
    args.queryIntent === "board_breakers" ||
    args.queryIntent === "matchup";
  if (
    desiredRoles.length > 0 &&
    (alwaysEnrichWeights || !rpcSucceeded || rpcCount < 10)
  ) {
    const { data: weightRows, error: weightError } = await args.serviceSupabase
      .from("card_strategy_weights")
      .select("card_id, role, synergy_weight")
      .eq("format", format)
      .in("role", desiredRoles)
      .order("synergy_weight", { ascending: false })
      .limit(60);

    if (weightError) {
      console.warn(
        "[strategist] card_strategy_weights fallback failed:",
        weightError.message,
      );
    } else {
      const byId = new Map<string, Set<string>>();
      for (const row of weightRows ?? []) {
        const id = String(row.card_id ?? "").trim();
        const role = String(row.role ?? "").trim();
        if (!id || !/^\d+$/.test(id)) continue;
        let roles = byId.get(id);
        if (!roles) {
          roles = new Set<string>();
          byId.set(id, roles);
        }
        if (role) roles.add(role);
      }
      for (const [cardId, weightRoles] of byId.entries()) {
        let mask = 0;
        if (weightRoles.has("Hand Trap")) mask |= ROLE_FLAG_HAND_TRAP;
        if (weightRoles.has("Board Breaker")) mask |= ROLE_FLAG_BOARD_BREAKER;
        rawCandidates.push({
          cardId,
          name: "",
          roleBitmask: mask,
          source: "strategy_weights",
          weightRoles,
        });
      }
    }
  }

  // 2b) Direct `card_intelligence` fallback if RPC failed and curated pool is still thin
  if (!rpcSucceeded && rawCandidates.length < 8 && neededRoleMask > 0) {
    const { data: ciRows, error: ciError } = await args.serviceSupabase
      .from("card_intelligence")
      .select("card_id, role_bitmask, utility_score")
      .gt("role_bitmask", 0)
      .order("utility_score", { ascending: false })
      .limit(80);
    if (ciError) {
      console.warn(
        "[strategist] card_intelligence fallback failed:",
        ciError.message,
      );
    } else {
      for (const row of ciRows ?? []) {
        const mask = Number(row.role_bitmask ?? 0);
        if ((mask & neededRoleMask) === 0) continue;
        rawCandidates.push({
          cardId: String(row.card_id),
          name: "",
          roleBitmask: mask,
          source: "card_intelligence",
        });
      }
    }
  }

  // 3) Archetype support lookup (for archetype/consistency/ED/upgrade intents)
  const { data: archetypeRows } =
    args.primaryArchetype &&
      (args.queryIntent === "archetype_support" ||
        args.queryIntent === "vague_upgrade" ||
        args.queryIntent === "ed_summon" ||
        args.queryIntent === "extra_deck" ||
        args.queryIntent === "starters_consistency" ||
        args.queryIntent === "extenders")
      ? await args.serviceSupabase
        .from("cards")
        .select("id, name, type, desc, archetype")
        .ilike("archetype", `%${args.primaryArchetype.replace(/%/g, "")}%`)
        .limit(18)
      : { data: null };

  for (const row of archetypeRows ?? []) {
    if (row.id != null && row.name) {
      rawCandidates.push({
        cardId: String(row.id),
        name: String(row.name),
        type: String(row.type || ""),
        archetype: row.archetype ? String(row.archetype) : null,
        desc: String(row.desc || ""),
        source: "archetype",
      });
    }
  }

  // 4) Safe text-search fallback (uses `.ilike("desc", ...)` instead of `.or(...)`
  //    so commas or punctuation in card text phrases never break PostgREST syntax).
  const searchTerms = candidateSearchTermsForIntent(
    args.queryIntent,
    args.primaryArchetype ?? null,
  );
  for (const term of searchTerms.slice(0, 5)) {
    const clean = term.replace(/[%]/g, "").trim();
    if (clean.length < 3) continue;
    const { data: rows, error } = await args.serviceSupabase
      .from("cards")
      .select("id, name, type, desc, archetype")
      .ilike("desc", `%${clean}%`)
      .limit(10);
    if (error) {
      console.warn("[strategist] candidate search failed:", error.message);
      continue;
    }
    for (const row of rows ?? []) {
      if (row.id != null && row.name) {
        rawCandidates.push({
          cardId: String(row.id),
          name: String(row.name),
          type: String(row.type || ""),
          archetype: row.archetype ? String(row.archetype) : null,
          desc: String(row.desc || ""),
          source: "text_search",
        });
      }
    }
  }

  // 5) Hydrate any RPC / weights / intelligence candidates missing card fields
  const missingCardIds = [
    ...new Set(
      rawCandidates
        .filter((c) => !c.name || !c.desc || !c.type)
        .map((c) => Number(c.cardId))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ].slice(0, 80);

  if (missingCardIds.length > 0) {
    const { data: cardRows, error: hydrateError } = await args.serviceSupabase
      .from("cards")
      .select("id, name, type, desc, archetype")
      .in("id", missingCardIds);
    if (hydrateError) {
      console.warn(
        "[strategist] candidate hydration failed:",
        hydrateError.message,
      );
    } else {
      const cardById = new Map<
        number,
        { name: string; type: string; desc: string; archetype: string | null }
      >();
      for (const row of cardRows ?? []) {
        cardById.set(Number(row.id), {
          name: String(row.name || ""),
          type: String(row.type || ""),
          desc: String(row.desc || ""),
          archetype: row.archetype ? String(row.archetype) : null,
        });
      }
      for (const cand of rawCandidates) {
        const match = cardById.get(Number(cand.cardId));
        if (match) {
          if (!cand.name) cand.name = match.name;
          if (!cand.desc) cand.desc = match.desc;
          if (!cand.type) cand.type = match.type;
          if (!cand.archetype) cand.archetype = match.archetype;
        }
      }
    }
  }

  return refineCandidatesForIntent(
    rawCandidates,
    args.queryIntent,
    args.primaryArchetype,
  );
}
