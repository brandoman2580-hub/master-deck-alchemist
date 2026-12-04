/**
 * Supabase-backed Strategist cache + 5-call budget (PR 5).
 * Cache → deck_assistant_cache (deck_hash + query_hash, 24h TTL).
 * Budget → strategist_call_log (rolling 24h window).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  GROQ_CACHE_TTL_MS,
  GROQ_RESUME_LATER_MESSAGE,
  GROQ_UNCACHED_CALL_LIMIT,
} from "./groq-guardrails.ts";

function splitCacheKey(cacheKey: string): { deckHash: string; queryHash: string } {
  const pipe = cacheKey.indexOf("|");
  if (pipe < 0) {
    return { deckHash: cacheKey, queryHash: "" };
  }
  return {
    deckHash: cacheKey.slice(0, pipe),
    queryHash: cacheKey.slice(pipe + 1),
  };
}

export type EdgeGuardrailEval<T> =
  | {
    allowed: true;
    cacheHit: true;
    response: T;
    remainingBudget: number;
    groqCalls: 0;
    unlimited: boolean;
  }
  | {
    allowed: true;
    cacheHit: false;
    remainingBudget: number;
    groqCalls: 1;
    unlimited: boolean;
  }
  | {
    allowed: false;
    reason: "budget_exhausted";
    message: string;
    remainingBudget: 0;
    groqCalls: 0;
  };

/**
 * Parse comma-separated user UUIDs from `STRATEGIST_UNLIMITED_USER_IDS`.
 * Defaults to empty so all users stay on the 5/24h budget unless opted in.
 */
export function parseUnlimitedUserIds(
  raw: string | undefined | null,
): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0),
  );
}

export function isUnlimitedUser(
  userId: string,
  rawAllowlist?: string | null,
): boolean {
  const normalized = userId?.trim().toLowerCase();
  if (!normalized) return false;
  const source =
    rawAllowlist !== undefined
      ? rawAllowlist
      : Deno.env.get("STRATEGIST_UNLIMITED_USER_IDS");
  return parseUnlimitedUserIds(source).has(normalized);
}

async function countRecentUncachedCalls(
  supabase: SupabaseClient,
  userId: string,
  nowMs: number,
): Promise<number> {
  const sinceIso = new Date(nowMs - GROQ_CACHE_TTL_MS).toISOString();
  const { count, error } = await supabase
    .from("strategist_call_log")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", sinceIso);
  if (error) {
    console.warn("[strategist] budget count failed:", error.message);
    return 0;
  }
  return count ?? 0;
}

export interface EdgeBudgetStatus {
  remainingBudget: number;
  limit: number;
  resetAtIso: string | null;
  unlimited: boolean;
}

export async function getEdgeBudgetStatus(
  supabase: SupabaseClient,
  userId: string,
  nowMs: number,
  unlimitedUserIds?: string | null,
): Promise<EdgeBudgetStatus> {
  if (isUnlimitedUser(userId, unlimitedUserIds)) {
    return {
      remainingBudget: GROQ_UNCACHED_CALL_LIMIT,
      limit: GROQ_UNCACHED_CALL_LIMIT,
      resetAtIso: null,
      unlimited: true,
    };
  }

  const sinceIso = new Date(nowMs - GROQ_CACHE_TTL_MS).toISOString();
  const { data, error } = await supabase
    .from("strategist_call_log")
    .select("created_at")
    .eq("user_id", userId)
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: true });

  if (error) {
    console.warn("[strategist] budget status failed:", error.message);
    return {
      remainingBudget: GROQ_UNCACHED_CALL_LIMIT,
      limit: GROQ_UNCACHED_CALL_LIMIT,
      resetAtIso: null,
      unlimited: false,
    };
  }

  const rows = data ?? [];
  const used = rows.length;
  const remainingBudget = Math.max(0, GROQ_UNCACHED_CALL_LIMIT - used);
  let resetAtIso: string | null = null;
  if (remainingBudget === 0 && rows.length > 0) {
    // A slot frees once enough rows age out that fewer than `limit` remain, so
    // with more than `limit` rows (concurrent calls) the oldest is not enough.
    const freeingRow = rows[Math.max(0, used - GROQ_UNCACHED_CALL_LIMIT)];
    const freeingMs = Date.parse(String(freeingRow.created_at));
    if (Number.isFinite(freeingMs)) {
      resetAtIso = new Date(freeingMs + GROQ_CACHE_TTL_MS).toISOString();
    }
  }
  return {
    remainingBudget,
    limit: GROQ_UNCACHED_CALL_LIMIT,
    resetAtIso,
    unlimited: false,
  };
}

export async function remainingUncachedBudgetDb(
  supabase: SupabaseClient,
  userId: string,
  nowMs: number,
): Promise<number> {
  const used = await countRecentUncachedCalls(supabase, userId, nowMs);
  return Math.max(0, GROQ_UNCACHED_CALL_LIMIT - used);
}

/**
 * Two historical migrations create deck_assistant_cache with different payload
 * columns (`suggestions` in 20260226, `result` in 20260318); both use
 * `create table if not exists`, so the live column depends on apply order.
 * The live project has `result` (jsonb NOT NULL) and no `suggestions`, so
 * `result` is tried first; `suggestions` stays as a fallback for older databases.
 */
