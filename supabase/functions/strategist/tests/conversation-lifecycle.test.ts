import {
  assertEquals,
  assertRejects,
  assertStringIncludes,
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
  insertError?: string | null;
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
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "create_strategist_conversation") {
        createCalls += 1;
        if (opts.createRpcError) {
          return { data: null, error: { message: opts.createRpcError } };
        }
        const id =
          (typeof args.p_conversation_id === "string"
            ? args.p_conversation_id
            : null) ??
          opts.createRpcId ??
          null;
        if (id) existing.add(id);
        return { data: id, error: null };
      }
      if (fn === "get_or_create_conversation") {
        legacyCalls += 1;
        return { data: opts.legacyId ?? null, error: null };
      }
      if (fn === "generate_deck_fingerprint") {
        return { data: "fp-test", error: null };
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
            if (opts.insertError) {
              return { data: null, error: { message: opts.insertError } };
            }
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

Deno.test("resolveStrategistConversation never calls get_or_create for brand-new threads", async () => {
  const client = makeClient({
    createRpcError: "function not found",
    insertError: "insert failed",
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
  const client = makeClient({ createRpcId: minted });
  const result = await resolveStrategistConversation(client, {
    conversationId: minted,
    deckId: "550e8400-e29b-41d4-a716-446655440000",
    userId: "770e8400-e29b-41d4-a716-446655440222",
    deckSnapshot: { main: [], extra: [], side: [] },
  });
  assertEquals(result.conversationId, minted);
  assertEquals(result.isNew, true);
  assertEquals(client.stats().createCalls, 1);
  assertEquals(client.stats().legacyCalls, 0);
});

Deno.test("resolveStrategistConversation can create a second thread for the same deck+user", async () => {
  const first = "bb0e8400-e29b-41d4-a716-446655440666";
  const second = "cc0e8400-e29b-41d4-a716-446655440777";
  const client = makeClient({
    existingIds: new Set([first]),
    createRpcId: second,
  });
  const result = await resolveStrategistConversation(client, {
    conversationId: second,
    deckId: "550e8400-e29b-41d4-a716-446655440000",
    userId: "770e8400-e29b-41d4-a716-446655440222",
    deckSnapshot: { main: [], extra: [], side: [] },
  });
  assertEquals(result.conversationId, second);
  assertEquals(result.isNew, true);
  assertEquals(result.conversationId === first, false);
  assertEquals(client.stats().legacyCalls, 0);
});

Deno.test("resolveStrategistConversation surfaces unique_deck_conversation failures", async () => {
  const minted = "dd0e8400-e29b-41d4-a716-446655440888";
  const client = makeClient({
    createRpcError:
      'duplicate key value violates unique constraint "unique_deck_conversation"',
    insertError:
      'duplicate key value violates unique constraint "unique_deck_conversation"',
    legacyId: "ee0e8400-e29b-41d4-a716-446655440999",
  });
  const err = await assertRejects(
    () =>
      resolveStrategistConversation(client, {
        conversationId: minted,
        deckId: "550e8400-e29b-41d4-a716-446655440000",
        userId: "770e8400-e29b-41d4-a716-446655440222",
        deckSnapshot: { main: [], extra: [], side: [] },
      }),
    Error,
  );
  assertStringIncludes(String(err), "unique_deck_conversation");
  assertEquals(client.stats().legacyCalls, 0);
});
