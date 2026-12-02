import { useState } from "react";
import {
  sendChatMessage,
  StrategistApiError,
  type DeckAssistantChatResponse,
} from "@/lib/api/deckAssistant";
import { buildLiveDeckSnapshot } from "@/lib/engine/deck-snapshot";
import { isValidUuid } from "@/lib/utils/uuid";
import type { DeckMode, DeckType } from "@/types/types";
import type { Message } from "@/components/deck-assistant/chat-interface-types";

export const STRATEGIST_PROMPT_BUDGET = 5;

interface UseDeckAssistantChatOptions {
  currentDeck: DeckType;
  deckFormat: DeckMode;
  conversationId: string | undefined;
  priorRecommendedCardIds?: number[];
  rejectedCardIds?: number[];
  onConversationChange?: (conversationId: string | undefined) => void;
  onRecommendedCardIds?: (cardIds: number[]) => void;
  saveDeck: () => Promise<void>;
}

/**
 * Strategist chat hook for the Card Library Assistant panel (`deck-assistant`).
 * Sends the live Workshop deck snapshot every turn, tracks the 5-call uncached
 * budget (locking on exhaustion), and forwards prior/rejected card IDs so the
 * candidate pool varies across turns.
 */
export function useDeckAssistantChat({
  currentDeck,
  deckFormat,
  conversationId,
  priorRecommendedCardIds = [],
  rejectedCardIds = [],
  onConversationChange,
  onRecommendedCardIds,
  saveDeck,
}: UseDeckAssistantChatOptions) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remainingBudget, setRemainingBudget] = useState<number>(
    STRATEGIST_PROMPT_BUDGET,
  );
  const [isBudgetLocked, setIsBudgetLocked] = useState(false);
  const [lastCacheHit, setLastCacheHit] = useState(false);

  const sendMessageWithRetry = async (
    deckId: string,
    userQuery: string,
    convId: string | undefined,
    retries = 3,
  ): Promise<DeckAssistantChatResponse> => {
    let lastError: Error | null = null;
    const deckSnapshot = buildLiveDeckSnapshot(currentDeck);
    const format: "TCG" | "MASTER_DUEL" =
      deckFormat === "TCG" ? "TCG" : "MASTER_DUEL";

    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        return await sendChatMessage({
          deckId,
          userQuery,
          conversationId: convId,
          format,
          deckSnapshot,
          priorRecommendedCardIds,
          rejectedCardIds,
        });
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));

        if (
          err instanceof StrategistApiError &&
          (err.status === 400 ||
            err.status === 401 ||
            err.status === 403 ||
            err.status === 404 ||
            err.status === 429 ||
            err.code === "budget_exhausted")
        ) {
          throw err;
        }

        if (
          lastError.message.includes("log in") ||
          lastError.message.includes("Authentication") ||
          lastError.message.includes("401") ||
          lastError.message.includes("403") ||
          lastError.message.includes("400") ||
          lastError.message.includes("429")
        ) {
          throw lastError;
        }

        if (attempt < retries - 1) {
          const delay = Math.pow(2, attempt) * 1000;
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }

    throw lastError || new Error("Failed to send message after retries");
  };

  const sendMessage = async (
    userQuery: string,
    setMessages: React.Dispatch<React.SetStateAction<Message[]>>,
  ): Promise<void> => {
    if (isBudgetLocked) {
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      let deckId = currentDeck.id || "";
      if (!isValidUuid(deckId)) {
        await saveDeck();
        deckId = currentDeck.id || "";

        if (!isValidUuid(deckId)) {
          throw new Error(
            "Save your deck before asking Strategist for advice.",
          );
        }
      }

      const response = await sendMessageWithRetry(
        deckId,
        userQuery,
        isValidUuid(conversationId) ? conversationId : undefined,
        3,
      );

      if (response.conversation_id) {
        onConversationChange?.(response.conversation_id);
      }

      if (typeof response.remaining_budget === "number") {
        setRemainingBudget(response.remaining_budget);
        if (response.remaining_budget <= 0) {
          setIsBudgetLocked(true);
        }
      }
      setLastCacheHit(Boolean(response.cache_hit));

      const assistantText =
        response.answer ||
        response.text ||
        response.question ||
        response.coach?.answer ||
        "";

      if (response.type === "clarification") {
        setMessages((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            role: "assistant",
            content: response.question || assistantText,
            timestamp: new Date(),
          },
        ]);
        return;
      }

      const ratioText = response.ratioSuggestions
        ? "\n\n" +
          response.ratioSuggestions
            .map(
              (rs) =>
                `${rs.cardName}: ${rs.currentCount} → ${rs.suggestedCount}\n${rs.reason}`,
            )
            .join("\n\n")
        : "";

      const mappedRecommendations = response.recommendations?.map((rec) => ({
        cardId: rec.cardId,
        cardName: rec.cardName,
        reason: rec.reason,
        priority: rec.priority,
        canAdd: rec.canAdd,
        impactEst: rec.impactEst,
        synergyScore: rec.synergyScore,
      }));

      if (mappedRecommendations?.length) {
        const ids = mappedRecommendations
          .map((r) => r.cardId)
          .filter((id) => Number.isFinite(id) && id > 0);
        if (ids.length > 0) {
          onRecommendedCardIds?.(ids);
        }
      }

      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          content:
            (assistantText || "Strategist reviewed your deck.") + ratioText,
          timestamp: new Date(),
          recommendations: mappedRecommendations,
        },
      ]);
    } catch (err) {
      if (
        err instanceof StrategistApiError &&
        (err.status === 429 ||
          err.code === "budget_exhausted" ||
          err.remainingBudget === 0)
      ) {
        setRemainingBudget(0);
        setIsBudgetLocked(true);
      }

      const errorMessageText =
        err instanceof Error
          ? err.message
          : "Sorry, I encountered an error. Please try again.";

      setError(errorMessageText);
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          content: errorMessageText,
          timestamp: new Date(),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  return {
    sendMessage,
    isLoading,
    error,
    setError,
    remainingBudget,
    isBudgetLocked,
    lastCacheHit,
  };
}
