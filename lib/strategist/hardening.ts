/**
 * Strategist Edge hardening helpers (PR 5).
 * Pure / offline — used by Jest + mirrored in the Edge Function.
 *
 * Contract: advice grounded in get_replacement_candidates; strip combo/matchup
 * soft-directs; compact candidate context for prompts.
 */

import {
  RoleFlags,
  decodeRoles,
  toUint32,
} from "@/lib/bitmask-decoder";
import {
  filterRecommendationsToPool,
  refuseEmptyCandidatePool,
  sanitizeSoftDirectCtas,
  stripsForbiddenSoftDirects,
  type StrategistError,
} from "@/lib/groq-guardrails";

/** Soft-direct hints removed in v1 Hardened (combo board / matchup flows gone). */
export const FORBIDDEN_REDIRECT_HINTS = new Set([
  "workshop_combos",
  "workshop_matchups",
]);

export interface CandidateCard {
  cardId: string;
  name: string;
  roleBitmask?: number;
  lockBitmask?: number;
  utilityScore?: number | null;
  archetype?: string | null;
}

export interface StructuredRecommendation {
  cardId: string;
  cardName?: string;
  title?: string;
  reason?: string;
  action?: "add" | "cut" | string;
}

export interface SoftDirectCta {
  label: string;
  href?: string;
}

/**
 * Normalize RPC / coach card ids to a stable string key.
 */
export function normalizeCardId(id: string | number | null | undefined): string {
  if (id == null) return "";
  return String(id).trim();
}

/**
 * Map get_replacement_candidates RPC rows → CandidateCard.
 */
export function mapReplacementCandidateRows(
  rows: readonly {
    card_id?: number | string;
    cardId?: number | string;
    name: string;
    role_bitmask?: number;
    roleBitmask?: number;
    lock_bitmask?: number;
    lockBitmask?: number;
    utility_score?: number | null;
    utilityScore?: number | null;
    archetype?: string | null;
  }[],
): CandidateCard[] {
  return rows
    .map((r) => ({
      cardId: normalizeCardId(r.card_id ?? r.cardId),
      name: r.name,
      roleBitmask: r.role_bitmask ?? r.roleBitmask,
      lockBitmask: r.lock_bitmask ?? r.lockBitmask,
      utilityScore: r.utility_score ?? r.utilityScore ?? null,
      archetype: r.archetype ?? null,
    }))
    .filter((c) => c.cardId.length > 0 && c.name.trim().length > 0);
}

/**
 * Default "needed roles" mask when the caller has no gap analysis —
 * starters, extenders, and interaction pieces.
 */
export function defaultNeededRoleMask(): number {
  return toUint32(
    RoleFlags.STARTER |
      RoleFlags.EXTENDER |
      RoleFlags.HAND_TRAP |
      RoleFlags.BOARD_BREAKER,
  );
}

/**
 * Compact, token-safe candidate block for Groq context.
 * Caps list length; includes id + name + decoded roles only.
 */
export function formatCandidatePoolForPrompt(
  pool: readonly CandidateCard[],
  limit = 12,
): string {
  if (pool.length === 0) {
    return "# REPLACEMENT_CANDIDATES\n(empty — do not invent adds)";
  }
  const lines = pool.slice(0, limit).map((c) => {
    const roles =
      c.roleBitmask != null ? decodeRoles(c.roleBitmask).join(",") : "";
    const roleSuffix = roles ? ` roles=${roles}` : "";
    return `- id=${c.cardId} ${c.name}${roleSuffix}`;
  });
  const truncated = pool.length > limit ? `\n…truncated ${pool.length - limit} more` : "";
  return `# REPLACEMENT_CANDIDATES\nAdvise adds ONLY from this pool.\n${lines.join("\n")}${truncated}`;
}

/**
 * Keep structured add recommendations inside the candidate pool.
 * Cuts (already-in-deck) are left alone when `action === "cut"`.
 */
export function groundRecommendationsInPool<
  T extends { cardId: string | number; action?: string },
>(
  recommendations: readonly T[],
  pool: readonly CandidateCard[],
): T[] {
  const allowed = new Set(pool.map((c) => c.cardId));
  return recommendations.filter((r) => {
    if (r.action === "cut") return true;
    return allowed.has(normalizeCardId(r.cardId));
  });
}

/**
 * Drop forbidden combo/matchup soft-direct redirect hints.
 */
export function stripForbiddenRedirectHint(
  hint: string | null | undefined,
): string | null | undefined {
  if (hint == null) return hint;
  if (FORBIDDEN_REDIRECT_HINTS.has(hint)) return undefined;
  if (!stripsForbiddenSoftDirects(hint)) return undefined;
  return hint;
}

/**
 * Post-process a coach-shaped payload: strip soft-directs + ground adds.
 */
export function hardenCoachPayload<
  T extends {
    answer?: string;
    redirectHint?: string | null;
    recommendations?: StructuredRecommendation[] | null;
    synergies?: Array<{ cardId?: string | number; title?: string }> | null;
    ctas?: SoftDirectCta[] | null;
  },
>(
  payload: T,
  pool: readonly CandidateCard[],
): T {
  const recommendations = payload.recommendations
    ? groundRecommendationsInPool(
        payload.recommendations.map((r) => ({
          ...r,
          cardId: normalizeCardId(r.cardId),
        })),
        pool,
      )
    : payload.recommendations;

  const synergies = payload.synergies
    ? payload.synergies.filter((s) => {
        const id = normalizeCardId(s.cardId);
        if (!id) return false;
        return pool.some((c) => c.cardId === id);
      })
    : payload.synergies;

  const ctas = payload.ctas
    ? sanitizeSoftDirectCtas(payload.ctas)
    : payload.ctas;

  return {
    ...payload,
    redirectHint: stripForbiddenRedirectHint(payload.redirectHint) ?? null,
    recommendations: recommendations as T["recommendations"],
    synergies: synergies as T["synergies"],
    ctas: ctas as T["ctas"],
  };
}

/**
 * When an add/synergy mode has an empty candidate pool, refuse advice.
 */
export function refuseIfEmptyPoolForAdds(args: {
  mode: string;
  poolSize: number;
}): StrategistError | { ok: true } {
  const needsPool =
    args.mode === "discover_synergy" || args.mode === "optimize";
  if (needsPool && args.poolSize <= 0) {
    return refuseEmptyCandidatePool();
  }
  return { ok: true };
}

/**
 * Stable hand fingerprint for cache keys (sorted card ids).
 */
export function fingerprintHand(
  handCardIds: readonly (string | number)[] | null | undefined,
): string | null {
  if (!handCardIds?.length) return null;
  return [...handCardIds]
    .map((id) => normalizeCardId(id))
    .filter(Boolean)
    .sort()
    .join(",");
}

/** Re-export pool filter for callers that already have { cardId } shapes. */
export { filterRecommendationsToPool };