type CachePayloadColumn = "suggestions" | "result";
const CACHE_WRITE_SHAPES: CachePayloadColumn[][] = [
  ["result"],
  ["suggestions"],
  ["suggestions", "result"],
];
let resolvedWriteShape: CachePayloadColumn[] | null = null;

/** Test hook: forget the payload column shape learned from a previous write. */
export function resetAdviceCacheShapeForTests(): void {
  resolvedWriteShape = null;
}

interface PostgrestLikeError {
  code?: string;
  message: string;
  details?: string | null;
  hint?: string | null;
}

function isShapeMismatchError(error: PostgrestLikeError): boolean {
  return (
    error.code === "PGRST204" ||
    error.code === "42703" ||
    error.code === "23502" ||
    /column .* (does not exist|could not be found)/i.test(error.message)
  );
}

function logCacheError(op: "read" | "write", error: PostgrestLikeError): void {
  console.error(`[strategist] cache ${op} failed:`, {
    code: error.code ?? null,
    message: error.message,
    details: error.details ?? null,
    hint: error.hint ?? null,
  });
}

export async function readAdviceCache<T>(
  supabase: SupabaseClient,
  cacheKey: string,
  nowMs: number,
): Promise<T | null> {
  const { deckHash, queryHash } = splitCacheKey(cacheKey);
  const { data, error } = await supabase
    .from("deck_assistant_cache")
    .select("*")
    .eq("deck_hash", deckHash)
    .eq("query_hash", queryHash)
    .maybeSingle();

  if (error) {
    logCacheError("read", error);
    return null;
  }
  const row = data as Record<string, unknown> | null;
  const payload = row?.result ?? row?.suggestions;
  if (!row || payload == null) {
    return null;
  }

  const createdAt = new Date(row.created_at as string).getTime();
  if (Number.isFinite(createdAt) && nowMs - createdAt > GROQ_CACHE_TTL_MS) {
    return null;
  }
  return payload as T;
}

/** Returns true when the row was stored. */
export async function writeAdviceCache<T>(
  supabase: SupabaseClient,
  cacheKey: string,
  response: T,
): Promise<boolean> {
  const { deckHash, queryHash } = splitCacheKey(cacheKey);
  const payload = response as unknown as Record<string, unknown>;
  const shapes = resolvedWriteShape ? [resolvedWriteShape] : CACHE_WRITE_SHAPES;

  for (const shape of shapes) {
    const row: Record<string, unknown> = {
      deck_hash: deckHash,
      query_hash: queryHash,
      created_at: new Date().toISOString(),
    };
    for (const column of shape) row[column] = payload;

    const { error } = await supabase
      .from("deck_assistant_cache")
      .upsert(row, { onConflict: "deck_hash,query_hash" });
    if (!error) {
      resolvedWriteShape = shape;
      return true;
    }
    if (!isShapeMismatchError(error)) {
      logCacheError("write", error);
      return false;
    }
  }
  resolvedWriteShape = null;
  console.error(
    "[strategist] cache write failed: deck_assistant_cache has neither a `suggestions` nor a `result` column",
  );
  return false;
}

export async function evaluateEdgeStrategistCall<T>(
  supabase: SupabaseClient,
  input: {
    userId: string;
    cacheKey: string;
    nowMs: number;
    unlimitedUserIds?: string | null;
  },
): Promise<EdgeGuardrailEval<T>> {
  const unlimited = isUnlimitedUser(input.userId, input.unlimitedUserIds);
  const remaining = unlimited
    ? GROQ_UNCACHED_CALL_LIMIT
    : await remainingUncachedBudgetDb(supabase, input.userId, input.nowMs);
  const cached = await readAdviceCache<T>(
    supabase,
    input.cacheKey,
    input.nowMs,
  );
  if (cached != null) {
    return {
      allowed: true,
      cacheHit: true,
      response: cached,
      remainingBudget: remaining,
      groqCalls: 0,
      unlimited,
    };
  }
  if (!unlimited && remaining <= 0) {
    return {
      allowed: false,
      reason: "budget_exhausted",
      message: GROQ_RESUME_LATER_MESSAGE,
      remainingBudget: 0,
      groqCalls: 0,
    };
  }
  return {
    allowed: true,
    cacheHit: false,
    remainingBudget: remaining,
    groqCalls: 1,
    unlimited,
  };
}

export async function commitUncachedEdgeCall<T>(
  supabase: SupabaseClient,
  input: {
    userId: string;
    cacheKey: string;
    response: T;
    nowMs: number;
    unlimited?: boolean;
  },
): Promise<{ remainingBudget: number; unlimited: boolean }> {
  const { error: logError } = await supabase.from("strategist_call_log").insert({
    user_id: input.userId,
    cache_key: input.cacheKey,
    created_at: new Date(input.nowMs).toISOString(),
  });
  if (logError) {
    console.warn("[strategist] call log insert failed:", logError.message);
  }
  await writeAdviceCache(supabase, input.cacheKey, input.response);
  if (input.unlimited) {
    return {
      remainingBudget: GROQ_UNCACHED_CALL_LIMIT,
      unlimited: true,
    };
  }
  const remainingBudget = await remainingUncachedBudgetDb(
    supabase,
    input.userId,
    input.nowMs,
  );
  return { remainingBudget, unlimited: false };
}
