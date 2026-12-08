import { useEffect, useState } from "react";
import {
  getStrategistBudgetStatus,
  sendChatMessage,
  StrategistApiError,
  type AssistantMode,
  type DeckAssistantChatResponse,
  type StrategistLockScope,
  type StrategistTrigger,
} from "@/lib/api/deckAssistant";
import { buildLiveDeckSnapshot } from "@/lib/engine/deck-snapshot";
import { isValidUuid } from "@/lib/utils/uuid";
import { useLiveDeckStore } from "@/store/liveDeckStore";
import type { DeckMode, DeckType } from "@/types/types";
import type { Message } from "@/components/deck-assistant/chat-interface-types";

export const STRATEGIST_PROMPT_BUDGET = 5;
export const STRATEGIST_BUDGET_STORAGE_KEY = "mda_strategist_budget_state";
export const STRATEGIST_COOLDOWN_STORAGE_KEY = "mda_strategist_cooldown_until";

export interface SendMessageOptions {
  mode?: AssistantMode;
  trigger?: StrategistTrigger;
}

interface UseDeckAssistantChatOptions {
  currentDeck: DeckType;
  deckFormat: DeckMode;
  conversationId: string | undefined;
  isAuthenticated?: boolean;
  savedDeckIds?: string[];
  priorRecommendedCardIds?: number[];
  rejectedCardIds?: number[];
  onConversationChange?: (conversationId: string | undefined) => void;
  onRecommendedCardIds?: (cardIds: number[]) => void;
  saveDeck: () => Promise<string | null | void>;
}

interface StoredBudgetState {
  remainingBudget: number;
  resetAtIso: string | null;
  refusedLocked?: boolean;
  unlimited?: boolean;
}

interface StoredCooldownState {
  availableAtIso: string;
  lockScope: StrategistLockScope;
  message: string;
}

function readStoredBudget(): StoredBudgetState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STRATEGIST_BUDGET_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredBudgetState>;
    if (typeof parsed.remainingBudget !== "number") return null;
    if (
      parsed.resetAtIso &&
      Number.isFinite(Date.parse(parsed.resetAtIso)) &&
      Date.now() >= Date.parse(parsed.resetAtIso)
    ) {
      localStorage.removeItem(STRATEGIST_BUDGET_STORAGE_KEY);
      return null;
    }
    return {
      remainingBudget: Math.max(0, Math.min(STRATEGIST_PROMPT_BUDGET, parsed.remainingBudget)),
      resetAtIso: typeof parsed.resetAtIso === "string" ? parsed.resetAtIso : null,
      refusedLocked: Boolean(parsed.refusedLocked),
      unlimited: Boolean(parsed.unlimited),
    };
  } catch {
    return null;
  }
}

function writeStoredBudget(state: StoredBudgetState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STRATEGIST_BUDGET_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function readStoredCooldown(): StoredCooldownState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STRATEGIST_COOLDOWN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCooldownState>;
    if (
      typeof parsed.availableAtIso !== "string" ||
      !Number.isFinite(Date.parse(parsed.availableAtIso)) ||
      Date.now() >= Date.parse(parsed.availableAtIso)
    ) {
      localStorage.removeItem(STRATEGIST_COOLDOWN_STORAGE_KEY);
      return null;
    }
    return {
      availableAtIso: parsed.availableAtIso,
      lockScope: parsed.lockScope === "daily_cap" ? "daily_cap" : "cooldown",
      message:
        typeof parsed.message === "string" && parsed.message
          ? parsed.message
          : "Strategist is temporarily rate-limited. Try again shortly.",
    };
  } catch {
    return null;
  }
}

