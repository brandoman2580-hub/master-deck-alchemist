import { useState } from "react";
import {
  sendChatMessage,
  type DeckAssistantChatResponse,
} from "@/lib/api/deckAssistant";
import type { Message } from "@/components/deck-assistant/chat-interface-types";

interface UseDeckAssistantChatOptions {
  currentDeckId: string;
  conversationId: string | undefined;
  onConversationChange?: (conversationId: string | undefined) => void;
  saveDeck: () => Promise<void>;
}

/**
 * Strategist chat hook for the Card Library Assistant panel (`deck-assistant`).
 * Maps coach replies into the Message[] shape used by the v1 panel.
 */
export function useDeckAssistantChat({
  currentDeckId,
  conversationId,
  onConversationChange,
  saveDeck,
}: UseDeckAssistantChatOptions) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendMessageWithRetry = async (
    deckId: string,
    userQuery: string,
    convId: string | undefined,
    retries = 3,
  ): Promise<DeckAssistantChatResponse> => {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        return await sendChatMessage({
          deckId,
          userQuery,
          conversationId: convId,
        });
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));

        if (
          lastError.message.includes("log in") ||
          lastError.message.includes("Authentication") ||
          lastError.message.includes("401") ||
          lastError.message.includes("403") ||
          lastError.message.includes("400")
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
    setIsLoading(true);
    setError(null);

    try {
      let deckId = currentDeckId;
      if (!deckId || deckId === "temp" || deckId === "") {
        await saveDeck();
        deckId = currentDeckId;

        if (!deckId || deckId === "temp" || deckId === "") {
          throw new Error(
            "Add cards to your deck profile before asking Strategist for advice.",
          );
        }
      }

      const response = await sendMessageWithRetry(
        deckId,
        userQuery,
        conversationId,
        3,
      );

      if (response.conversation_id) {
        onConversationChange?.(response.conversation_id);
      }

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

      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          content: (assistantText || "Strategist reviewed your deck.") + ratioText,
          timestamp: new Date(),
          recommendations: response.recommendations?.map((rec) => ({
            cardId: rec.cardId,
            cardName: rec.cardName,
            reason: rec.reason,
            priority: rec.priority,
            canAdd: rec.canAdd,
            impactEst: rec.impactEst,
            synergyScore: rec.synergyScore,
          })),
        },
      ]);
    } catch (err) {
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
  };
}
