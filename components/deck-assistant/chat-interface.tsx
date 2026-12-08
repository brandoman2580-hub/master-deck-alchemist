"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { DeckType, DeckMode } from "@/types/types";
import { MessageList } from "./message-list";
import { useDeck } from "@/context/deck-context";
import { fingerprintDeck } from "@/lib/recommender-helpers";
import { isValidUuid } from "@/lib/utils/uuid";
import type { Card } from "@/types/card";
import type { DeckSection } from "@/types/types";
import { ChatEmptyState } from "./chat-empty-state";
import { ChatLoadingSkeleton } from "./chat-loading-skeleton";
import { ChatLoadingIndicator } from "./chat-loading-indicator";
import { ChatInputBar } from "./chat-input-bar";
import { useDeckAssistantPersistence } from "@/hooks/useDeckAssistantPersistence";
import {
  STRATEGIST_PROMPT_BUDGET,
  useDeckAssistantChat,
} from "@/hooks/useDeckAssistantChat";
import type { Message } from "./chat-interface-types";

export type { Message, Recommendation } from "./chat-interface-types";

interface ChatInterfaceProps {
  currentDeck: DeckType;
  deckFormat: DeckMode;
  conversationId?: string;
  /** Bumped by parent on New Conversation so the thread wipes cleanly. */
  threadEpoch?: number;
  onConversationChange?: (conversationId: string | undefined) => void;
  isAuthenticated?: boolean;
  isDeckEmpty?: boolean;
}

/**
 * Strategist chat interface for the Card Library Assistant panel.
 */
