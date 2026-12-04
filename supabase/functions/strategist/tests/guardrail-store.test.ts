import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  commitUncachedEdgeCall,
  evaluateEdgeStrategistCall,
  getEdgeBudgetStatus,
  isUnlimitedUser,
  parseUnlimitedUserIds,
  readAdviceCache,
  resetAdviceCacheShapeForTests,
  writeAdviceCache,
} from "../guardrail-store.ts";

type Row = Record<string, unknown>;

/**
 * Minimal PostgREST stand-in for deck_assistant_cache with a configurable
 * column set, so both historical migration shapes can be exercised.
 */
function fakeCacheClient(columns: string[], notNull: string[]) {
  const rows: Row[] = [];
  const upsertAttempts: string[][] = [];
  const client = {
    from(_table: string) {
      return {
        upsert(row: Row, _opts: unknown) {
          upsertAttempts.push(Object.keys(row).sort());
          const unknown = Object.keys(row).find((k) => !columns.includes(k));
          if (unknown) {
            return Promise.resolve({
              error: {
                code: "PGRST204",
                message:
                  `Could not find the '${unknown}' column of 'deck_assistant_cache' in the schema cache`,
              },
            });
          }
          const missing = notNull.find((k) => row[k] == null);
          if (missing) {
            return Promise.resolve({
              error: {
                code: "23502",
                message: `null value in column "${missing}" violates not-null constraint`,
              },
            });
          }
          const idx = rows.findIndex(
            (r) => r.deck_hash === row.deck_hash && r.query_hash === row.query_hash,
          );
          if (idx >= 0) rows[idx] = row;
          else rows.push(row);
          return Promise.resolve({ error: null });
        },
        select(_cols: string) {
          const filters: Row = {};
          const builder = {
            eq(col: string, val: unknown) {
              filters[col] = val;
              return builder;
            },
            maybeSingle() {
              const hit = rows.find((r) =>
                Object.entries(filters).every(([k, v]) => r[k] === v)
              );
              return Promise.resolve({ data: hit ?? null, error: null });
            },
          };
          return builder;
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, rows, upsertAttempts };
}

const KEY = "deckhash123|queryhash456";
const PAYLOAD = { answer: "Run 3 Ash Blossom.", type: "coach" };

Deno.test("writeAdviceCache stores rows when the live table uses `suggestions`", async () => {
  resetAdviceCacheShapeForTests();
  const fake = fakeCacheClient(
    ["deck_hash", "query_hash", "suggestions", "created_at"],
    ["deck_hash", "query_hash", "suggestions"],
  );
  assertEquals(await writeAdviceCache(fake.client, KEY, PAYLOAD), true);
  assertEquals(fake.rows.length, 1);
  assertEquals(fake.rows[0].suggestions, PAYLOAD);
  assertEquals(fake.rows[0].deck_hash, "deckhash123");
  assertEquals(fake.rows[0].query_hash, "queryhash456");
  assertEquals(await readAdviceCache(fake.client, KEY, Date.now()), PAYLOAD);
});

Deno.test("writeAdviceCache writes `result` first for the live schema and reuses it", async () => {
  resetAdviceCacheShapeForTests();
  const fake = fakeCacheClient(
    ["id", "deck_hash", "query_hash", "result", "created_at"],
    ["deck_hash", "query_hash", "result"],
  );
  assertEquals(await writeAdviceCache(fake.client, KEY, PAYLOAD), true);
  assertEquals(fake.upsertAttempts.length, 1);
  assertEquals(fake.rows.length, 1);
  assertEquals(fake.rows[0].result, PAYLOAD);
  assertEquals(await readAdviceCache(fake.client, KEY, Date.now()), PAYLOAD);

  const before = fake.upsertAttempts.length;
  await writeAdviceCache(fake.client, KEY, { ...PAYLOAD, answer: "v2" });
  assertEquals(fake.upsertAttempts.length - before, 1);
  assertEquals(fake.rows.length, 1);
});

Deno.test("writeAdviceCache falls back to `suggestions` on a legacy table without `result`", async () => {
  resetAdviceCacheShapeForTests();
  const fake = fakeCacheClient(
    ["deck_hash", "query_hash", "suggestions", "created_at"],
    ["deck_hash", "query_hash", "suggestions"],
  );
  assertEquals(await writeAdviceCache(fake.client, KEY, PAYLOAD), true);
  assertEquals(fake.rows[0].suggestions, PAYLOAD);
  assertEquals(await readAdviceCache(fake.client, KEY, Date.now()), PAYLOAD);
});

Deno.test("writeAdviceCache fills both payload columns when both are NOT NULL", async () => {
  resetAdviceCacheShapeForTests();
  const fake = fakeCacheClient(
    ["deck_hash", "query_hash", "suggestions", "result", "created_at"],
    ["deck_hash", "query_hash", "suggestions", "result"],
  );
  assertEquals(await writeAdviceCache(fake.client, KEY, PAYLOAD), true);
  assertEquals(fake.rows[0].suggestions, PAYLOAD);
  assertEquals(fake.rows[0].result, PAYLOAD);
});

Deno.test("writeAdviceCache reports failure on non-schema errors without retrying", async () => {
  resetAdviceCacheShapeForTests();
  let calls = 0;
  const client = {
    from() {
      return {
        upsert() {
          calls++;
          return Promise.resolve({
            error: { code: "42501", message: "permission denied for table deck_assistant_cache" },
          });
        },
      };
    },
  } as unknown as SupabaseClient;
  assertEquals(await writeAdviceCache(client, KEY, PAYLOAD), false);
  assertEquals(calls, 1);
});

Deno.test("readAdviceCache ignores rows older than the 24h TTL", async () => {
  resetAdviceCacheShapeForTests();
  const fake = fakeCacheClient(
    ["deck_hash", "query_hash", "suggestions", "created_at"],
    ["deck_hash", "query_hash", "suggestions"],
  );
  await writeAdviceCache(fake.client, KEY, PAYLOAD);
  const later = Date.now() + 24 * 60 * 60 * 1000 + 60_000;
  assertEquals(await readAdviceCache(fake.client, KEY, later), null);
});

function fakeCallLogClient(createdAt: string[]) {
  return {
    from() {
      const filters: { gte?: string } = {};
      const builder = {
        select() {
          return builder;
        },
        eq() {
          return builder;
        },
        gte(_col: string, val: string) {
          filters.gte = val;
          return builder;
        },
        order() {
          const data = createdAt
            .filter((t) => !filters.gte || t >= filters.gte)
            .sort()
            .map((t) => ({ created_at: t }));
          return Promise.resolve({ data, error: null });
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;
}

Deno.test("getEdgeBudgetStatus counts only calls inside the rolling 24h window", async () => {
  const now = Date.parse("2026-12-03T18:00:00.000Z");
  const status = await getEdgeBudgetStatus(
    fakeCallLogClient([
      "2026-12-02T17:00:00.000Z", // 25h ago, outside window
      "2026-12-02T19:00:00.000Z",
      "2026-12-03T10:00:00.000Z",
    ]),
    "user-1",
    now,
  );
  assertEquals(status.remainingBudget, 3);
  assertEquals(status.resetAtIso, null);
});

Deno.test("getEdgeBudgetStatus unlocks 24h after the oldest call in the window", async () => {
  const now = Date.parse("2026-12-03T18:00:00.000Z");
  const status = await getEdgeBudgetStatus(
    fakeCallLogClient([
      "2026-12-02T19:00:00.000Z",
      "2026-12-03T09:00:00.000Z",
      "2026-12-03T10:00:00.000Z",
      "2026-12-03T11:00:00.000Z",
      "2026-12-03T12:00:00.000Z",
    ]),
    "user-1",
    now,
  );
  assertEquals(status.remainingBudget, 0);
  assertEquals(status.resetAtIso, "2026-12-03T19:00:00.000Z");
});

Deno.test("getEdgeBudgetStatus waits for enough rows to age out when over the limit", async () => {
  const now = Date.parse("2026-12-03T18:00:00.000Z");
  const status = await getEdgeBudgetStatus(
    fakeCallLogClient([
      "2026-12-02T19:00:00.000Z",
      "2026-12-02T20:00:00.000Z",
      "2026-12-03T09:00:00.000Z",
      "2026-12-03T10:00:00.000Z",
      "2026-12-03T11:00:00.000Z",
      "2026-12-03T12:00:00.000Z",
    ]),
    "user-1",
    now,
  );
  assertEquals(status.remainingBudget, 0);
  // Six calls: the first two must expire before a slot opens.
  assertEquals(status.resetAtIso, "2026-12-03T20:00:00.000Z");
  assertEquals(status.unlimited, false);
});

function fakeGuardrailClient(opts: {
  callLogByUser: Record<string, string[]>;
  cacheRows?: Row[];
}) {
  const cacheRows = opts.cacheRows ?? [];
  const insertedCalls: Row[] = [];
  const client = {
    from(table: string) {
      if (table === "strategist_call_log") {
        const filters: { user_id?: string; gte?: string } = {};
        let headCount = false;
        const builder = {
          select(_cols?: string, selOpts?: { count?: string; head?: boolean }) {
            headCount = Boolean(selOpts?.head);
            return builder;
          },
          eq(col: string, val: string) {
            if (col === "user_id") filters.user_id = val;
            return builder;
          },
          gte(_col: string, val: string) {
            filters.gte = val;
            const list = (opts.callLogByUser[filters.user_id ?? ""] ?? [])
              .filter((t) => t >= val)
              .sort();
            if (headCount) {
              return Promise.resolve({ count: list.length, error: null });
            }
            return {
              order() {
                return Promise.resolve({
                  data: list.map((t) => ({ created_at: t })),
                  error: null,
                });
              },
            };
          },
          insert(row: Row) {
            insertedCalls.push(row);
            const uid = String(row.user_id ?? "");
            opts.callLogByUser[uid] ??= [];
            opts.callLogByUser[uid].push(String(row.created_at));
            return Promise.resolve({ error: null });
          },
        };
        return builder;
      }
      if (table === "deck_assistant_cache") {
        return {
          select() {
            const filters: Row = {};
            const builder = {
              eq(col: string, val: unknown) {
                filters[col] = val;
                return builder;
              },
              maybeSingle() {
                const hit = cacheRows.find((r) =>
                  Object.entries(filters).every(([k, v]) => r[k] === v)
                );
                return Promise.resolve({ data: hit ?? null, error: null });
              },
            };
            return builder;
          },
          upsert(row: Row) {
            cacheRows.push(row);
            return Promise.resolve({ error: null });
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };
  return {
    client: client as unknown as SupabaseClient,
    insertedCalls,
    cacheRows,
  };
}

Deno.test("parseUnlimitedUserIds defaults to empty and parses trimmed case-insensitive CSV", () => {
  assertEquals(parseUnlimitedUserIds(undefined).size, 0);
  assertEquals(parseUnlimitedUserIds("").size, 0);
  const parsed = parseUnlimitedUserIds(
    " 9013103E-4C5E-4467-B9BB-D11A38713CF4 , , second-id ",
  );
  assertEquals(parsed.has("9013103e-4c5e-4467-b9bb-d11a38713cf4"), true);
  assertEquals(parsed.has("second-id"), true);
  assertEquals(parsed.size, 2);
  assertEquals(
    isUnlimitedUser("9013103e-4c5e-4467-b9bb-d11a38713cf4", ""),
    false,
  );
  assertEquals(
    isUnlimitedUser(
      "9013103e-4c5e-4467-b9bb-d11a38713cf4",
      "9013103E-4C5E-4467-B9BB-D11A38713CF4",
    ),
    true,
  );
});

Deno.test("STRATEGIST_UNLIMITED_USER_IDS exempts allowlisted user while normal users stay locked at 0/5", async () => {
  resetAdviceCacheShapeForTests();
  const now = Date.parse("2026-12-04T18:00:00.000Z");
  const exemptUser = "9013103e-4c5e-4467-b9bb-d11a38713cf4";
  const normalUser = "11111111-2222-3333-4444-555555555555";
  const fiveCalls = [
    "2026-12-04T10:00:00.000Z",
    "2026-12-04T11:00:00.000Z",
    "2026-12-04T12:00:00.000Z",
    "2026-12-04T13:00:00.000Z",
    "2026-12-04T14:00:00.000Z",
  ];
  const fake = fakeGuardrailClient({
    callLogByUser: {
      [exemptUser]: [...fiveCalls, "2026-12-04T15:00:00.000Z"],
      [normalUser]: [...fiveCalls],
    },
  });

  // Exempt user: budget status is unlimited and uncached call is allowed
  const exemptStatus = await getEdgeBudgetStatus(
    fake.client,
    exemptUser,
    now,
    exemptUser,
  );
  assertEquals(exemptStatus.unlimited, true);
  assertEquals(exemptStatus.remainingBudget, 5);
  assertEquals(exemptStatus.resetAtIso, null);

  const exemptEval = await evaluateEdgeStrategistCall(fake.client, {
    userId: exemptUser,
    cacheKey: "deckA|queryNew",
    nowMs: now,
    unlimitedUserIds: exemptUser,
  });
  assertEquals(exemptEval.allowed, true);
  if (exemptEval.allowed) {
    assertEquals(exemptEval.cacheHit, false);
    assertEquals(exemptEval.unlimited, true);
    assertEquals(exemptEval.remainingBudget, 5);
  }

  const committed = await commitUncachedEdgeCall(fake.client, {
    userId: exemptUser,
    cacheKey: "deckA|queryNew",
    response: PAYLOAD,
    nowMs: now,
    unlimited: true,
  });
  assertEquals(committed.unlimited, true);
  assertEquals(committed.remainingBudget, 5);

  // Normal user: still exhausted and refused at 0/5 even when allowlist is set
  const normalStatus = await getEdgeBudgetStatus(
    fake.client,
    normalUser,
    now,
    exemptUser,
  );
  assertEquals(normalStatus.unlimited, false);
  assertEquals(normalStatus.remainingBudget, 0);
  assertEquals(normalStatus.resetAtIso, "2026-12-05T10:00:00.000Z");

  const normalEval = await evaluateEdgeStrategistCall(fake.client, {
    userId: normalUser,
    cacheKey: "deckB|queryUncached",
    nowMs: now,
    unlimitedUserIds: exemptUser,
  });
  assertEquals(normalEval.allowed, false);
  if (!normalEval.allowed) {
    assertEquals(normalEval.reason, "budget_exhausted");
    assertEquals(normalEval.remainingBudget, 0);
  }
});
