/**
 * Strategist Edge Function
 * Facts-Brain coaching: qa / tune_copies / discover_synergy / optimize over FactsEnvelope.
 */

import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { corsHeaders } from "../_shared/cors.ts";
import { GroqRateLimitError } from "../_shared/groq-client.ts";
import { resolveGroqModel } from "../_shared/groq-model.ts";
import { getOrComputeDeckEmbedding } from "./deck-embedder.ts";
import { analyzeDeck } from "./deck-analyzer.ts";
import {
  computeDeckHashFromSections,
  evaluateDeckLegality,
  getOrComputeFactsEnvelope,
} from "./get-facts-edge.ts";
import {
  assertDeckProfilePresent,
  GROQ_RESUME_LATER_MESSAGE,
} from "./groq-guardrails.ts";
import {
  fingerprintHand,
  mapReplacementCandidateRows,
  refuseIfEmptyPoolForAdds,
} from "./hardening.ts";
import {
  alignRecommendationsToAnswer,
  buildDeckManifest,
  buildDeckRoleBreakdown,
  buildIntentAwareCacheKey,
  candidateSearchTermsForIntent,
  classifyQueryIntent,
  extractQueryCardNames,
  filterCandidatePool,
  formatDeckManifestForPrompt,
  formatDeckRolesForPrompt,
  formatQueryCandidatePoolForPrompt,
  formatRelevantCardTextsForPrompt,
  isRoleQuestion,
  roleMaskForQueryIntent,
  sanitizeUserFacingAnswer,
  selectRelevantCardTexts,
  type GroundedCandidate,
  type QueryIntent,
} from "./grounding.ts";
import {
  commitUncachedEdgeCall,
  evaluateEdgeStrategistCall,
  getEdgeBudgetStatus,
} from "./guardrail-store.ts";
import {
  classifyIntentHeuristic,
  classifyOutOfBoundsHeuristic,
  resolveAssistantMode,
  resolveCardEntitiesFromNames,
} from "./mode-router.ts";
import {
  computeCopyVariants,
  formatVariantsForPrompt,
} from "./tune-variants.ts";
import {
  extractEngineConditions,
  formatConditionsForPrompt,
  parseDiscoveryFilters,
  buildDiscoveryCondition,
  rankConditionsForQuestion,
} from "./engine-conditions.ts";
import { retrieveSynergyCandidates } from "./synergy-retrieval.ts";
import { loadFormatBanlist } from "./synergy-eligibility.ts";
import { generateCoachResponse } from "./coach-response.ts";
import {
  banStatus,
  extractCandidateCardNames,
  fetchCardTexts,
  formatGroundingBlock,
  verifyCardNames,
} from "./verify-cards.ts";
import type { Deck, Card } from "./types.ts";
import {
  buildOutOfBoundsCoachResponse,
  type AssistantMode,
  type IntentClassification,
} from "./assistant-contract.ts";
import type { EngineFormat, FactsEnvelope } from "../_shared/engine/types.ts";
import {
  formatUnknownCardsRejection,
  sanitizeLiveDeckSnapshot,
  type DeckSnapshotPayload,
} from "./sanitize-snapshot.ts";
import { isUuid, readJsonObjectBody } from "./request-guards.ts";