export function ChatInterface({
  currentDeck,
  deckFormat,
  conversationId: externalConversationId,
  threadEpoch = 0,
  onConversationChange,
  isAuthenticated = false,
  isDeckEmpty = false,
}: ChatInterfaceProps) {
  const [inputValue, setInputValue] = useState("");
  const [deckFingerprint, setDeckFingerprint] = useState<string | undefined>();
  const [priorRecommendedCardIds, setPriorRecommendedCardIds] = useState<
    number[]
  >([]);
  const [rejectedCardIds, setRejectedCardIds] = useState<number[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { saveDeck, addCardToDeck, savedDecks } = useDeck();

  const {
    messages,
    setMessages,
    conversationId,
    setConversationId,
    isLoadingHistory,
    historyError,
  } = useDeckAssistantPersistence({
    currentDeckId: currentDeck.id,
    externalConversationId,
    onConversationChange,
    threadEpoch,
  });

  const handleRecommendedCardIds = useCallback((ids: number[]) => {
    setPriorRecommendedCardIds((prev) =>
      Array.from(new Set([...prev, ...ids])).slice(-40),
    );
  }, []);

  const handleDisapprovedCards = useCallback((ids: number[]) => {
    setRejectedCardIds((prev) =>
      Array.from(new Set([...prev, ...ids])).slice(-40),
    );
  }, []);

  const {
    sendMessage,
    isLoading,
    error,
    remainingBudget,
    isUnlimited,
    resetAtIso,
    isBudgetLocked,
    isCooldownLocked,
    lockScope,
    cooldownUntilIso,
    cooldownSecondsLeft,
    cooldownMessage,
  } = useDeckAssistantChat({
    currentDeck,
    deckFormat,
    conversationId,
    isAuthenticated,
    savedDeckIds: savedDecks.map((d) => d.id),
    priorRecommendedCardIds,
    rejectedCardIds,
    onConversationChange: (id) => {
      setConversationId(id);
      onConversationChange?.(id);
    },
    onRecommendedCardIds: handleRecommendedCardIds,
    saveDeck,
  });

  // Reset per-session prior recommendation memory when switching decks
  useEffect(() => {
    setPriorRecommendedCardIds([]);
    setRejectedCardIds([]);
  }, [currentDeck.id]);

  // Generate deck fingerprint when deck changes (real UUID deck or active card list)
  useEffect(() => {
    let cancelled = false;
    const generateFingerprint = async () => {
      const hasCards =
        currentDeck.mainDeck.length > 0 ||
        currentDeck.extraDeck.length > 0 ||
        currentDeck.sideDeck.length > 0;
      if (!hasCards && !isValidUuid(currentDeck.id)) {
        return;
      }
      try {
        const fp = await fingerprintDeck(currentDeck, "novice", {});
        if (!cancelled) setDeckFingerprint(fp);
      } catch {
        // Fallback fingerprint handled in MessageList
      }
    };
    generateFingerprint();
    return () => {
      cancelled = true;
    };
  }, [currentDeck]);

  const handleAddCard = (card: Card, section: DeckSection) => {
    addCardToDeck(card, section);
  };

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const submitPrompt = async (
    userQuery: string,
    options?: {
      mode?: "auto" | "qa" | "tune_copies" | "discover_synergy" | "optimize";
      trigger?: "tune_ratios" | "find_hand_traps" | "suggest_cuts" | "custom_query";
    },
  ) => {
    if (
      !userQuery.trim() ||
      isLoading ||
      !isAuthenticated ||
      isDeckEmpty ||
      isBudgetLocked
    ) {
      return;
    }

    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: userQuery.trim(),
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputValue("");
    await sendMessage(userQuery.trim(), setMessages, options);
  };

  const handleSend = async () => {
    await submitPrompt(inputValue);
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
    if (e.key === "Escape") {
      setInputValue("");
    }
  };

  useEffect(() => {
    const handleGlobalKeyPress = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA"
      ) {
        return;
      }

      if (e.key === "/" && !isLoading && !isBudgetLocked) {
        e.preventDefault();
        const input = document.querySelector(
          'input[placeholder*="Ask Strategist"], input[placeholder*="cached prompt"], input[placeholder*="Ask about"]',
        ) as HTMLInputElement;
        input?.focus();
      }
    };

    window.addEventListener("keydown", handleGlobalKeyPress);
    return () => window.removeEventListener("keydown", handleGlobalKeyPress);
  }, [isLoading, isBudgetLocked]);

  const formatUnlockTime = (iso: string | null): string | null => {
    if (!iso) return null;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return null;
    try {
      return new Intl.DateTimeFormat(undefined, {
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      }).format(new Date(ms));
    } catch {
      return null;
    }
  };

  const quotaBadgeLabel = isCooldownLocked
    ? lockScope === "daily_cap"
      ? "Provider daily cap reached"
      : `Cooling down (${cooldownSecondsLeft}s)`
    : isUnlimited
      ? "Unlimited analyses"
      : isBudgetLocked
        ? `0/${STRATEGIST_PROMPT_BUDGET} analyses left — locked`
        : remainingBudget === 0
          ? `0/${STRATEGIST_PROMPT_BUDGET} analyses left — cached repeats only`
          : `${remainingBudget}/${STRATEGIST_PROMPT_BUDGET} analyses left`;

  const resetTimeLabel = formatUnlockTime(cooldownUntilIso ?? resetAtIso);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Remaining quota indicator (top-right, mirrors History/Info/Beta on top-left) */}
      {isAuthenticated && (
        <div
          className="flex flex-col items-end gap-1.5 px-4 pt-4 pb-1"
          aria-live="polite"
        >
          <span
            className={`font-open-sans text-xs px-2.5 py-0.5 rounded-full border ${
              !isUnlimited && (isBudgetLocked || remainingBudget === 0)
                ? "border-amber-400/40 bg-amber-500/15 text-amber-200"
                : "border-white/15 bg-white/5 text-white/75"
            }`}
            data-testid="strategist-budget-indicator"
          >
            {quotaBadgeLabel}
          </span>
          {isCooldownLocked && (
            <div
              role="alert"
              data-testid="strategist-cooldown-banner"
              className="w-full rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-left"
            >
              <p className="font-open-sans text-xs text-amber-200 leading-relaxed">
                {cooldownMessage ||
                  "Strategist is temporarily rate-limited by the AI provider."}
                {lockScope === "daily_cap" && resetTimeLabel
                  ? ` Try again around ${resetTimeLabel}.`
                  : ` Available in ${cooldownSecondsLeft}s.`}
              </p>
            </div>
          )}
          {!isCooldownLocked && !isUnlimited && isBudgetLocked && (
            <div
              role="status"
              data-testid="strategist-locked-banner"
              className="w-full rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-left"
            >
              <p className="font-open-sans text-xs text-amber-200 leading-relaxed">
                All {STRATEGIST_PROMPT_BUDGET} daily Strategist analyses are used
                {resetTimeLabel ? ` (resets around ${resetTimeLabel})` : ""}.
              </p>
            </div>
          )}
          {!isCooldownLocked &&
            !isUnlimited &&
            !isBudgetLocked &&
            remainingBudget === 0 && (
            <div
              role="status"
              data-testid="strategist-cached-only-banner"
              className="w-full rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-left"
            >
              <p className="font-open-sans text-xs text-amber-100/90 leading-relaxed">
                0/{STRATEGIST_PROMPT_BUDGET} new analyses left — cached repeats still work
                {resetTimeLabel ? `; new prompts reset around ${resetTimeLabel}.` : "."}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Message List - Scrollable */}
      <div
        className="flex-1 overflow-y-auto min-h-0 p-4 sm:p-6"
        style={{ minHeight: 0 }}
      >
        {historyError && (
          <div
            role="alert"
            className="mb-3 p-2.5 bg-red-500/10 border border-red-500/20 rounded-lg"
          >
            <p className="font-open-sans text-red-300 text-xs">{historyError}</p>
          </div>
        )}
        {isLoadingHistory ? (
          <ChatLoadingSkeleton />
        ) : messages.length === 0 ? (
          <ChatEmptyState
            isAuthenticated={isAuthenticated}
            isDeckEmpty={isDeckEmpty}
            isBudgetLocked={isBudgetLocked}
            error={error}
            onSelectPrompt={(prompt, options) => {
              void submitPrompt(prompt, options);
            }}
          />
        ) : (
          <>
            <MessageList
              messages={messages}
              onAddCard={handleAddCard}
              deckFingerprint={deckFingerprint}
              conversationId={conversationId}
              onFeedbackDisapproved={handleDisapprovedCards}
            />
            {isLoading && <ChatLoadingIndicator />}
            {error && (
              <div
                role="alert"
                className="mt-2 p-2.5 bg-red-500/10 border border-red-500/20 rounded-lg"
              >
                <p className="font-open-sans text-red-300 text-xs">{error}</p>
              </div>
            )}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Input Bar - Fixed at bottom */}
      <ChatInputBar
        inputValue={inputValue}
        isLoading={isLoading}
        isAuthenticated={isAuthenticated}
        isDeckEmpty={isDeckEmpty}
        isBudgetLocked={isBudgetLocked}
        isUnlimited={isUnlimited}
        remainingBudget={remainingBudget}
        cooldownSecondsLeft={cooldownSecondsLeft}
        onInputChange={(e) => setInputValue(e.target.value)}
        onInputClear={() => setInputValue("")}
        onKeyPress={handleKeyPress}
        onSend={handleSend}
      />
    </div>
  );
}
