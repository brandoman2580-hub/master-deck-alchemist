import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  GroqRateLimitError,
  parseGroqRateLimitHeaders,
} from "../../_shared/groq-client.ts";

Deno.test("parseGroqRateLimitHeaders parses Retry-After as short cooldown", () => {
  const headers = new Headers({
    "retry-after": "37",
    "x-ratelimit-remaining-requests": "950",
  });
  const nowMs = Date.parse("2026-12-02T20:00:00.000Z");
  const info = parseGroqRateLimitHeaders(
    headers,
    "Rate limit reached for TPM",
    nowMs,
  );

  assertEquals(info.lockScope, "cooldown");
  assertEquals(info.retryAfterSeconds, 37);
  assertEquals(info.remainingRequests, 950);
  assertEquals(info.availableAtIso, "2026-12-02T20:00:37.000Z");
});

Deno.test("parseGroqRateLimitHeaders classifies 0 remaining requests as daily_cap", () => {
  const headers = new Headers({
    "x-ratelimit-remaining-requests": "0",
    "x-ratelimit-reset-requests": "1h30m",
  });
  const nowMs = Date.parse("2026-12-02T20:00:00.000Z");
  const info = parseGroqRateLimitHeaders(
    headers,
    "Rate limit reached for RPD",
    nowMs,
  );

  assertEquals(info.lockScope, "daily_cap");
  assertEquals(info.retryAfterSeconds, 5400);
  assertEquals(info.remainingRequests, 0);
  assertEquals(info.availableAtIso, "2026-12-02T21:30:00.000Z");
});

Deno.test("GroqRateLimitError carries structured cooldown fields", () => {
  const nowMs = Date.parse("2026-12-02T20:00:00.000Z");
  const err = new GroqRateLimitError({
    retryAfterSeconds: 45,
    remainingRequests: 10,
    nowMs,
  });

  assertEquals(err.name, "GroqRateLimitError");
  assertEquals(err.status, 429);
  assertEquals(err.lockScope, "cooldown");
  assertEquals(err.retryAfterSeconds, 45);
  assertEquals(err.availableAtIso, "2026-12-02T20:00:45.000Z");
  assertEquals(err.remainingRequests, 10);
});
