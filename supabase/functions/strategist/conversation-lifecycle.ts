/**
 * Conversation lifecycle helpers for Strategist chat.
 *
 * Bug fixed (T-19): calling get_or_create_conversation when the client starts a
 * "New Conversation" (no conversation_id) reused the deck's latest thread and
 * appended new turns into it. New threads must always insert a fresh row.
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

async function insertConversation(
  supabase: ConversationClient,
  args: {
    id?: string;
    deckId: string;
    userId: string;
    deckSnapshot: Record<string, unknown>;
  },
): Promise<string | null> {
  const base: Record<string, unknown> = {
    deck_id: args.deckId,
    user_id: args.userId,
    deck_snapshot: args.deckSnapshot,
  };
  if (args.id) base.id = args.id;

  const shapes: Record<string, unknown>[] = [
    base,
    {
      deck_id: args.deckId,
      user_id: args.userId,
      ...(args.id ? { id: args.id } : {}),
    },
    {
      deck_id: args.deckId,
      deck_snapshot: args.deckSnapshot,
      ...(args.id ? { id: args.id } : {}),
    },
    { deck_id: args.deckId, ...(args.id ? { id: args.id } : {}) },
  ];

  for (const row of shapes) {
    const { data, error } = await supabase
      .from("chatbot_conversations")
      .insert(row)
      .select("id")
      .single();
    if (!error && data?.id && isUuid(data.id)) {
      return data.id;
    }
  }
  return null;
}

/**
 * Resolve the conversation id for this chat turn.
 * - Valid client conversation_id → reuse (ensure row exists for client-minted ids)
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

    const createdWithId = await insertConversation(supabase, {
      id: requested,
      deckId: args.deckId,
      userId: args.userId,
      deckSnapshot: args.deckSnapshot,
    });
    if (createdWithId) {
      return { conversationId: createdWithId, isNew: true };
    }
  }

  // Prefer dedicated always-create RPC when present (added by migration).
  const { data: createdRpc, error: createErr } = await supabase.rpc(
    "create_strategist_conversation",
    {
      p_deck_id: args.deckId,
      p_user_id: args.userId,
      p_deck_snapshot: args.deckSnapshot,
    },
  );
  if (!createErr && isUuid(createdRpc)) {
    return { conversationId: createdRpc, isNew: true };
  }

  const inserted = await insertConversation(supabase, {
    deckId: args.deckId,
    userId: args.userId,
    deckSnapshot: args.deckSnapshot,
  });
  if (inserted) {
    return { conversationId: inserted, isNew: true };
  }

  // Absolute last resort for continuing an *existing* requested id only.
  // Never call get_or_create when starting a brand-new thread — that piles history.
  if (requested) {
    const { data: legacyId, error: legacyErr } = await supabase.rpc(
      "get_or_create_conversation",
      {
        p_deck_id: args.deckId,
        p_user_id: args.userId,
        p_deck_snapshot: args.deckSnapshot,
      },
    );
    if (!legacyErr && isUuid(legacyId)) {
      return { conversationId: requested, isNew: false };
    }
  }

  throw new Error(
    "Could not open a new Strategist conversation. Apply create_strategist_conversation migration or allow inserts on chatbot_conversations." +
      (createErr?.message ? ` (${createErr.message})` : ""),
  );
}
