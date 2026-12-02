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
  }
  | {
    allowed: true;
    cacheHit: false;
    remainingBudget: number;
    groqCalls: 1;
  }
  | {
    allowed: false;
    reason: "budget_exhausted";
    message: string;
    remainingBudget: 0;
    groqCalls: 0;
  };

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
}

export async function getEdgeBudgetStatus(
  supabase: SupabaseClient,
  userId: string,
  nowMs: number,
): Promise<EdgeBudgetStatus> {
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
    };
  }

  const rows = data ?? [];
  const used = rows.length;
  const remainingBudget = Math.max(0, GROQ_UNCACHED_CALL_LIMIT - used);
  let resetAtIso: string | null = null;
  if (remainingBudget === 0 && rows.length > 0) {
    const oldestMs = Date.parse(String(rows[0].created_at));
    if (Number.isFinite(oldestMs)) {
      resetAtIso = new Date(oldestMs + GROQ_CACHE_TTL_MS).toISOString();
    }
  }
  return {
    remainingBudget,
    limit: GROQ_UNCACHED_CALL_LIMIT,
    resetAtIso,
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

export async function readAdviceCache<T>(
  supabase: SupabaseClient,
  cacheKey: string,
  nowMs: number,
): Promise<T | null> {
  const { deckHash, queryHash } = splitCacheKey(cacheKey);
  const { data, error } = await supabase
    .from("deck_assistant_cache")
    .select("suggestions, created_at")
    .eq("deck_hash", deckHash)
    .eq("query_hash", queryHash)
    .maybeSingle();

  if (error || !data?.suggestions) {
    if (error) {
      console.warn("[strategist] cache read failed:", error.message);
    }
    return null;
  }

  const createdAt = new Date(data.created_at as string).getTime();
  if (Number.isFinite(createdAt) && nowMs - createdAt > GROQ_CACHE_TTL_MS) {
    return null;
  }
  return data.suggestions as T;
}

export async function writeAdviceCache<T>(
  supabase: SupabaseClient,
  cacheKey: string,
  response: T,
): Promise<void> {
  const { deckHash, queryHash } = splitCacheKey(cacheKey);
  const { error } = await supabase.from("deck_assistant_cache").upsert(
    {
      deck_hash: deckHash,
      query_hash: queryHash,
      suggestions: response as unknown as Record<string, unknown>,
      created_at: new Date().toISOString(),
    },
    { onConflict: "deck_hash,query_hash" },
  );
  if (error) {
    console.warn("[strategist] cache write failed:", error.message);
  }
}

export async function evaluateEdgeStrategistCall<T>(
  supabase: SupabaseClient,
  input: { userId: string; cacheKey: string; nowMs: number },
): Promise<EdgeGuardrailEval<T>> {
  const remaining = await remainingUncachedBudgetDb(
    supabase,
    input.userId,
    input.nowMs,
  );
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
    };
  }
  if (remaining <= 0) {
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
  };
}

export async function commitUncachedEdgeCall<T>(
  supabase: SupabaseClient,
  input: {
    userId: string;
    cacheKey: string;
    response: T;
    nowMs: number;
  },
): Promise<{ remainingBudget: number }> {
  const { error: logError } = await supabase.from("strategist_call_log").insert({
    user_id: input.userId,
    cache_key: input.cacheKey,
    created_at: new Date(input.nowMs).toISOString(),
  });
  if (logError) {
    console.warn("[strategist] call log insert failed:", logError.message);
  }
  await writeAdviceCache(supabase, input.cacheKey, input.response);
  const remainingBudget = await remainingUncachedBudgetDb(
    supabase,
    input.userId,
    input.nowMs,
  );
  return { remainingBudget };
}
