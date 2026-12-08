import { createClient, getAccessToken } from "@/utils/supabase/client";
import { isValidUuid } from "@/lib/utils/uuid";
import type {
  AssistantMode,
  DeckCoachResponse,
  EvidenceClaim,
  SynergyCandidate,
  TuningRecommendation,
} from "@/lib/engine/assistant-contract";
import type { DeckSnapshot } from "@/lib/engine/deck-snapshot";

export type { AssistantMode, DeckCoachResponse };

export type StrategistTrigger =
  | "tune_ratios"
  | "find_hand_traps"
  | "suggest_cuts"
  | "custom_query";

export type StrategistLockScope = "cooldown" | "daily_cap";

export class StrategistApiError extends Error {
  status: number;
  code?: string;
  remainingBudget?: number;
  lockScope?: StrategistLockScope;
  retryAfterSeconds?: number;
  availableAtIso?: string;

  constructor(
    message: string,
    opts: {
      status: number;
      code?: string;
      remainingBudget?: number;
      lockScope?: StrategistLockScope;
      retryAfterSeconds?: number;
      availableAtIso?: string;
    },
  ) {
    super(message);
    this.name = "StrategistApiError";
    this.status = opts.status;
    this.code = opts.code;
    this.remainingBudget = opts.remainingBudget;
    this.lockScope = opts.lockScope;
    this.retryAfterSeconds = opts.retryAfterSeconds;
    this.availableAtIso = opts.availableAtIso;
  }
}

export interface StrategistBudgetStatus {
  remainingBudget: number;
  limit: number;
  resetAtIso: string | null;
  unlimited?: boolean;
}

export interface DeckAssistantChatRequest {
  deckId: string;
  userQuery: string;
  conversationId?: string;
  mode?: AssistantMode;
  trigger?: StrategistTrigger;
  format?: "TCG" | "MASTER_DUEL";
  /** Live Workshop list (id + count). Preferred over DB-saved cards for coaching. */
  deckSnapshot?: DeckSnapshot;
  /** Card IDs already recommended in prior turns of this session. */
  priorRecommendedCardIds?: number[];
  /** Card IDs downvoted/rejected by the user. */
  rejectedCardIds?: number[];
}

export interface DeckAssistantRecommendation {
  cardId: number;
  cardName: string;
  reason: string;
  priority: "high" | "medium" | "low";
  canAdd: boolean;
  impactEst?: number;
  synergyScore?: number;
}

/** @deprecated Prefer coach.tuning — kept for transitional UI */
export interface RatioSuggestion {
  cardName: string;
  currentCount: number;
  suggestedCount: number;
  reason: string;
}

export interface DeckAssistantChatResponse {
  type: "coach" | "clarification" | "recommendations" | "ratio_suggestions";
  /** Primary coach answer (DeckCoachResponse.answer) */
  answer?: string;
  text?: string;
  mode?: DeckCoachResponse["mode"];
  confidence?: DeckCoachResponse["confidence"];
  limitations?: string[];
  evidence?: EvidenceClaim[];
  tuning?: DeckCoachResponse["tuning"] | null;
  synergies?: SynergyCandidate[] | null;
  coach?: DeckCoachResponse;
  recommendations?: DeckAssistantRecommendation[];
  ratioSuggestions?: RatioSuggestion[];
  conversation_id: string;
  question?: string;
  structured_query?: unknown;
  error?: string;
  remaining_budget?: number;
  unlimited?: boolean;
  cache_hit?: boolean;
}

/**
 * Map API failures to deck/card/rejection language only.
 */
function userFacingChatError(
  status: number,
  errorData: Record<string, unknown>,
  fallback: string,
): string {
  const primary =
    (typeof errorData.error === "string" && errorData.error) ||
    (typeof errorData.message === "string" && errorData.message) ||
    "";

  if (status === 401 || status === 403) {
    return "Please log in again to use Strategist.";
  }

  if (
    status === 429 ||
    errorData.code === "budget_exhausted"
  ) {
    return typeof errorData.message === "string" && errorData.message
      ? errorData.message
      : "You've used your 5 Strategist analyses for now. Come back later — cached advice for the same deck still works.";
  }

  if (
    errorData.code === "deck_required" ||
    errorData.code === "empty_candidates"
  ) {
    return primary || "Strategist needs a complete deck profile and candidate pool.";
  }

  if (
    primary &&
    !/GROQ|FactsEnvelope|Monte Carlo|stack|exception|internal|supabase|jwt|token is empty/i
      .test(primary)
  ) {
    return primary;
  }

  if (status === 400 && Array.isArray(errorData.legality_errors)) {
    return "Your current deck is not legal for coaching. Fix banlist or size issues, then ask again.";
  }

  if (status === 400 && Array.isArray(errorData.unknown_card_ids)) {
    return "Some cards in your current deck are not in the card library. Remove or replace them, then ask again.";
  }

  if (status === 404) {
    return "That deck could not be found for your account.";
  }

  return fallback;
}

