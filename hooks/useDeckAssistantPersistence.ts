import { useState, useEffect, useRef, useCallback } from "react";
import { getConversationMessages } from "@/lib/api/deckAssistant";
import { isValidUuid } from "@/lib/utils/uuid";
import type { Message } from "@/components/deck-assistant/chat-interface-types";

interface UseDeckAssistantPersistenceOptions {
  currentDeckId: string | undefined;
  externalConversationId?: string;
  onConversationChange?: (conversationId: string | undefined) => void;
}

function storageKey(deckId: string): string {
  return `deck-assistant-conversation-${deckId}`;
}

/**
 * Conversation persistence for the Card Library Assistant panel.
 * - Guards all remote & storage lookups behind real UUID deck/conversation IDs
 *   so mount-gate placeholders (`ssr-live-deck-placeholder`, `temp`) never
 *   trigger invalid-UUID queries.
 * - Loads full server message history when a past conversation is selected.
 */
export function useDeckAssistantPersistence({
  currentDeckId,
  externalConversationId,
  onConversationChange,
}: UseDeckAssistantPersistenceOptions) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>(
    isValidUuid(externalConversationId) ? externalConversationId : undefined,
  );
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const onConversationChangeRef = useRef(onConversationChange);
  onConversationChangeRef.current = onConversationChange;
  const loadedServerConvRef = useRef<string | undefined>(undefined);

  // Restore local thread when switching to a real saved deck
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isValidUuid(currentDeckId)) {
      setMessages([]);
      setConversationId(undefined);
      setIsLoadingHistory(false);
      return;
    }

    setIsLoadingHistory(true);
    setHistoryError(null);
    try {
      const raw = localStorage.getItem(storageKey(currentDeckId));
      if (!raw) {
        setMessages([]);
        setConversationId(undefined);
        return;
      }
      const parsed = JSON.parse(raw) as {
        messages?: Array<Message & { timestamp: string }>;
        conversationId?: string;
      };
      if (parsed.messages && Array.isArray(parsed.messages)) {
        setMessages(
          parsed.messages.map((msg) => ({
            ...msg,
            timestamp: new Date(msg.timestamp),
          })),
        );
        if (isValidUuid(parsed.conversationId)) {
          loadedServerConvRef.current = parsed.conversationId;
          setConversationId(parsed.conversationId);
          onConversationChangeRef.current?.(parsed.conversationId);
        }
      }
    } catch {
      setMessages([]);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [currentDeckId]);

  // Hydrate server messages when user selects a past conversation (or clears for a new one)
  useEffect(() => {
    if (externalConversationId === undefined) {
      if (loadedServerConvRef.current !== undefined) {
        loadedServerConvRef.current = undefined;
        setConversationId(undefined);
        setMessages([]);
        setHistoryError(null);
        if (typeof window !== "undefined" && isValidUuid(currentDeckId)) {
          try {
            localStorage.removeItem(storageKey(currentDeckId));
          } catch {
            // ignore
          }
        }
      }
      return;
    }

    if (!isValidUuid(externalConversationId)) {
      return;
    }

    setConversationId(externalConversationId);

    // Avoid redundant server fetch if we already hold this conversation in memory
    if (loadedServerConvRef.current === externalConversationId) {
      return;
    }

    let cancelled = false;
    setIsLoadingHistory(true);
    setHistoryError(null);

    getConversationMessages(externalConversationId)
      .then((serverMessages) => {
        if (cancelled) return;
        loadedServerConvRef.current = externalConversationId;
        setMessages(
          serverMessages.map((msg) => ({
            id: msg.id,
            role: msg.role,
            content: msg.content,
            timestamp: new Date(msg.timestamp),
            recommendations: msg.recommendations,
          })),
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setHistoryError(
          err instanceof Error
            ? err.message
            : "Failed to load conversation messages.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingHistory(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [externalConversationId, currentDeckId]);

  // Sync active thread to localStorage for valid saved decks only
  useEffect(() => {
    if (typeof window === "undefined" || !isValidUuid(currentDeckId)) return;
    try {
      localStorage.setItem(
        storageKey(currentDeckId),
        JSON.stringify({ messages, conversationId }),
      );
    } catch {
      // ignore quota / private mode
    }
  }, [messages, conversationId, currentDeckId]);

  const clearConversation = useCallback(() => {
    loadedServerConvRef.current = undefined;
    setMessages([]);
    setConversationId(undefined);
    setHistoryError(null);
    onConversationChangeRef.current?.(undefined);
    if (typeof window !== "undefined" && isValidUuid(currentDeckId)) {
      try {
        localStorage.removeItem(storageKey(currentDeckId));
      } catch {
        // ignore
      }
    }
  }, [currentDeckId]);

  return {
    messages,
    setMessages,
    conversationId,
    setConversationId: (id: string | undefined) => {
      loadedServerConvRef.current = id;
      setConversationId(id);
    },
    isLoadingHistory,
    historyError,
    clearConversation,
  };
}