Deno.serve(async (req) => {
  console.log(
    `🌐 [strategist/index.ts] Request received: ${req.method} ${new URL(req.url).pathname}`,
  );

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const groqApiKey = Deno.env.get("GROQ_API_KEY")?.trim();
    const modelName = resolveGroqModel();

    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ error: "Missing Supabase configuration." }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (!groqApiKey) {
      return new Response(
        JSON.stringify({ error: "GROQ_API_KEY not configured." }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // True service-role client (no user Authorization override) for
    // strategist_call_log, deck_assistant_cache, auth.getUser, and public card DB reads.
    const serviceSupabase = createClient(supabaseUrl, supabaseServiceKey);

    // User-scoped client preserving RLS for user-owned decks & chat history.
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      global: {
        headers: { Authorization: req.headers.get("Authorization") || "" },
      },
    });

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({
          error: "Authentication required.",
          details: "No Authorization header found in request.",
        }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const token = authHeader.replace("Bearer ", "").trim();
    if (!token) {
      return new Response(
        JSON.stringify({
          error: "Invalid authentication token.",
          details: "Token is empty or malformed.",
        }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const {
      data: { user },
      error: authError,
    } = await serviceSupabase.auth.getUser(token);

    if (authError || !user) {
      return new Response(
        JSON.stringify({
          error: "Authentication failed.",
          details: authError?.message || "Invalid or expired token.",
        }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const body = await readJsonObjectBody(req);
    if (!body) {
      return jsonError(400, {
        error: "Request body must be a JSON object.",
        code: "invalid_request_body",
      });
    }
    const {
      action,
      deck_id,
      deck,
      deck_snapshot,
      user_query,
      question,
      conversation_id,
      mode: rawMode,
      trigger: rawTrigger,
      format: rawFormat,
      test_hand,
      hand_card_ids,
      prior_recommended_card_ids,
      rejected_card_ids,
    } = body;

    // Lightweight mount-time budget check — zero Groq calls, no deck required
    if (action === "budget_status") {
      const status = await getEdgeBudgetStatus(
        serviceSupabase,
        user.id,
        Date.now(),
      );
      return new Response(
        JSON.stringify({
          remaining_budget: status.remainingBudget,
          limit: status.limit,
          reset_at_iso: status.resetAtIso,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const userQuery = (question ?? user_query ?? "").toString();

    if (!deck_id && !deck) {
      return new Response(
        JSON.stringify({
          error: "A saved deck is required to use Strategist.",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    let deckData: Deck | null = null;
    let actualDeckId: string | null = null;
    let deckMode: string | undefined;
    let cards: Card[] | null = null;

    if (deck_id) {
      const deckNotFound = () =>
        jsonError(404, {
          error: "That deck could not be found for your account.",
          code: "deck_not_found",
        });
      if (!isUuid(deck_id)) {
        return deckNotFound();
      }

      const { data: deckRecord, error: deckError } = await supabase
        .from("decks")
        .select("id, cards, user_id, mode")
        .eq("id", deck_id)
        .eq("user_id", user.id)
        .maybeSingle();

      if (deckError) {
        console.error("[strategist] deck lookup failed:", deckError.message);
        return jsonError(503, {
          error: "Strategist could not load your deck right now. Try again.",
          code: "deck_lookup_failed",
        });
      }
      if (!deckRecord) {
        return deckNotFound();
      }

      actualDeckId = deckRecord.id;
      deckMode = deckRecord.mode as string | undefined;
      const savedCards = deckRecord.cards as {
        main?: Array<number | { id?: number; cardId?: number; count?: number }>;
        extra?: Array<number | { id?: number; cardId?: number; count?: number }>;
        side?: Array<number | { id?: number; cardId?: number; count?: number }>;
      };
      const mapZone = (
        zone: typeof savedCards.main,
      ): Deck["mainDeck"] =>
        (zone || []).map((c) => ({
          cardId: typeof c === "number" ? c : c.id || c.cardId || 0,
          count: typeof c === "number" ? 1 : c.count || 1,
        }));
      deckData = {
        mainDeck: mapZone(savedCards?.main),
        extraDeck: mapZone(savedCards?.extra),
        sideDeck: mapZone(savedCards?.side),
      };

      // Chat prefers a live Workshop snapshot (id+count), sanitized against cards.
      const liveSnapshot = deck_snapshot as DeckSnapshotPayload | undefined;
      const hasLiveSnapshot =
        action === "chat" &&
        liveSnapshot &&
        (Array.isArray(liveSnapshot.main) ||
          Array.isArray(liveSnapshot.extra) ||
          Array.isArray(liveSnapshot.side));

      if (hasLiveSnapshot) {
        try {
          const sanitized = await sanitizeLiveDeckSnapshot(
            serviceSupabase,
            liveSnapshot,
          );
          if (!sanitized.ok) {
            return new Response(
              JSON.stringify({
                error: formatUnknownCardsRejection(sanitized.unknownCardIds),
                unknown_card_ids: sanitized.unknownCardIds,
              }),
              {
                status: 400,
                headers: {
                  ...corsHeaders,
                  "Content-Type": "application/json",
                },
              },
            );
          }
          deckData = sanitized.deck;
          cards = sanitized.allCards;
        } catch {
          return new Response(
            JSON.stringify({
              error:
                "Unable to verify cards in your deck against the card library.",
            }),
            {
              status: 500,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }
      }
    } else if (deck) {
      // Non-chat actions may still accept client deck; chat requires deck_id
      const deckFromClient = deck as Deck & { mode?: string };
      deckData = deckFromClient;
      deckMode = deckFromClient.mode;
      actualDeckId = null;
    }

    if (!deckData) {
      return new Response(
        JSON.stringify({
          error: "Your deck list could not be read. Check the list and try again.",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (!cards) {
      const cardIds = new Set<number>();
      deckData.mainDeck.forEach((c) => cardIds.add(c.cardId));
      deckData.extraDeck.forEach((c) => cardIds.add(c.cardId));
      deckData.sideDeck.forEach((c) => cardIds.add(c.cardId));

      const { data: loadedCards, error: cardsError } = await serviceSupabase
        .from("cards")
        .select("*")
        .in("id", Array.from(cardIds));

      if (cardsError) {
        return new Response(
          JSON.stringify({
            error:
              "Unable to load cards for your deck from the card library.",
          }),
          {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }
      cards = loadedCards || [];
    }

    switch (action) {
      case "get_embedding":
      case undefined: {
        if (!actualDeckId) {
          return new Response(
            JSON.stringify({
              error: "A saved deck is required for this action.",
            }),
            {
              status: 400,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }
        const result = await getOrComputeDeckEmbedding(
          deckData,
          actualDeckId,
          user.id,
          cards || [],
          supabase,
        );
        return new Response(
          JSON.stringify({
            embedding: result.embedding,
            analysis: result.analysis,
            deck_id: actualDeckId,
          }),
          {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }

      case "analyze": {
        const analysis = await analyzeDeck(deckData, cards || []);
        return new Response(JSON.stringify({ analysis }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      case "chat": {
        if (!userQuery || userQuery.trim().length < 2) {
          return new Response(
            JSON.stringify({
              error: "Enter a question about your deck or cards.",
            }),
            {
              status: 400,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }
        if (!actualDeckId) {
          return new Response(
            JSON.stringify({
              error: "Save your deck before using Strategist.",
            }),
            {
              status: 400,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }

        const engineFormat: EngineFormat =
          rawFormat === "TCG" || deckMode === "TCG" ? "TCG" : "MASTER_DUEL";

        const handIds = Array.isArray(hand_card_ids)
          ? hand_card_ids
          : Array.isArray(test_hand)
          ? test_hand
          : null;

        const priorRecIds = Array.isArray(prior_recommended_card_ids)
          ? prior_recommended_card_ids
              .map((n: unknown) => Number(n))
              .filter((n: number) => Number.isFinite(n) && n > 0)
          : [];
        const rejectedIds = Array.isArray(rejected_card_ids)
          ? rejected_card_ids
              .map((n: unknown) => Number(n))
              .filter((n: number) => Number.isFinite(n) && n > 0)
          : [];

        const triggerModeMap: Record<string, AssistantMode> = {
          tune_ratios: "tune_copies",
          find_hand_traps: "discover_synergy",
          suggest_cuts: "tune_copies",
          custom_query: "auto",
        };
        const resolvedRequestMode: AssistantMode =
          (rawMode && rawMode !== "auto"
            ? (rawMode as AssistantMode)
            : undefined) ??
          (typeof rawTrigger === "string" && rawTrigger in triggerModeMap
            ? triggerModeMap[rawTrigger]
            : undefined) ??
          "auto";

        return await handleChatRequest({
          userQuery: userQuery.trim(),
          deckId: actualDeckId,
          userId: user.id,
          deck: deckData,
          allCards: cards || [],
          conversationId: conversation_id,
          mode: resolvedRequestMode,
          format: engineFormat,
          handCardIds: handIds,
          priorRecommendedCardIds: priorRecIds,
          rejectedCardIds: rejectedIds,
          authHeader: authHeader || "",
          supabaseUrl,
          supabase,
          serviceSupabase,
          groqApiKey,
          modelName,
        });
      }

      default:
        return new Response(
          JSON.stringify({
            error: "That Strategist request is not supported.",
          }),
          {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
    }
  } catch (error) {
    console.error("Strategist error:", error);
    return new Response(
      JSON.stringify({
        error: "Strategist could not review your deck right now. Try again.",
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});

async function fetchQueryAwareCandidatePool(args: {
  supabaseUrl: string;
  authHeader: string;
  serviceSupabase: SupabaseClient;
  deckId: string;
  queryIntent: QueryIntent;
  primaryArchetype: string | null | undefined;
}): Promise<GroundedCandidate[]> {
  const rawCandidates: GroundedCandidate[] = [];
  const neededRoleMask = roleMaskForQueryIntent(args.queryIntent);

  // 1) Query role-masked replacement candidates via RPC
  const anonKey =
    Deno.env.get("SUPABASE_ANON_KEY") ||
    Deno.env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (anonKey) {
    const userClient = createClient(args.supabaseUrl, anonKey, {
      global: { headers: { Authorization: args.authHeader } },
    });
    const { data, error } = await userClient.rpc("get_replacement_candidates", {
      p_deck_id: args.deckId,
      p_needed_role_mask: neededRoleMask,
      p_avoid_lock_mask: 0,
      p_limit: 24,
    });
    if (error) {
      console.warn("[strategist] get_replacement_candidates:", error.message);
    } else {
      const mapped = mapReplacementCandidateRows(
        (data ?? []) as Array<{
          card_id: number;
          name: string;
          role_bitmask: number;
        }>,
      );
      for (const item of mapped) {
        rawCandidates.push({
          cardId: item.cardId,
          name: item.name,
          roleBitmask: item.roleBitmask,
        });
      }
    }
  }

  // 2) Query-aware card DB search (archetype support, hand traps, breakers, ED, searchers)
  const searchTerms = candidateSearchTermsForIntent(
    args.queryIntent,
    args.primaryArchetype ?? null,
  );
  const { data: archetypeRows } =
    args.primaryArchetype &&
      (args.queryIntent === "archetype_support" ||
        args.queryIntent === "vague_upgrade" ||
        args.queryIntent === "ed_summon" ||
        args.queryIntent === "extra_deck" ||
        args.queryIntent === "starters_consistency")
      ? await args.serviceSupabase
        .from("cards")
        .select("id, name, type, desc, archetype")
        .ilike("archetype", `%${args.primaryArchetype.replace(/%/g, "")}%`)
        .limit(18)
      : { data: null };

  for (const row of archetypeRows ?? []) {
    if (row.id != null && row.name) {
      rawCandidates.push({
        cardId: String(row.id),
        name: String(row.name),
        type: String(row.type || ""),
        archetype: row.archetype ? String(row.archetype) : null,
        desc: String(row.desc || ""),
      });
    }
  }

  for (const term of searchTerms.slice(0, 4)) {
    const clean = term.replace(/%/g, "").trim();
    if (clean.length < 3) continue;
    const { data: rows, error } = await args.serviceSupabase
      .from("cards")
      .select("id, name, type, desc, archetype")
      .or(`name.ilike.%${clean}%,desc.ilike.%${clean}%`)
      .limit(10);
    if (error) {
      console.warn("[strategist] candidate search failed:", error.message);
      continue;
    }
    for (const row of rows ?? []) {
      if (row.id != null && row.name) {
        rawCandidates.push({
          cardId: String(row.id),
          name: String(row.name),
          type: String(row.type || ""),
          archetype: row.archetype ? String(row.archetype) : null,
          desc: String(row.desc || ""),
        });
      }
    }
  }

  // 3) Enrich any RPC candidates missing effect text from `cards`
  const missingDescIds = [
    ...new Set(
      rawCandidates
        .filter((c) => !c.desc)
        .map((c) => Number(c.cardId))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ].slice(0, 40);

  if (missingDescIds.length > 0) {
    const { data: descRows } = await args.serviceSupabase
      .from("cards")
      .select("id, type, desc, archetype")
      .in("id", missingDescIds);
    const descById = new Map<
      number,
      { type: string; desc: string; archetype: string | null }
    >();
    for (const row of descRows ?? []) {
      descById.set(Number(row.id), {
        type: String(row.type || ""),
        desc: String(row.desc || ""),
        archetype: row.archetype ? String(row.archetype) : null,
      });
    }
    for (const cand of rawCandidates) {
      const match = descById.get(Number(cand.cardId));
      if (match) {
        if (!cand.desc) cand.desc = match.desc;
        if (!cand.type) cand.type = match.type;
        if (!cand.archetype) cand.archetype = match.archetype;
      }
    }
  }

  return rawCandidates;
}

function jsonError(
  status: number,
  body: Record<string, unknown>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function handleChatRequest(args: {
  userQuery: string;
  deckId: string;
  userId: string;
  deck: Deck;
  allCards: Card[];
  conversationId: string | undefined;
  mode: AssistantMode;
  format: EngineFormat;
  handCardIds?: (string | number)[] | null;
  priorRecommendedCardIds?: number[];
  rejectedCardIds?: number[];
  authHeader: string;
  supabaseUrl: string;
  supabase: SupabaseClient;
  serviceSupabase: SupabaseClient;
  groqApiKey: string;
  modelName: string;
}): Promise<Response> {
  const {
    userQuery,
    deckId,
    userId,
    deck,
    allCards,
    conversationId,
    mode,
    format,
    handCardIds,
    priorRecommendedCardIds = [],
    rejectedCardIds = [],
    authHeader,
    supabaseUrl,
    supabase,
    serviceSupabase,
    groqApiKey,
    modelName,
  } = args;

  try {
    const manifest = buildDeckManifest(deck, allCards);
    const cardCount = manifest.summary.totalCards;
    const deckHash = computeDeckHashFromSections(format, deck);
    const deckGate = assertDeckProfilePresent({ cardCount, deckHash });
    if (!deckGate.ok) {
      return jsonError(400, {
        error: deckGate.message,
        code: deckGate.code,
      });
    }

    const queryIntent = classifyQueryIntent(userQuery);
    const cacheKey = buildIntentAwareCacheKey({
      deckHash,
      userQuery,
      intent: queryIntent,
      handFingerprint: fingerprintHand(handCardIds),
    });
    const nowMs = Date.now();
    const guard = await evaluateEdgeStrategistCall<Record<string, unknown>>(
      serviceSupabase,
      { userId, cacheKey, nowMs },
    );
    if (!guard.allowed) {
      const budgetStatus = await getEdgeBudgetStatus(
        serviceSupabase,
        userId,
        nowMs,
      );
      return jsonError(429, {
        status: "rate_limited",
        lock_scope: "daily_cap",
        error: guard.message || GROQ_RESUME_LATER_MESSAGE,
        code: "budget_exhausted",
        message: guard.message || GROQ_RESUME_LATER_MESSAGE,
        remaining_budget: 0,
        reset_at_iso: budgetStatus.resetAtIso,
        available_at_iso: budgetStatus.resetAtIso,
        cache_hit: false,
      });
    }

    const deckSnapshot = {
      main: deck.mainDeck,
      extra: deck.extraDeck,
      side: deck.sideDeck,
    };

    const { data: convId, error: convError } = await supabase.rpc(
      "get_or_create_conversation",
      {
        p_deck_id: deckId,
        p_user_id: userId,
        p_deck_snapshot: deckSnapshot,
      },
    );

    if (convError || !convId) {
      console.error(
        "[strategist] get_or_create_conversation failed:",
        convError?.message ?? "no id returned",
      );
      return jsonError(503, {
        error: "Strategist could not open your chat history right now. Try again.",
        code: "conversation_unavailable",
        cache_hit: false,
        remaining_budget: guard.remainingBudget,
      });
    }

    const actualConversationId =
      isUuid(conversationId) ? conversationId : convId;
    const isNewConversation = !conversationId;

    if (guard.cacheHit) {
      const { conversation_id: _cachedConvId, ...cachedPayload } = guard.response;
      const cachedAnswer = String(
        cachedPayload.answer || cachedPayload.text || "",
      );
      const cachedRecs = Array.isArray(cachedPayload.recommendations)
        ? cachedPayload.recommendations
        : null;

      try {
        const { data: userSeqData } = await supabase.rpc(
          "get_next_message_sequence",
          { p_conversation_id: actualConversationId },
        );
        await supabase.from("chatbot_messages").insert({
          conversation_id: actualConversationId,
          role: "user",
          content: userQuery,
          sequence_number: userSeqData || 0,
        });
        if (isNewConversation) {
          const truncatedName =
            userQuery.length > 50
              ? userQuery.substring(0, 47) + "..."
              : userQuery;
          await supabase
            .from("chatbot_conversations")
            .update({ name: truncatedName })
            .eq("id", actualConversationId);
        }
        const { data: assistantSeqData } = await supabase.rpc(
          "get_next_message_sequence",
          { p_conversation_id: actualConversationId },
        );
        await supabase.from("chatbot_messages").insert({
          conversation_id: actualConversationId,
          role: "assistant",
          content: cachedAnswer,
          sequence_number: assistantSeqData || 0,
          recommendations: cachedRecs,
          retrieval_metadata: {
            cache_hit: true,
            cache_key: cacheKey,
            query_intent: queryIntent,
          },
        });
      } catch (persistErr) {
        console.warn("[strategist] cache-hit message persist failed:", persistErr);
      }

      return new Response(
        JSON.stringify({
          ...cachedPayload,
          conversation_id: actualConversationId,
          cache_hit: true,
          remaining_budget: guard.remainingBudget,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const { data: messages } = await supabase
      .from("chatbot_messages")
      .select("role, content")
      .eq("conversation_id", actualConversationId)
      .order("sequence_number", { ascending: true });

    const conversationHistory = (messages || []).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content as string,
    }));

    const banlist = await loadFormatBanlist(serviceSupabase, format);
    const legality = evaluateDeckLegality(deck, { banlist, allCards });
    if (!legality.ok) {
      return new Response(
        JSON.stringify({
          error:
            "Your current deck is not legal for coaching. Fix banlist or size issues, then ask again.",
          legality_errors: legality.errors,
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // Deterministic routing (0 extra LLM calls — exactly 1 Groq call per turn).
    // Explicit pill modes bypass auto-heuristic OOB, while domain gate always
    // blocks clearly off-domain prompts before synthesis.
    let intent: IntentClassification | null = null;
    if (!mode || mode === "auto") {
      intent = classifyIntentHeuristic(userQuery);
    }
    const domainOob = classifyOutOfBoundsHeuristic(userQuery);
    if (domainOob.isOutOfBounds && domainOob.reason === "off_domain") {
      intent = {
        inferred_mode: "qa",
        target_card_entities: [],
        is_out_of_bounds: true,
        oob_reason: "off_domain",
        confidence: "high",
      };
    }

    // Persist user message early (needed for OOB replies too)
    const { data: userSeqData } = await supabase.rpc(
      "get_next_message_sequence",
      { p_conversation_id: actualConversationId },
    );
    await supabase.from("chatbot_messages").insert({
      conversation_id: actualConversationId,
      role: "user",
      content: userQuery,
      sequence_number: userSeqData || 0,
    });

    if (isNewConversation) {
      const truncatedName =
        userQuery.length > 50
          ? userQuery.substring(0, 47) + "..."
          : userQuery;
      try {
        await supabase
          .from("chatbot_conversations")
          .update({ name: truncatedName })
          .eq("id", actualConversationId);
      } catch {
        // name column may be missing
      }
    }

    if (intent?.is_out_of_bounds) {
      const coach = buildOutOfBoundsCoachResponse(intent);
      const { data: assistantSeqData } = await supabase.rpc(
        "get_next_message_sequence",
        { p_conversation_id: actualConversationId },
      );
      await supabase.from("chatbot_messages").insert({
        conversation_id: actualConversationId,
        role: "assistant",
        content: coach.answer,
        sequence_number: assistantSeqData || 0,
        recommendations: null,
        retrieval_metadata: {
          mode: coach.mode,
          out_of_bounds: true,
          oob_reason: intent.oob_reason,
          intent,
          coach,
        },
      });
      return new Response(
        JSON.stringify({
          type: "coach",
          mode: coach.mode,
          answer: coach.answer,
          confidence: coach.confidence,
          limitations: coach.limitations,
          evidence: coach.evidence,
          tuning: null,
          synergies: null,
          redirectHint: coach.redirectHint ?? null,
          text: coach.answer,
          recommendations: null,
          conversation_id: actualConversationId,
          coach,
          cache_hit: false,
          remaining_budget: guard.remainingBudget,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const facts = await getOrComputeFactsEnvelope(serviceSupabase, {
      deckId,
      deck,
      allCards,
      format,
      banlist,
    });

    const resolvedMode = resolveAssistantMode(mode, userQuery, intent);
    const mainDeckSize = manifest.summary.mainTotal;

    const resolvedTargetCardIds = resolveCardEntitiesFromNames(
      intent?.target_card_entities ?? [],
      allCards.map((c) => ({ id: c.id, name: c.name })),
    );

    // Fetch query-aware candidates (role-masked RPC + DB search)
    const rawCandidatePool = await fetchQueryAwareCandidatePool({
      supabaseUrl,
      authHeader,
      serviceSupabase,
      deckId,
      queryIntent,
      primaryArchetype:
        facts.diagnostics.strategyFit.primaryArchetype ??
        manifest.summary.primaryArchetype,
    });

    let variantsBlock = "";
    let variants: ReturnType<typeof computeCopyVariants> = [];
    let conditionsBlock = "";
    let conditions: ReturnType<typeof extractEngineConditions> = [];
    let retrievedBlock = "";
    let retrieved: Awaited<ReturnType<typeof retrieveSynergyCandidates>> = [];
    let combosBlock = "";
    let groundingBlock = "";

    const needsVariants =
      resolvedMode === "tune_copies" || resolvedMode === "optimize";
    const needsSynergy =
      resolvedMode === "discover_synergy" || resolvedMode === "optimize";

    if (needsVariants) {
      const { data: weightRows } = await serviceSupabase
        .from("card_strategy_weights")
        .select("card_id, role, is_boss, synergy_weight")
        .eq("format", format);
      const weights = (weightRows ?? []).map((row) => ({
        cardId: String(row.card_id),
        role: String(row.role),
        isBoss: Boolean(row.is_boss),
        synergyWeight: Number(row.synergy_weight ?? 0),
      }));
      variants = computeCopyVariants({
        deck,
        allCards,
        weights,
        baseline: facts,
        preferCardIds: resolvedTargetCardIds,
      });
      variantsBlock = formatVariantsForPrompt(variants);
    }

    if (needsSynergy) {
      const detected = extractEngineConditions(deck, allCards);
      conditions = rankConditionsForQuestion(detected, userQuery);
      const discovery = buildDiscoveryCondition(
        parseDiscoveryFilters(userQuery),
        detected.flatMap((c) => c.satisfiedByDeck),
      );
      if (discovery) {
        conditions = [
          discovery,
          ...conditions.filter((c) => c.slug !== "card_discovery"),
        ].slice(0, 4);
      }
      conditionsBlock = formatConditionsForPrompt(conditions);
      const deckCardIds = [
        ...deck.mainDeck.map((c) => c.cardId),
        ...deck.extraDeck.map((c) => c.cardId),
        ...deck.sideDeck.map((c) => c.cardId),
      ];
      retrieved = await retrieveSynergyCandidates({
        conditions,
        deckCardIds,
        primaryArchetype: facts.diagnostics.strategyFit.primaryArchetype,
        supabase: serviceSupabase,
        banlistFormat: format,
        deck,
        banlist,
        userQuery,
      });
      const edLocks = (facts.diagnostics.restrictions ?? []).filter(
        (r) => r.appliesTo === "extra_deck",
      );
      const lockScoped =
        intent?.qa_focus === "anti_synergy" ||
        /\b(lock|anti[- ]?synergy|extra\s+deck)\b/i.test(userQuery);
      if (edLocks.length > 0 && lockScoped) {
        const { isLikelyExtraDeckCard } = await import("./restrictions.ts");
        retrieved = retrieved.filter((r) => !isLikelyExtraDeckCard(r.card));
      }
      retrievedBlock = "";
    }

    if (resolvedMode === "optimize") {
      combosBlock =
        "# MULTI_ARCHETYPE_COMBOS\nGround recommendations in DECK_MANIFEST, RELEVANT_CARD_TEXTS, and CANDIDATE_POOL only.";
    }

    // Named-card verification + full card-text lookup for query-aware grounding
    const allManifestEntries = [
      ...manifest.main,
      ...manifest.extra,
      ...manifest.side,
    ];
    const candidateNames = [
      ...new Set([
        ...extractQueryCardNames(
          userQuery,
          intent?.target_card_entities ?? [],
          allManifestEntries,
        ),
        ...extractCandidateCardNames(
          userQuery,
          intent?.target_card_entities ?? [],
        ),
      ]),
    ];
    const verification = await verifyCardNames(serviceSupabase, candidateNames);

    const deckIdSet = new Set(allCards.map((c) => c.id));
    const outOfDeckVerifiedIds = verification.found
      .map((c) => c.id)
      .filter((id) => !deckIdSet.has(id));

    let extraLookupCards: Card[] = [];
    if (outOfDeckVerifiedIds.length > 0) {
      const { data: extraRows } = await serviceSupabase
        .from("cards")
        .select("*")
        .in("id", outOfDeckVerifiedIds);
      extraLookupCards = (extraRows ?? []) as Card[];
    }

    // Build namedCards list (in-deck + verified out-of-deck) for RELEVANT_CARD_TEXTS
    const verifiedIdsSet = new Set(verification.found.map((c) => c.id));
    const candidateNameLower = new Set(
      candidateNames.map((n) => n.toLowerCase()),
    );
    const namedCards = [
      ...allCards.filter(
        (c) =>
          verifiedIdsSet.has(c.id) ||
          candidateNameLower.has(c.name.toLowerCase()),
      ),
      ...extraLookupCards,
    ];

    // Merge synergy-retrieved + verified out-of-deck cards into the candidate pool
    const combinedRawCandidates: GroundedCandidate[] = [
      ...rawCandidatePool,
      ...retrieved.map((r) => ({
        cardId: String(r.card.id),
        name: r.card.name,
        type: r.card.type,
        archetype: r.card.archetype ?? null,
        desc: r.card.desc,
      })),
      ...extraLookupCards.map((c) => ({
        cardId: String(c.id),
        name: c.name,
        type: c.type,
        archetype: c.archetype ?? null,
        desc: c.desc,
      })),
    ];

    const filteredPool = filterCandidatePool({
      candidates: combinedRawCandidates,
      manifest,
      priorRecommendedCardIds,
      rejectedCardIds,
      banlist,
      limit: 14,
    });

    const poolGate = refuseIfEmptyPoolForAdds({
      mode: resolvedMode,
      poolSize: filteredPool.length,
    });
    if (!poolGate.ok) {
      return jsonError(400, {
        error: poolGate.message,
        code: poolGate.code,
        message: poolGate.message,
      });
    }

    // Build deterministic DECK_MANIFEST, RELEVANT_CARD_TEXTS, and CANDIDATE_POOL blocks
    const manifestBlock = isRoleQuestion(userQuery, queryIntent)
      ? `${formatDeckManifestForPrompt(manifest)}\n\n${formatDeckRolesForPrompt(buildDeckRoleBreakdown(manifest))}`
      : formatDeckManifestForPrompt(manifest);
    const relevantCards = selectRelevantCardTexts({
      question: userQuery,
      intent: queryIntent,
      manifest,
      namedCards,
    });
    const relevantTextsBlock = formatRelevantCardTextsForPrompt(relevantCards);
    const candidatePoolBlock = formatQueryCandidatePoolForPrompt(
      filteredPool,
      queryIntent,
    );

    // Verification + ban status attachment
    {
      const retrievedIds = retrieved.map((r) => r.card.id);
      const banTargets = [
        ...verification.found.map((c) => c.id),
        ...retrievedIds,
      ];
      const banResults = await banStatus(serviceSupabase, {
        cardIds: banTargets,
        names: verification.notFound,
        format,
        banlist,
      });
      const texts = await fetchCardTexts(
        serviceSupabase,
        verification.found.map((c) => c.id).slice(0, 8),
      );
      const forbidden = new Set(
        banResults
          .filter((b) => b.status === "forbidden")
          .map((b) => b.name.toLowerCase()),
      );
      if (forbidden.size > 0) {
        retrieved = retrieved.filter(
          (r) => !forbidden.has(r.card.name.toLowerCase()),
        );
      }
      groundingBlock = formatGroundingBlock({
        verification,
        banResults,
        texts,
      });
    }

    // If auto classification was skipped (explicit mode), still attach heuristic intent for prompt focus
    const promptIntent =
      intent ??
      (mode && mode !== "auto"
        ? {
          ...classifyIntentHeuristic(userQuery),
          inferred_mode: resolvedMode,
          is_out_of_bounds: false,
          oob_reason: null,
        }
        : classifyIntentHeuristic(userQuery));

    let sideDeckBlock = "";
    const matchupBlock = "";
    if (
      resolvedMode === "qa" &&
      (promptIntent.qa_focus === "side_plan" ||
        /\b(side\s+deck|side\s+plan)\b/i.test(userQuery))
    ) {
      const sideLines = manifest.side
        .map((e) => `- ${e.name} x${e.count}`)
        .slice(0, 20);
      sideDeckBlock =
        sideLines.length > 0
          ? `# SIDE_DECK\n${sideLines.join("\n")}`
          : "# SIDE_DECK\nEmpty — say so if side_plan was asked.";
    }

    const coachRaw = await generateCoachResponse({
      question: userQuery,
      mode: resolvedMode,
      facts,
      conversationHistory,
      apiKey: groqApiKey,
      modelName,
      variantsBlock,
      variants,
      conditionsBlock,
      conditions,
      retrievedBlock,
      retrieved,
      mainDeckSize,
      intent: promptIntent,
      resolvedTargetCardIds,
      sideDeckBlock,
      matchupBlock,
      groundingBlock,
      comboGraphBlock: combosBlock,
      manifestBlock,
      relevantTextsBlock,
      candidatePoolBlock,
    });

    const sanitizedAnswer = sanitizeUserFacingAnswer(coachRaw.answer);

    // Derive structured CTAs STRICTLY from cards explicitly named in the final answer
    const alignedRecommendations = alignRecommendationsToAnswer({
      answer: sanitizedAnswer,
      modelRecommendations: coachRaw.recommendations,
      candidatePool: filteredPool,
      verifiedExternalCards: extraLookupCards,
      manifest,
      banlist,
      limit: 5,
    });

    const alignedCoachRecommendations = alignedRecommendations.map((r) => ({
      cardId: String(r.cardId),
      title: r.cardName,
      roleTag: "Suggested Add",
      effectLines: [r.reason],
    }));

    const alignedCoachSynergies = alignedRecommendations.map((r) => ({
      cardId: String(r.cardId),
      title: r.cardName,
      fitSummary: r.reason,
      genericCondition: "Query-matched candidate",
      satisfiedByDeck: [],
      roleFit: [],
      risks: [],
      status: "engine_verified_eligibility" as const,
      evidenceIds: [`card:${r.cardId}`],
    }));

    const coach = {
      ...coachRaw,
      answer: sanitizedAnswer,
      recommendations: alignedCoachRecommendations.length
        ? alignedCoachRecommendations
        : undefined,
      synergies: alignedCoachSynergies.length
        ? alignedCoachSynergies
        : undefined,
    };

    const { data: assistantSeqData } = await supabase.rpc(
      "get_next_message_sequence",
      { p_conversation_id: actualConversationId },
    );

    await supabase.from("chatbot_messages").insert({
      conversation_id: actualConversationId,
      role: "assistant",
      content: coach.answer,
      sequence_number: assistantSeqData || 0,
      recommendations: alignedRecommendations.length
        ? alignedRecommendations
        : null,
      retrieval_metadata: {
        mode: resolvedMode,
        query_intent: queryIntent,
        intent: promptIntent,
        resolved_target_card_ids: resolvedTargetCardIds,
        coach,
        variants_count: variants.length,
        conditions: conditions.map((c) => c.slug),
        candidates_count: filteredPool.length,
        relevant_texts_count: relevantCards.length,
        grounding: Boolean(groundingBlock),
        cache_key: cacheKey,
      },
    });

    const responseBody = {
      type: "coach" as const,
      mode: coach.mode,
      answer: coach.answer,
      confidence: coach.confidence,
      limitations: coach.limitations,
      evidence: coach.evidence,
      tuning: coach.tuning ?? null,
      synergies: coach.synergies ?? null,
      recommendations: alignedRecommendations.length
        ? alignedRecommendations
        : null,
      redirectHint: coach.redirectHint ?? null,
      text: coach.answer,
      conversation_id: actualConversationId,
      coach,
      cache_hit: false,
    };

    // Strip user-scoped conversation_id before storing in shared deck_assistant_cache
    const { conversation_id: _omitConvId, ...cacheableResponse } = responseBody;
    const { remainingBudget } = await commitUncachedEdgeCall(serviceSupabase, {
      userId,
      cacheKey,
      response: cacheableResponse,
      nowMs,
    });

    return new Response(
      JSON.stringify({
        ...responseBody,
        remaining_budget: remainingBudget,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (error) {
    if (error instanceof GroqRateLimitError) {
      return jsonError(429, {
        status: "rate_limited",
        code: "groq_rate_limited",
        lock_scope: error.lockScope,
        retry_after_seconds: error.retryAfterSeconds,
        available_at_iso: error.availableAtIso,
        remaining_requests: error.remainingRequests,
        error: error.message,
        message: error.message,
        cache_hit: false,
      });
    }
    console.error("Chat request error:", error);
    return new Response(
      JSON.stringify({
        error: "Strategist could not review your deck right now. Try again.",
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
}
