import { useState, useEffect, useRef, useCallback } from "react";
import type { Message } from "@/components/deck-assistant/chat-interface-types";

interface UseDeckAssistantPersistenceOptions {
  currentDeckId: string | undefined;
  externalConversationId?: string;
  onConversationChange?: (conversationId: string | undefined) => void;
}

function storageKey(deckId: string | undefined): string {
  return `deck-assistant-conversation-${deckId || "temp"}`;
}

/**
 * Local-thread persistence for the v1 Card Library Assistant panel.
 * Strategist Workshop persistence remains in `useConversationPersistence`.
 */
export function useDeckAssistantPersistence({
  currentDeckId,
  externalConversationId,
  onConversationChange,
}: UseDeckAssistantPersistenceOptions) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>(
    externalConversationId,
  );
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const onConversationChangeRef = useRef(onConversationChange);
  onConversationChangeRef.current = onConversationChange;

  useEffect(() => {
    if (externalConversationId !== undefined) {
      setConversationId(externalConversationId);
    }
  }, [externalConversationId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsLoadingHistory(true);
    try {
      const raw = localStorage.getItem(storageKey(currentDeckId));
      if (!raw) {
        setMessages([]);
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
        if (parsed.conversationId) {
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

  useEffect(() => {
    if (typeof window === "undefined") return;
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
    setMessages([]);
    setConversationId(undefined);
    onConversationChangeRef.current?.(undefined);
    if (typeof window !== "undefined") {
      localStorage.removeItem(storageKey(currentDeckId));
    }
  }, [currentDeckId]);

  return {
    messages,
    setMessages,
    conversationId,
    setConversationId,
    isLoadingHistory,
    clearConversation,
  };
}
