/**
 * Shared Groq chat.completions caller with org/project permission fallbacks.
 */

import {
  groqReasoningEffortForModel,
  isGroqModelPermissionError,
  resolveGroqModelCandidates,
} from "./groq-model.ts";

export interface GroqChatJsonArgs {
  apiKey: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  /** Prefer this model first; otherwise use resolveGroqModelCandidates(). */
  modelName?: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface GroqChatJsonResult {
  content: string;
  modelUsed: string;
}

export type GroqRateLimitScope = "cooldown" | "daily_cap";

/**
 * Structured error thrown when Groq returns HTTP 429.
 * Captures `retry-after` and `x-ratelimit-remaining-requests` so Strategist
 * can return a non-retried cooldown / daily_cap payload without burning budget.
 */
export class GroqRateLimitError extends Error {
  readonly status = 429;
  readonly retryAfterSeconds: number;
  readonly lockScope: GroqRateLimitScope;
  readonly availableAtIso: string;
  readonly remainingRequests: number | null;

  constructor(opts: {
    retryAfterSeconds: number;
    remainingRequests: number | null;
    rawBody?: string;
    nowMs?: number;
  }) {
    const safeSeconds = Math.max(
      1,
      Math.ceil(Number.isFinite(opts.retryAfterSeconds) ? opts.retryAfterSeconds : 60),
    );
    const lockScope: GroqRateLimitScope =
      safeSeconds <= 60 ? "cooldown" : "daily_cap";
    const now = opts.nowMs ?? Date.now();
    const availableAtIso = new Date(now + safeSeconds * 1000).toISOString();
    const message =
      lockScope === "cooldown"
        ? `Strategist is cooling down for ${safeSeconds}s due to model rate limits. Try again shortly.`
        : "Strategist hit the model daily rate limit. Come back later — cached advice for the same deck still works.";
    super(message);
    this.name = "GroqRateLimitError";
    this.retryAfterSeconds = safeSeconds;
    this.lockScope = lockScope;
    this.availableAtIso = availableAtIso;
    this.remainingRequests = opts.remainingRequests;
  }
}

export function parseGroqDurationSeconds(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let total = 0;
  let matched = false;
  const regex = /([0-9]+(?:\.[0-9]+)?)\s*(h|m|ms|s)/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(trimmed)) !== null) {
    matched = true;
    const val = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === "h") total += val * 3600;
    else if (unit === "m") total += val * 60;
    else if (unit === "ms") total += val / 1000;
    else total += val;
  }
  return matched && total > 0 ? Math.ceil(total) : null;
}

export function parseGroqRateLimitHeaders(
  headers: Headers,
  rawBody = "",
  nowMs = Date.now(),
): GroqRateLimitError {
  const retryHeader = headers.get("retry-after")?.trim() ?? "";
  let retrySeconds = Number(retryHeader);
  if (!Number.isFinite(retrySeconds) || retrySeconds <= 0) {
    const retryDateMs = Date.parse(retryHeader);
    if (Number.isFinite(retryDateMs) && retryDateMs > nowMs) {
      retrySeconds = Math.ceil((retryDateMs - nowMs) / 1000);
    } else {
      const resetDuration =
        parseGroqDurationSeconds(headers.get("x-ratelimit-reset-requests")) ??
        parseGroqDurationSeconds(headers.get("x-ratelimit-reset-tokens"));
      if (resetDuration && resetDuration > 0) {
        retrySeconds = resetDuration;
      } else {
        const bodyMatch = rawBody.match(
          /try again in\s+([0-9]+(?:\.[0-9]+)?)\s*(ms|s|m|h)?/i,
        );
        if (bodyMatch) {
          const val = Number(bodyMatch[1]);
          const unit = (bodyMatch[2] || "s").toLowerCase();
          retrySeconds =
            unit === "ms"
              ? Math.ceil(val / 1000)
              : unit === "m"
              ? Math.ceil(val * 60)
              : unit === "h"
              ? Math.ceil(val * 3600)
              : Math.ceil(val);
        } else {
          retrySeconds = 60;
        }
      }
    }
  }
  const remHeader = headers.get("x-ratelimit-remaining-requests")?.trim();
  const remNum = remHeader != null && remHeader !== "" ? Number(remHeader) : NaN;
  const remainingRequests = Number.isFinite(remNum) ? remNum : null;
  if (
    remainingRequests === 0 &&
    retrySeconds <= 60 &&
    /per day|tpd|rpd/i.test(rawBody)
  ) {
    retrySeconds = 3600;
  }
  return new GroqRateLimitError({
    retryAfterSeconds: retrySeconds,
    remainingRequests,
    rawBody,
    nowMs,
  });
}

/**
 * Call Groq JSON chat; on model_permission 403, try the next candidate.
 */
export async function callGroqChatJson(
  args: GroqChatJsonArgs,
): Promise<GroqChatJsonResult> {
  const {
    apiKey,
    messages,
    temperature = 0.4,
    topP = 0.9,
    maxTokens = 2200,
    signal,
  } = args;

  const candidates = args.modelName?.trim()
    ? [
      args.modelName.trim(),
      ...resolveGroqModelCandidates().filter((m) => m !== args.modelName?.trim()),
    ]
    : resolveGroqModelCandidates();

  let lastError = "No Groq model candidates available";

  for (const model of candidates) {
    const body: Record<string, unknown> = {
      model,
      messages,
      temperature,
      top_p: topP,
      max_tokens: maxTokens,
      response_format: { type: "json_object" },
    };
    const effort = groqReasoningEffortForModel(model);
    if (effort) body.reasoning_effort = effort;

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        signal,
        body: JSON.stringify(body),
      },
    );

    if (response.ok) {
      const result = await response.json();
      const content = result.choices?.[0]?.message?.content || "{}";
      if (model !== candidates[0]) {
        console.warn(
          `Groq preferred model unavailable; using fallback model=${model}`,
        );
      }
      return { content, modelUsed: model };
    }

    const errorText = await response.text();
    lastError = `Groq API error: ${response.status} - ${errorText}`;

    if (response.status === 429) {
      throw parseGroqRateLimitHeaders(response.headers, errorText);
    }

    if (isGroqModelPermissionError(response.status, errorText)) {
      console.warn(
        `Groq model blocked (${model}); trying next candidate. body=${errorText.slice(0, 300)}`,
      );
      continue;
    }

    throw new Error(lastError);
  }

  throw new Error(lastError);
}
