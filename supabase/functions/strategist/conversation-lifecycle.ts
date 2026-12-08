/**
 * Conversation lifecycle helpers for Strategist chat.
 *
 * T-19: "New Conversation" must insert a fresh chatbot_conversations row.
 * Never call get_or_create_conversation for a brand-new thread — that RPC
 * reuses the latest deck+user row (ORDER BY updated_at DESC LIMIT 1).
 *
 * Also requires the unique_deck_conversation (deck_id, user_id) index to be
 * dropped; otherwise every second-thread insert fails with a unique violation.
 */

// deno-lint-ignore no-explicit-any
export type ConversationClient = any;

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

/** Pure helper: missing/invalid client id must force a brand-new thread. */
export function shouldCreateNewConversation(
  conversationId: string | undefined | null,
): boolean {
  return !isUuid(conversationId);
}

async function fingerprintSnapshot(
  supabase: ConversationClient,
  deckSnapshot: Record<string, unknown>,
): Promise<string> {
  try {
    const { data, error } = await supabase.rpc("generate_deck_fingerprint", {
      main_deck: deckSnapshot.main ?? [],
      extra_deck: deckSnapshot.extra ?? [],
      side_deck: deckSnapshot.side ?? [],
    });
    if (!error && typeof data === "string" && data.length > 0) {
      return data;
    }
  } catch {
    // fall through
  }
  return `snap:${JSON.stringify(deckSnapshot).length}`;
}

async function insertConversation(
  supabase: ConversationClient,
  args: {
    id?: string;
    deckId: string;
    userId: string;
    deckSnapshot: Record<string, unknown>;
  },
): Promise<{ id: string | null; errorMessage?: string }> {
  const fingerprint = await fingerprintSnapshot(supabase, args.deckSnapshot);
  const row: Record<string, unknown> = {
    deck_id: args.deckId,
    user_id: args.userId,
    deck_snapshot: args.deckSnapshot,
    deck_fingerprint: fingerprint,
  };
  if (args.id) row.id = args.id;

  const { data, error } = await supabase
    .from("chatbot_conversations")
    .insert(row)
    .select("id")
    .single();
  if (!error && data?.id && isUuid(data.id)) {
    return { id: data.id };
  }
  return {
    id: null,
    errorMessage: error?.message ? String(error.message) : undefined,
  };
}

async function createViaRpc(
  supabase: ConversationClient,
  args: {
    id?: string;
    deckId: string;
    userId: string;
    deckSnapshot: Record<string, unknown>;
  },
): Promise<{ id: string | null; errorMessage?: string }> {
  const payload: Record<string, unknown> = {
    p_deck_id: args.deckId,
    p_user_id: args.userId,
    p_deck_snapshot: args.deckSnapshot,
  };
  if (args.id) {
    payload.p_conversation_id = args.id;
  }

  const { data, error } = await supabase.rpc(
    "create_strategist_conversation",
    payload,
  );
  if (!error && isUuid(data)) {
    return { id: data };
  }

  // Older 3-arg overload (no p_conversation_id) — still creates a fresh row.
  if (args.id && error) {
    const retry = await supabase.rpc("create_strategist_conversation", {
      p_deck_id: args.deckId,
      p_user_id: args.userId,
      p_deck_snapshot: args.deckSnapshot,
    });
    if (!retry.error && isUuid(retry.data)) {
      return { id: retry.data };
    }
    return {
      id: null,
      errorMessage: retry.error?.message
        ? String(retry.error.message)
        : error?.message
          ? String(error.message)
          : undefined,
    };
  }

  return {
    id: null,
    errorMessage: error?.message ? String(error.message) : undefined,
  };
}

function isUniqueViolation(message: string | undefined): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes("unique_deck_conversation") ||
    lower.includes("duplicate key") ||
    lower.includes("unique constraint")
  );
}

/**
 * Resolve the conversation id for this chat turn.
 * - Valid client conversation_id that already exists → reuse
 * - Valid client conversation_id that does not exist → create with that id
 * - Missing conversation_id → ALWAYS create a new conversation (never reuse latest)
 */
export async function resolveStrategistConversation(
  supabase: ConversationClient,
  args: {
    conversationId: string | undefined;
    deckId: string;
    userId: string;
    deckSnapshot: Record<string, unknown>;
  },
): Promise<{ conversationId: string; isNew: boolean }> {
  const requested = isUuid(args.conversationId) ? args.conversationId : undefined;

  if (requested) {
    const { data: existing } = await supabase
      .from("chatbot_conversations")
      .select("id")
      .eq("id", requested)
      .maybeSingle();

    if (existing?.id && isUuid(existing.id)) {
      return { conversationId: existing.id, isNew: false };
    }
  }

  const createdRpc = await createViaRpc(supabase, {
    id: requested,
    deckId: args.deckId,
    userId: args.userId,
    deckSnapshot: args.deckSnapshot,
  });
  if (createdRpc.id) {
    return { conversationId: createdRpc.id, isNew: true };
  }

  const inserted = await insertConversation(supabase, {
    id: requested,
    deckId: args.deckId,
    userId: args.userId,
    deckSnapshot: args.deckSnapshot,
  });
  if (inserted.id) {
    return { conversationId: inserted.id, isNew: true };
  }

  const detail = createdRpc.errorMessage || inserted.errorMessage || "";
  const uniqueHint = isUniqueViolation(detail)
    ? " Database still has unique_deck_conversation on (deck_id, user_id) — apply migration 20261204230000_drop_unique_deck_conversation."
    : "";

  throw new Error(
    "Could not open a new Strategist conversation. Apply create_strategist_conversation + drop unique_deck_conversation migrations, or allow inserts on chatbot_conversations." +
      (detail ? ` (${detail})` : "") +
      uniqueHint,
  );
}