function writeStoredCooldown(state: StoredCooldownState | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!state) {
      localStorage.removeItem(STRATEGIST_COOLDOWN_STORAGE_KEY);
    } else {
      localStorage.setItem(STRATEGIST_COOLDOWN_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Strategist chat hook for the Card Library Assistant panel (`deck-assistant`).
 * - Sends the live Workshop deck snapshot every turn with explicit pill mode/trigger.
 * - Checks server-side remaining budget on mount so quota persists across reloads.
 * - At 0/5 remaining, keeps the composer open for cached repeats and locks only
 *   when an uncached call is refused (429 `budget_exhausted`) or when Groq returns
 *   a 429 cooldown/daily cap (`groq_rate_limited`), never retrying HTTP 429.
 * - Resolves unsaved decks using the saved deck ID returned by `saveDeck()` (or the
 *   live store) rather than a stale render closure.
 */
export function useDeckAssistantChat({
  currentDeck,
  deckFormat,
  conversationId,
  isAuthenticated = true,
  savedDeckIds,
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
  const [isUnlimited, setIsUnlimited] = useState(false);
  const [resetAtIso, setResetAtIso] = useState<string | null>(null);
  const [isBudgetLocked, setIsBudgetLocked] = useState(false);
  const [lockScope, setLockScope] = useState<StrategistLockScope | null>(null);
  const [cooldownUntilIso, setCooldownUntilIso] = useState<string | null>(null);
  const [cooldownMessage, setCooldownMessage] = useState<string | null>(null);
  const [cooldownSecondsLeft, setCooldownSecondsLeft] = useState<number>(0);
  const [lastCacheHit, setLastCacheHit] = useState(false);

  // Hydrate persisted quota/cooldown on mount and sync with server-side budget_status
  useEffect(() => {
    if (!isAuthenticated) {
      setRemainingBudget(STRATEGIST_PROMPT_BUDGET);
      setIsUnlimited(false);
      setIsBudgetLocked(false);
      setResetAtIso(null);
      setCooldownUntilIso(null);
      setCooldownMessage(null);
      setCooldownSecondsLeft(0);
      setLockScope(null);
      return;
    }

    const storedBudget = readStoredBudget();
    if (storedBudget) {
      if (storedBudget.unlimited) {
        setIsUnlimited(true);
        setRemainingBudget(STRATEGIST_PROMPT_BUDGET);
        setResetAtIso(null);
        setIsBudgetLocked(false);
      } else {
        setIsUnlimited(false);
        setRemainingBudget(storedBudget.remainingBudget);
        setResetAtIso(storedBudget.resetAtIso);
        if (storedBudget.remainingBudget === 0 && storedBudget.refusedLocked) {
          setIsBudgetLocked(true);
          setLockScope("daily_cap");
        }
      }
    }

    const storedCooldown = readStoredCooldown();
    if (storedCooldown) {
      setCooldownUntilIso(storedCooldown.availableAtIso);
      setLockScope(storedCooldown.lockScope);
      setCooldownMessage(storedCooldown.message);
      setCooldownSecondsLeft(
        Math.max(1, Math.ceil((Date.parse(storedCooldown.availableAtIso) - Date.now()) / 1000)),
      );
    }

    let cancelled = false;
    getStrategistBudgetStatus()
      .then((status) => {
        if (cancelled || !status) return;
        if (status.unlimited) {
          setIsUnlimited(true);
          setRemainingBudget(status.remainingBudget);
          setResetAtIso(null);
          setIsBudgetLocked(false);
          if (!readStoredCooldown()) {
            setLockScope(null);
          }
          writeStoredBudget({
            remainingBudget: status.remainingBudget,
            resetAtIso: null,
            refusedLocked: false,
            unlimited: true,
          });
          return;
        }
        setIsUnlimited(false);
        setRemainingBudget(status.remainingBudget);
        setResetAtIso(status.resetAtIso);
        const keepRefusedLock =
          status.remainingBudget === 0 && Boolean(readStoredBudget()?.refusedLocked);
        setIsBudgetLocked(keepRefusedLock);
        if (!keepRefusedLock && !readStoredCooldown()) {
          setLockScope(null);
        }
        writeStoredBudget({
          remainingBudget: status.remainingBudget,
          resetAtIso: status.resetAtIso,
          refusedLocked: keepRefusedLock,
          unlimited: false,
        });
      })
      .catch(() => {
        // Keep stored/default budget on transient network failure
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // Re-check the server once the rolling 24h window frees a slot, so an open tab unlocks.
  useEffect(() => {
    if (!isAuthenticated || isUnlimited || !isBudgetLocked || !resetAtIso) return;
    const resetMs = Date.parse(resetAtIso);
    if (!Number.isFinite(resetMs)) return;
    // setTimeout overflows past ~24.8 days; the window is 24h so clamp defensively.
    const delayMs = Math.min(Math.max(0, resetMs - Date.now()) + 1000, 2_147_000_000);
    let cancelled = false;
    const id = window.setTimeout(() => {
      getStrategistBudgetStatus()
        .then((status) => {
          if (cancelled || !status) return;
          if (status.unlimited) {
            setIsUnlimited(true);
            setRemainingBudget(status.remainingBudget);
            setResetAtIso(null);
            setIsBudgetLocked(false);
            setLockScope(null);
            writeStoredBudget({
              remainingBudget: status.remainingBudget,
              resetAtIso: null,
              refusedLocked: false,
              unlimited: true,
            });
            return;
          }
          setIsUnlimited(false);
          setRemainingBudget(status.remainingBudget);
          setResetAtIso(status.resetAtIso);
          if (status.remainingBudget > 0) {
            setIsBudgetLocked(false);
            setLockScope(null);
          }
          writeStoredBudget({
            remainingBudget: status.remainingBudget,
            resetAtIso: status.resetAtIso,
            refusedLocked: status.remainingBudget === 0,
            unlimited: false,
          });
        })
        .catch(() => {
          // Next reload or send re-checks the budget
        });
    }, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [isAuthenticated, isUnlimited, isBudgetLocked, resetAtIso]);

  // Live countdown ticker for upstream Groq cooldown/daily_cap
  useEffect(() => {
    if (!cooldownUntilIso) {
      setCooldownSecondsLeft(0);
      return;
    }
    const targetMs = Date.parse(cooldownUntilIso);
    if (!Number.isFinite(targetMs)) {
      setCooldownUntilIso(null);
      setCooldownSecondsLeft(0);
      return;
    }

    const tick = () => {
      const diff = Math.ceil((targetMs - Date.now()) / 1000);
      if (diff <= 0) {
        setCooldownUntilIso(null);
        setCooldownMessage(null);
        setCooldownSecondsLeft(0);
        writeStoredCooldown(null);
        if (!isBudgetLocked) {
          setLockScope(null);
        }
      } else {
        setCooldownSecondsLeft(diff);
      }
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [cooldownUntilIso, isBudgetLocked]);

  const isCooldownLocked = cooldownSecondsLeft > 0;
  const isInputLocked = (!isUnlimited && isBudgetLocked) || isCooldownLocked;

  const sendMessageWithRetry = async (
    deckId: string,
    userQuery: string,
    convId: string | undefined,
    options: SendMessageOptions | undefined,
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
          mode: options?.mode ?? "auto",
          trigger: options?.trigger ?? "custom_query",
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
            err.code === "budget_exhausted" ||
            err.code === "groq_rate_limited")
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
    options?: SendMessageOptions,
  ): Promise<void> => {
    if (isInputLocked) {
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      let deckId = currentDeck.id || "";
      const needsAutoSave =
        !isValidUuid(deckId) ||
        (Array.isArray(savedDeckIds) && !savedDeckIds.includes(deckId));

      if (needsAutoSave) {
        const savedId = await saveDeck();
        if (savedId === null) {
          throw new Error(
            'Rename and save your deck (from "New Deck") before asking Strategist for advice.',
          );
        }
        const storeId = useLiveDeckStore.getState().currentDeck?.id || "";
        deckId =
          (typeof savedId === "string" && isValidUuid(savedId) ? savedId : "") ||
          (isValidUuid(storeId) ? storeId : "") ||
          currentDeck.id ||
          "";

        if (!isValidUuid(deckId)) {
          throw new Error(
            'Rename and save your deck (from "New Deck") before asking Strategist for advice.',
          );
        }
      }

      // Mint a fresh conversation id when starting a new thread so the Edge
      // Function creates a new chatbot_conversations row (never reuses latest).
      // Requires unique_deck_conversation (deck_id, user_id) to be dropped.
      let activeConversationId = isValidUuid(conversationId)
        ? conversationId
        : undefined;
      if (!activeConversationId) {
        activeConversationId =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
                const r = (Math.random() * 16) | 0;
                const v = c === "x" ? r : (r & 0x3) | 0x8;
                return v.toString(16);
              });
        // Bind the mint immediately so a concurrent History/local restore cannot
        // reattach the previous deck thread before the response lands.
        onConversationChange?.(activeConversationId);
      }

      const response = await sendMessageWithRetry(
        deckId,
        userQuery,
        activeConversationId,
        options,
        3,
      );

      if (response.conversation_id) {
        onConversationChange?.(response.conversation_id);
      }

      if (response.unlimited) {
        const nextBudget =
          typeof response.remaining_budget === "number"
            ? response.remaining_budget
            : STRATEGIST_PROMPT_BUDGET;
        setIsUnlimited(true);
        setRemainingBudget(nextBudget);
        setResetAtIso(null);
        setIsBudgetLocked(false);
        writeStoredBudget({
          remainingBudget: nextBudget,
          resetAtIso: null,
          refusedLocked: false,
          unlimited: true,
        });
      } else if (typeof response.remaining_budget === "number") {
        if (response.unlimited === false) {
          setIsUnlimited(false);
        }
        setRemainingBudget(response.remaining_budget);
        // At 0/5 remaining after a successful call, keep input open for cached repeats.
        // Lock only when an uncached request is actually refused with HTTP 429.
        if (response.remaining_budget > 0) {
          setIsBudgetLocked(false);
        }
        writeStoredBudget({
          remainingBudget: response.remaining_budget,
          resetAtIso,
          refusedLocked: false,
          unlimited: false,
        });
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
        cardId: Number(rec.cardId) || 0,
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
      if (err instanceof StrategistApiError) {
        if (err.code === "groq_rate_limited") {
          const scope: StrategistLockScope = err.lockScope ?? "cooldown";
          const fallbackIso = new Date(
            Date.now() + (err.retryAfterSeconds ?? 60) * 1000,
          ).toISOString();
          const untilIso = err.availableAtIso ?? fallbackIso;
          setLockScope(scope);
          setCooldownUntilIso(untilIso);
          setCooldownMessage(err.message);
          writeStoredCooldown({
            availableAtIso: untilIso,
            lockScope: scope,
            message: err.message,
          });
        } else if (
          err.status === 429 ||
          err.code === "budget_exhausted" ||
          err.remainingBudget === 0
        ) {
          setIsUnlimited(false);
          setRemainingBudget(0);
          setIsBudgetLocked(true);
          setLockScope("daily_cap");
          const nextReset = err.availableAtIso ?? resetAtIso;
          setResetAtIso(nextReset ?? null);
          writeStoredBudget({
            remainingBudget: 0,
            resetAtIso: nextReset ?? null,
            refusedLocked: true,
            unlimited: false,
          });
        }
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
          isError: true,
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
    isUnlimited,
    resetAtIso,
    isBudgetLocked: isInputLocked,
    isRefusalLocked: !isUnlimited && isBudgetLocked,
    isCooldownLocked,
    lockScope,
    cooldownUntilIso,
    cooldownSecondsLeft,
    cooldownMessage,
    lastCacheHit,
  };
}