/**
 * Send a chat message to Strategist (Facts Brain coach).
 */
export async function sendChatMessage(
  request: DeckAssistantChatRequest,
): Promise<DeckAssistantChatResponse> {
  const accessToken = await getAccessToken();

  if (!accessToken) {
    throw new Error("Please log in to use Strategist.");
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error(
      "Strategist is unavailable right now. Try again in a moment.",
    );
  }

  const url = `${supabaseUrl}/functions/v1/strategist`;

  const body = JSON.stringify({
    action: "chat",
    deck_id: request.deckId,
    user_query: request.userQuery,
    question: request.userQuery,
    conversation_id: request.conversationId || undefined,
    mode: request.mode ?? "auto",
    trigger: request.trigger,
    format: request.format,
    deck_snapshot: request.deckSnapshot,
    prior_recommended_card_ids: request.priorRecommendedCardIds,
    rejected_card_ids: request.rejectedCardIds,
  });

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body,
  });

  if (!response.ok) {
    let errorData: Record<string, unknown> = {};

    try {
      const errorText = await response.text();
      if (errorText) {
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = {};
        }
      }
    } catch {
      errorData = {};
    }

    const code =
      typeof errorData.code === "string" ? errorData.code : undefined;
    const remainingBudget =
      typeof errorData.remaining_budget === "number"
        ? errorData.remaining_budget
        : code === "budget_exhausted"
          ? 0
          : undefined;
    const lockScope =
      errorData.lock_scope === "cooldown" || errorData.lock_scope === "daily_cap"
        ? errorData.lock_scope
        : undefined;
    const retryAfterSeconds =
      typeof errorData.retry_after_seconds === "number"
        ? errorData.retry_after_seconds
        : undefined;
    const availableAtIso =
      typeof errorData.available_at_iso === "string"
        ? errorData.available_at_iso
        : typeof errorData.reset_at_iso === "string"
          ? errorData.reset_at_iso
          : undefined;

    throw new StrategistApiError(
      userFacingChatError(
        response.status,
        errorData,
        "Strategist could not review your deck right now. Try again.",
      ),
      {
        status: response.status,
        code,
        remainingBudget,
        lockScope,
        retryAfterSeconds,
        availableAtIso,
      },
    );
  }

  const result = (await response.json()) as DeckAssistantChatResponse;
  return result;
}

/**
 * Lightweight server-side remaining budget check (0 Groq calls).
 */
