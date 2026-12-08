/**
 * Deno mirror of lib/strategist/hardening.ts (PR 5).
 */

import {
  refuseEmptyCandidatePool,
  sanitizeSoftDirectCtas,
  stripsForbiddenSoftDirects,
  type StrategistError,
} from "./groq-guardrails.ts";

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

export function normalizeCardId(
  id: string | number | null | undefined,
): string {
  if (id == null) return "";
  return String(id).trim();
}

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

/** Starter | Extender | Hand Trap | Board Breaker */
export function defaultNeededRoleMask(): number {
  return (1 << 0) | (1 << 2) | (1 << 3) | (1 << 4);
}

export function formatCandidatePoolForPrompt(
  pool: readonly CandidateCard[],
  limit = 12,
): string {
  if (pool.length === 0) {
    return "# REPLACEMENT_CANDIDATES\n(empty — do not invent adds)";
  }
  const lines = pool.slice(0, limit).map((c) => {
    return `- id=${c.cardId} ${c.name}`;
  });
  const truncated = pool.length > limit
    ? `\n…truncated ${pool.length - limit} more`
    : "";
  return `# REPLACEMENT_CANDIDATES\nAdvise adds ONLY from this pool.\n${lines.join("\n")}${truncated}`;
}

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

export function stripForbiddenRedirectHint(
  hint: string | null | undefined,
): string | null | undefined {
  if (hint == null) return hint;
  if (FORBIDDEN_REDIRECT_HINTS.has(hint)) return undefined;
  if (!stripsForbiddenSoftDirects(hint)) return undefined;
  return hint;
}

export function hardenCoachPayload<
  T extends {
    answer?: string;
    redirectHint?: string | null;
    recommendations?:
      | Array<{ cardId: string | number; action?: string; [k: string]: unknown }>
      | null;
    synergies?: Array<{ cardId?: string | number; title?: string }> | null;
    ctas?: Array<{ label: string; href?: string }> | null;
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

  const ctas = payload.ctas ? sanitizeSoftDirectCtas(payload.ctas) : payload.ctas;

  return {
    ...payload,
    redirectHint: stripForbiddenRedirectHint(payload.redirectHint) ?? null,
    recommendations: recommendations as T["recommendations"],
    synergies: synergies as T["synergies"],
    ctas: ctas as T["ctas"],
  };
}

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
