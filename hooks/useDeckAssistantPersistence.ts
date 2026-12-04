import { useState, useEffect, useRef, useCallback } from "react";
import { getConversationMessages } from "@/lib/api/deckAssistant";
import { isValidUuid } from "@/lib/utils/uuid";
import type { Message } from "@/components/deck-assistant/chat-interface-types";

interface UseDeckAssistantPersistenceOptions {
  currentDeckId: string | undefined;
  externalConversationId?: string;
  onConversationChange?: (conversationId: string | undefined) => void;
  /** Incremented by parent on "New Conversation" to force a clean thread. */
  threadEpoch?: number;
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
 * - New Conversation / close must wipe the in-memory thread and localStorage so
 *   the previous conversation never piles into the next one (T-19).
 */
export function useDeckAssistantPersistence({
  currentDeckId,
  externalConversationId,
  onConversationChange,
  threadEpoch = 0,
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
  const skipPersistRef = useRef(false);
  const prevExternalRef = useRef<string | undefined>(externalConversationId);
  const prevEpochRef = useRef(threadEpoch);

  const wipeLocalThread = useCallback(() => {
    skipPersistRef.current = true;
    loadedServerConvRef.current = undefined;
    setMessages([]);
    setConversationId(undefined);
    setHistoryError(null);
    if (typeof window !== "undefined" && isValidUuid(currentDeckId)) {
      try {
        localStorage.removeItem(storageKey(currentDeckId));
      } catch {
        // ignore
      }
    }
  }, [currentDeckId]);

  // Restore local thread when switching to a real saved deck
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isValidUuid(currentDeckId)) {
      wipeLocalThread();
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
  }, [currentDeckId, wipeLocalThread]);

  // Explicit New Conversation / close: parent bumps threadEpoch
  useEffect(() => {
    if (threadEpoch === prevEpochRef.current) return;
    prevEpochRef.current = threadEpoch;
    if (threadEpoch > 0) {
      wipeLocalThread();
      onConversationChangeRef.current?.(undefined);
    }
  }, [threadEpoch, wipeLocalThread]);

  // Hydrate server messages when user selects a past conversation (or clears for a new one)
  useEffect(() => {
    const prevExternal = prevExternalRef.current;
    prevExternalRef.current = externalConversationId;

    // Transition from an active conversation → undefined means "New Conversation"
    if (
      externalConversationId === undefined &&
      prevExternal !== undefined &&
      isValidUuid(prevExternal)
    ) {
      wipeLocalThread();
      return;
    }

    if (externalConversationId === undefined) {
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
    skipPersistRef.current = true;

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
        skipPersistRef.current = false;
      })
      .catch((err) => {
        if (cancelled) return;
        setHistoryError(
          err instanceof Error
            ? err.message
            : "Failed to load conversation messages.",
        );
        skipPersistRef.current = false;
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingHistory(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [externalConversationId, currentDeckId, wipeLocalThread]);

  // Sync active thread to localStorage for valid saved decks only
  useEffect(() => {
    if (typeof window === "undefined" || !isValidUuid(currentDeckId)) return;
    if (skipPersistRef.current) {
      // Allow persistence again once the thread is intentionally empty after a wipe
      if (messages.length === 0 && !conversationId) {
        skipPersistRef.current = false;
      }
      return;
    }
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
    wipeLocalThread();
    onConversationChangeRef.current?.(undefined);
  }, [wipeLocalThread]);

  return {
    messages,
    setMessages,
    conversationId,
    setConversationId: (id: string | undefined) => {
      loadedServerConvRef.current = id;
      setConversationId(id);
      skipPersistRef.current = false;
    },
    isLoadingHistory,
    historyError,
    clearConversation,
  };
}
