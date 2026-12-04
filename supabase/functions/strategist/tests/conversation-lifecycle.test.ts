import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.208.0/assert/mod.ts";
import {
  resolveStrategistConversation,
  shouldCreateNewConversation,
} from "../conversation-lifecycle.ts";

Deno.test("shouldCreateNewConversation is true when id is missing", () => {
  assertEquals(shouldCreateNewConversation(undefined), true);
  assertEquals(shouldCreateNewConversation(null), true);
  assertEquals(shouldCreateNewConversation("not-a-uuid"), true);
});

Deno.test("shouldCreateNewConversation is false for a valid UUID", () => {
  assertEquals(
    shouldCreateNewConversation("550e8400-e29b-41d4-a716-446655440000"),
    false,
  );
});

function makeClient(opts: {
  existingIds?: Set<string>;
  insertIds?: string[];
  createRpcId?: string | null;
  createRpcError?: string | null;
  legacyId?: string | null;
}) {
  const existing = opts.existingIds ?? new Set<string>();
  const insertQueue = [...(opts.insertIds ?? [])];
  let createCalls = 0;
  let legacyCalls = 0;
  let insertAttempts = 0;

  return {
    stats: () => ({ createCalls, legacyCalls, insertAttempts }),
    rpc: async (fn: string, _args: Record<string, unknown>) => {
      if (fn === "create_strategist_conversation") {
        createCalls += 1;
        if (opts.createRpcError) {
          return { data: null, error: { message: opts.createRpcError } };
        }
        return { data: opts.createRpcId ?? null, error: null };
      }
      if (fn === "get_or_create_conversation") {
        legacyCalls += 1;
        return { data: opts.legacyId ?? null, error: null };
      }
      return { data: null, error: { message: `unknown rpc ${fn}` } };
    },
    from: (_table: string) => ({
      select: (_cols: string) => ({
        eq: (_col: string, val: string) => ({
          maybeSingle: async () => ({
            data: existing.has(val) ? { id: val } : null,
            error: null,
          }),
        }),
      }),
      insert: (_row: Record<string, unknown>) => ({
        select: (_cols: string) => ({
          single: async () => {
            insertAttempts += 1;
            const next = insertQueue.shift();
            if (!next) {
              return { data: null, error: { message: "insert failed" } };
            }
            existing.add(next);
            return { data: { id: next }, error: null };
          },
        }),
      }),
    }),
  };
}

Deno.test("resolveStrategistConversation reuses an existing client conversation id", async () => {
  const id = "660e8400-e29b-41d4-a716-446655440111";
  const client = makeClient({ existingIds: new Set([id]) });
  const result = await resolveStrategistConversation(client, {
    conversationId: id,
    deckId: "550e8400-e29b-41d4-a716-446655440000",
    userId: "770e8400-e29b-41d4-a716-446655440222",
    deckSnapshot: { main: [], extra: [], side: [] },
  });
  assertEquals(result.conversationId, id);
  assertEquals(result.isNew, false);
  assertEquals(client.stats().createCalls, 0);
  assertEquals(client.stats().legacyCalls, 0);
});

Deno.test("resolveStrategistConversation creates a new conversation when id is omitted", async () => {
  const newId = "880e8400-e29b-41d4-a716-446655440333";
  const client = makeClient({ createRpcId: newId });
  const result = await resolveStrategistConversation(client, {
    conversationId: undefined,
    deckId: "550e8400-e29b-41d4-a716-446655440000",
    userId: "770e8400-e29b-41d4-a716-446655440222",
    deckSnapshot: { main: [], extra: [], side: [] },
  });
  assertEquals(result.conversationId, newId);
  assertEquals(result.isNew, true);
  assertEquals(client.stats().createCalls, 1);
  assertEquals(client.stats().legacyCalls, 0);
});

Deno.test("resolveStrategistConversation refuses legacy get_or_create for brand-new threads", async () => {
  const client = makeClient({
    createRpcError: "function not found",
    legacyId: "990e8400-e29b-41d4-a716-446655440444",
  });
  await assertRejects(
    () =>
      resolveStrategistConversation(client, {
        conversationId: undefined,
        deckId: "550e8400-e29b-41d4-a716-446655440000",
        userId: "770e8400-e29b-41d4-a716-446655440222",
        deckSnapshot: { main: [], extra: [], side: [] },
      }),
    Error,
    "Could not open a new Strategist conversation",
  );
  assertEquals(client.stats().legacyCalls, 0);
});

Deno.test("resolveStrategistConversation inserts client-minted ids that do not exist yet", async () => {
  const minted = "aa0e8400-e29b-41d4-a716-446655440555";
  const client = makeClient({ insertIds: [minted] });
  const result = await resolveStrategistConversation(client, {
    conversationId: minted,
    deckId: "550e8400-e29b-41d4-a716-446655440000",
    userId: "770e8400-e29b-41d4-a716-446655440222",
    deckSnapshot: { main: [], extra: [], side: [] },
  });
  assertEquals(result.conversationId, minted);
  assertEquals(result.isNew, true);
  assertEquals(client.stats().insertAttempts > 0, true);
});