export async function getStrategistBudgetStatus(): Promise<StrategistBudgetStatus | null> {
  const accessToken = await getAccessToken();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!accessToken || !supabaseUrl) return null;

  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/strategist`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action: "budget_status" }),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      remaining_budget?: number;
      limit?: number;
      reset_at_iso?: string | null;
      unlimited?: boolean;
    };
    if (typeof data.remaining_budget !== "number") return null;
    return {
      remainingBudget: data.remaining_budget,
      limit: typeof data.limit === "number" ? data.limit : 5,
      resetAtIso:
        typeof data.reset_at_iso === "string" ? data.reset_at_iso : null,
      unlimited: Boolean(data.unlimited),
    };
  } catch {
    return null;
  }
}

/**
 * Project synergies / tuning into slideshow-friendly recommendations.
 */
export function recommendationsFromCoach(
  response: DeckAssistantChatResponse,
): DeckAssistantRecommendation[] {
  if (response.recommendations?.length) {
    return response.recommendations;
  }
  const fromSynergies = (response.synergies ?? response.coach?.synergies ?? []).map(
    (s) => ({
      cardId: Number(s.cardId) || 0,
      cardName: s.title,
      reason: s.fitSummary,
      priority: "medium" as const,
      canAdd: true,
      synergyScore: 0.7,
    }),
  );
  if (fromSynergies.length) return fromSynergies;
  return [];
}

export function tuningChipsFromCoach(
  response: DeckAssistantChatResponse,
): TuningRecommendation[] {
  return response.tuning?.recommendation ??
    response.coach?.tuning?.recommendation ??
    [];
}

export async function getConversationHistory(
  deckId: string,
  limit: number = 5,
): Promise<
  Array<{
    id: string;
    created_at: string;
    updated_at: string;
    name?: string | null;
  }>
> {
  if (!isValidUuid(deckId)) {
    return [];
  }

  const accessToken = await getAccessToken();

  if (!accessToken) {
    throw new Error(
      "Authentication required. Please log in to view conversation history.",
    );
  }

  const supabase = createClient();

  let data: Array<{
    id: string;
    created_at: string;
    updated_at: string;
    name?: string | null;
  }> | null = null;
  let error: { message: string } | null = null;

  try {
    const result = await supabase
      .from("chatbot_conversations")
      .select("id, created_at, updated_at, name")
      .eq("deck_id", deckId)
      .order("updated_at", { ascending: false })
      .limit(limit);

    data = result.data;
    error = result.error;

    if (
      error &&
      error.message.includes("column") &&
      error.message.includes("does not exist")
    ) {
      const fallbackResult = await supabase
        .from("chatbot_conversations")
        .select("id, created_at, updated_at")
        .eq("deck_id", deckId)
        .order("updated_at", { ascending: false })
        .limit(limit);

      data = fallbackResult.data;
      error = fallbackResult.error;

      if (data) {
        data = data.map((conv) => ({ ...conv, name: null }));
      }
    }
  } catch (err) {
    error = err as { message: string };
  }

  if (error) {
    throw new Error(`Failed to load conversation history: ${error.message}`);
  }

  const conversationsWithNames = await Promise.all(
    (data || []).map(async (conv) => {
      if (conv.name) {
        return conv;
      }

      try {
        const { data: messages } = await supabase
          .from("chatbot_messages")
          .select("content")
          .eq("conversation_id", conv.id)
          .eq("role", "user")
          .order("sequence_number", { ascending: true })
          .limit(1)
          .single();

        if (messages?.content) {
          const generatedName = generateConversationName(messages.content);
          try {
            await supabase
              .from("chatbot_conversations")
              .update({ name: generatedName })
              .eq("id", conv.id);
          } catch {
            // ignore
          }

          return { ...conv, name: generatedName };
        }
      } catch {
        // ignore
      }

      return { ...conv, name: null };
    }),
  );

  return conversationsWithNames;
}

function generateConversationName(firstMessage: string): string {
  const cleaned = firstMessage.trim().replace(/\s+/g, " ");
  if (cleaned.length <= 50) {
    return cleaned;
  }
  const truncated = cleaned.substring(0, 47);
  const lastSpace = truncated.lastIndexOf(" ");
  return lastSpace > 0
    ? truncated.substring(0, lastSpace) + "..."
    : truncated + "...";
}

export async function updateConversationName(
  conversationId: string,
  name: string,
): Promise<void> {
  const accessToken = await getAccessToken();

  if (!accessToken) {
    throw new Error(
      "Authentication required. Please log in to update conversation name.",
    );
  }

  const supabase = createClient();
  const { error } = await supabase
    .from("chatbot_conversations")
    .update({ name: name.trim().substring(0, 100) })
    .eq("id", conversationId);

  if (error) {
    if (
      error.message.includes("column") &&
      error.message.includes("does not exist")
    ) {
      throw new Error(
        "Conversation name feature is not available yet. Please run the database migration to add the name column.",
      );
    }
    throw new Error(`Failed to update conversation name: ${error.message}`);
  }
}

export async function getConversationMessages(
  conversationId: string,
): Promise<
  Array<{
    id: string;
    role: "user" | "assistant";
    content: string;
    sequence_number: number;
    timestamp: string;
    recommendations?: DeckAssistantRecommendation[];
    coach?: DeckCoachResponse | null;
  }>
> {
  if (!isValidUuid(conversationId)) {
    return [];
  }

  const accessToken = await getAccessToken();

  if (!accessToken) {
    throw new Error(
      "Authentication required. Please log in to view messages.",
    );
  }

  const supabase = createClient();
  const { data, error } = await supabase
    .from("chatbot_messages")
    .select(
      "id, role, content, sequence_number, timestamp, recommendations, retrieval_metadata",
    )
    .eq("conversation_id", conversationId)
    .order("sequence_number", { ascending: true });

  if (error) {
    throw new Error(`Failed to load messages: ${error.message}`);
  }

  return (
    data?.map((msg) => {
      const meta = msg.retrieval_metadata as
        | { coach?: DeckCoachResponse }
        | null
        | undefined;
      return {
        id: msg.id,
        role: msg.role as "user" | "assistant",
        content: msg.content,
        sequence_number: msg.sequence_number,
        timestamp: msg.timestamp,
        recommendations: msg.recommendations as
          | DeckAssistantRecommendation[]
          | undefined,
        coach: meta?.coach ?? null,
      };
    }) || []
  );
}
