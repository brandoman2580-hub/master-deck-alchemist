import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { renderHook, act } from "@testing-library/react";
import { readFileSync } from "fs";
import { join } from "path";
import { getConversationHistory, StrategistApiError } from "@/lib/api/strategist";
import { submitTelemetryFeedback } from "@/lib/api/recommendationFeedback";
import { useDeckAssistantChat } from "@/hooks/useDeckAssistantChat";
import { useDeckAssistantPersistence } from "@/hooks/useDeckAssistantPersistence";
import { MessageList } from "@/components/deck-assistant/message-list";
import { StrategistCtaChips } from "@/components/deck-assistant/strategist-cta-chips";
import type { DeckType } from "@/types/types";

const mockSendChatMessage = jest.fn();
const mockGetConversationMessages = jest.fn();
const mockGetStrategistBudgetStatus = jest.fn();
const mockSupabaseFrom = jest.fn();

jest.mock("@/lib/api/deckAssistant", () => {
  const actual = jest.requireActual("@/lib/api/strategist");
  return {
    ...actual,
    sendChatMessage: (...args: unknown[]) => mockSendChatMessage(...args),
    getConversationMessages: (...args: unknown[]) =>
      mockGetConversationMessages(...args),
    getStrategistBudgetStatus: (...args: unknown[]) =>
      mockGetStrategistBudgetStatus(...args),
  };
});

jest.mock("@/utils/supabase/client", () => ({
  getAccessToken: jest.fn().mockResolvedValue("mock-jwt-token"),
  createClient: jest.fn(() => ({
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
  })),
}));

jest.mock("@/lib/supabaseClient", () => ({
  getAccessToken: jest.fn().mockResolvedValue("mock-jwt-token"),
}));

const LIVE_DECK: DeckType = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  name: "Blue-Eyes Live",
  mainDeck: [
    { id: 89631139, name: "Blue-Eyes White Dragon" } as DeckType["mainDeck"][number],
    { id: 89631139, name: "Blue-Eyes White Dragon" } as DeckType["mainDeck"][number],
  ],
  extraDeck: [
    { id: 11443677, name: "Blue-Eyes Ultimate Spirit Dragon" } as DeckType["extraDeck"][number],
  ],
  sideDeck: [],
} as DeckType;

describe("PR5b Strategist client, history, feedback, budget lock, and typography", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockGetStrategistBudgetStatus.mockResolvedValue({
      remainingBudget: 5,
      limit: 5,
      resetAtIso: null,
    });
  });

  it("guards getConversationHistory against non-UUID mount-gate placeholder deck IDs", async () => {
    const resPlaceholder = await getConversationHistory(
      "ssr-live-deck-placeholder",
    );
    const resTemp = await getConversationHistory("temp");
    expect(resPlaceholder).toEqual([]);
    expect(resTemp).toEqual([]);
    expect(mockSupabaseFrom).not.toHaveBeenCalled();
  });

  it("hydrates remaining budget from the server on mount so quota survives reloads", async () => {
    mockGetStrategistBudgetStatus.mockResolvedValueOnce({
      remainingBudget: 2,
      limit: 5,
      resetAtIso: "2026-12-03T12:00:00.000Z",
    });

    const { result } = renderHook(() =>
      useDeckAssistantChat({
        currentDeck: LIVE_DECK,
        deckFormat: "Master Duel",
        conversationId: undefined,
        isAuthenticated: true,
        saveDeck: jest.fn().mockResolvedValue(LIVE_DECK.id),
      }),
    );

    await waitFor(() => {
      expect(result.current.remainingBudget).toBe(2);
    });
    expect(mockGetStrategistBudgetStatus).toHaveBeenCalledTimes(1);
    expect(result.current.isBudgetLocked).toBe(false);
    expect(result.current.resetAtIso).toBe("2026-12-03T12:00:00.000Z");
  });

  it("keeps composer open at 0/5 for cached repeats and locks only when an uncached call is refused with 429", async () => {
    mockSendChatMessage.mockResolvedValueOnce({
      type: "coach",
      answer: "You run 2 copies of Blue-Eyes White Dragon.",
      conversation_id: "660e8400-e29b-41d4-a716-446655440001",
      remaining_budget: 0,
      cache_hit: false,
    });

    const setMessages = jest.fn();
    const { result } = renderHook(() =>
      useDeckAssistantChat({
        currentDeck: LIVE_DECK,
        deckFormat: "Master Duel",
        conversationId: undefined,
        saveDeck: jest.fn().mockResolvedValue(undefined),
      }),
    );

    await act(async () => {
      await result.current.sendMessage("How many BEWD?", setMessages);
    });

    expect(mockSendChatMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        deckId: LIVE_DECK.id,
        format: "MASTER_DUEL",
        mode: "auto",
        trigger: "custom_query",
        deckSnapshot: {
          main: [{ id: 89631139, count: 2 }],
          extra: [{ id: 11443677, count: 1 }],
          side: [],
        },
      }),
    );
    // 5th call succeeded -> 0/5 remaining, composer stays OPEN for cached repeats
    expect(result.current.remainingBudget).toBe(0);
    expect(result.current.isBudgetLocked).toBe(false);

    // 6th uncached call returns 429 -> must NOT retry and must immediately lock
    mockSendChatMessage.mockRejectedValueOnce(
      new StrategistApiError("Budget exhausted", {
        status: 429,
        code: "budget_exhausted",
        remainingBudget: 0,
        lockScope: "daily_cap",
        availableAtIso: "2026-12-03T12:00:00.000Z",
      }),
    );

    await act(async () => {
      await result.current.sendMessage("Brand new uncached prompt", setMessages);
    });

    expect(mockSendChatMessage).toHaveBeenCalledTimes(2);
    expect(result.current.remainingBudget).toBe(0);
    expect(result.current.isBudgetLocked).toBe(true);
  });

  it("re-checks the server when the rolling 24h window frees a slot and unlocks an open tab", async () => {
    jest.useFakeTimers();
    try {
      const resetIso = new Date(Date.now() + 60_000).toISOString();
      localStorage.setItem(
        "mda_strategist_budget_state",
        JSON.stringify({ remainingBudget: 0, resetAtIso: resetIso, refusedLocked: true }),
      );
      mockGetStrategistBudgetStatus
        .mockResolvedValueOnce({ remainingBudget: 0, limit: 5, resetAtIso: resetIso })
        .mockResolvedValueOnce({ remainingBudget: 1, limit: 5, resetAtIso: null });

      const { result } = renderHook(() =>
        useDeckAssistantChat({
          currentDeck: LIVE_DECK,
          deckFormat: "Master Duel",
          conversationId: undefined,
          isAuthenticated: true,
          saveDeck: jest.fn().mockResolvedValue(LIVE_DECK.id),
        }),
      );

      // Reload while refused: the lock survives because the server still reports 0/5.
      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.isRefusalLocked).toBe(true);
      expect(mockGetStrategistBudgetStatus).toHaveBeenCalledTimes(1);

      await act(async () => {
        jest.advanceTimersByTime(61_000);
        await Promise.resolve();
      });

      expect(mockGetStrategistBudgetStatus).toHaveBeenCalledTimes(2);
      expect(result.current.remainingBudget).toBe(1);
      expect(result.current.isBudgetLocked).toBe(false);
      expect(result.current.lockScope).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("drops a stale refused lock on reload when the server reports budget available", async () => {
    localStorage.setItem(
      "mda_strategist_budget_state",
      JSON.stringify({ remainingBudget: 0, resetAtIso: null, refusedLocked: true }),
    );
    mockGetStrategistBudgetStatus.mockResolvedValueOnce({
      remainingBudget: 5,
      limit: 5,
      resetAtIso: null,
    });

    const { result } = renderHook(() =>
      useDeckAssistantChat({
        currentDeck: LIVE_DECK,
        deckFormat: "Master Duel",
        conversationId: undefined,
        isAuthenticated: true,
        saveDeck: jest.fn().mockResolvedValue(LIVE_DECK.id),
      }),
    );

    await waitFor(() => {
      expect(result.current.remainingBudget).toBe(5);
    });
    expect(result.current.isBudgetLocked).toBe(false);
    expect(result.current.lockScope).toBeNull();
  });

  it("handles Groq upstream 429 as a structured cooldown without retrying", async () => {
    const untilIso = new Date(Date.now() + 45_000).toISOString();
    mockSendChatMessage.mockRejectedValueOnce(
      new StrategistApiError("Strategist is temporarily rate-limited.", {
        status: 429,
        code: "groq_rate_limited",
        lockScope: "cooldown",
        retryAfterSeconds: 45,
        availableAtIso: untilIso,
      }),
    );

    const setMessages = jest.fn();
    const { result } = renderHook(() =>
      useDeckAssistantChat({
        currentDeck: LIVE_DECK,
        deckFormat: "Master Duel",
        conversationId: undefined,
        saveDeck: jest.fn().mockResolvedValue(LIVE_DECK.id),
      }),
    );

    await act(async () => {
      await result.current.sendMessage("Suggest cuts", setMessages);
    });

    // Must never retry HTTP 429
    expect(mockSendChatMessage).toHaveBeenCalledTimes(1);
    expect(result.current.isCooldownLocked).toBe(true);
    expect(result.current.isBudgetLocked).toBe(true);
    expect(result.current.lockScope).toBe("cooldown");
    expect(result.current.cooldownSecondsLeft).toBeGreaterThan(0);
  });

  it("auto-saves an unsaved deck and uses the returned UUID instead of a stale closure", async () => {
    const savedUuid = "880e8400-e29b-41d4-a716-446655440099";
    const unsavedDeck: DeckType = {
      ...LIVE_DECK,
      id: "",
    };
    const saveDeckMock = jest.fn().mockResolvedValueOnce(savedUuid);

    mockSendChatMessage.mockResolvedValueOnce({
      type: "coach",
      answer: "Your Blue-Eyes deck looks solid.",
      conversation_id: "660e8400-e29b-41d4-a716-446655440001",
      remaining_budget: 4,
      cache_hit: false,
    });

    const setMessages = jest.fn();
    const { result } = renderHook(() =>
      useDeckAssistantChat({
        currentDeck: unsavedDeck,
        deckFormat: "TCG",
        conversationId: undefined,
        saveDeck: saveDeckMock,
      }),
    );

    await act(async () => {
      await result.current.sendMessage("Review my deck", setMessages);
    });

    expect(saveDeckMock).toHaveBeenCalledTimes(1);
    expect(mockSendChatMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        deckId: savedUuid,
        format: "TCG",
      }),
    );
  });

  it("emits explicit mode and trigger from one-click CTA chips so routing needs zero extra LLM calls", () => {
    const onSelect = jest.fn();
    render(<StrategistCtaChips onSelect={onSelect} />);

    fireEvent.click(screen.getByRole("button", { name: "Tune ratios" }));
    expect(onSelect).toHaveBeenLastCalledWith(
      expect.stringContaining("ratios"),
      { mode: "tune_copies", trigger: "tune_ratios" },
    );

    fireEvent.click(screen.getByRole("button", { name: "Find hand traps" }));
    expect(onSelect).toHaveBeenLastCalledWith(
      expect.stringContaining("hand traps"),
      { mode: "discover_synergy", trigger: "find_hand_traps" },
    );

    fireEvent.click(screen.getByRole("button", { name: "Suggest cuts" }));
    expect(onSelect).toHaveBeenLastCalledWith(
      expect.stringContaining("cut"),
      { mode: "tune_copies", trigger: "suggest_cuts" },
    );
  });

  it("loads server messages when selecting a saved conversation from History", async () => {
    const convUuid = "770e8400-e29b-41d4-a716-446655440002";
    mockGetConversationMessages.mockResolvedValueOnce([
      {
        id: "m1",
        role: "user",
        content: "How many Blue-Eyes White Dragon?",
        sequence_number: 1,
        timestamp: "2026-12-01T10:00:00.000Z",
      },
      {
        id: "m2",
        role: "assistant",
        content: "You run 2 copies of Blue-Eyes White Dragon.",
        sequence_number: 2,
        timestamp: "2026-12-01T10:00:02.000Z",
      },
    ]);

    const { result } = renderHook(() =>
      useDeckAssistantPersistence({
        currentDeckId: LIVE_DECK.id,
        externalConversationId: convUuid,
      }),
    );

    await waitFor(() => {
      expect(result.current.messages).toHaveLength(2);
    });
    expect(mockGetConversationMessages).toHaveBeenCalledWith(convUuid);
    expect(result.current.messages[1]?.content).toContain(
      "2 copies of Blue-Eyes White Dragon",
    );
  });

  it("New Conversation / close wipes the prior thread so it does not pile into the next (T-19)", async () => {
    const convUuid = "770e8400-e29b-41d4-a716-446655440002";
    mockGetConversationMessages.mockResolvedValueOnce([
      {
        id: "m1",
        role: "user",
        content: "First conversation prompt",
        sequence_number: 1,
        timestamp: "2026-12-01T10:00:00.000Z",
      },
      {
        id: "m2",
        role: "assistant",
        content: "First conversation answer",
        sequence_number: 2,
        timestamp: "2026-12-01T10:00:02.000Z",
      },
    ]);

    const { result, rerender } = renderHook(
      ({ externalId, epoch }: { externalId?: string; epoch: number }) =>
        useDeckAssistantPersistence({
          currentDeckId: LIVE_DECK.id,
          externalConversationId: externalId,
          threadEpoch: epoch,
        }),
      { initialProps: { externalId: convUuid as string | undefined, epoch: 0 } },
    );

    await waitFor(() => {
      expect(result.current.messages).toHaveLength(2);
    });

    // Simulate History → New Conversation: clear id + bump epoch
    rerender({ externalId: undefined, epoch: 1 });

    await waitFor(() => {
      expect(result.current.messages).toHaveLength(0);
      expect(result.current.conversationId).toBeUndefined();
    });
    expect(
      localStorage.getItem(`deck-assistant-conversation-${LIVE_DECK.id}`),
    ).toBeNull();
  });

  it("mints a fresh conversation UUID after New Conversation instead of reusing the prior thread (T-19)", async () => {
    const priorConv = "770e8400-e29b-41d4-a716-446655440002";
    const mintedConv = "880e8400-e29b-41d4-a716-446655440003";
    const onConversationChange = jest.fn();
    const uuidSpy = jest
      .spyOn(globalThis.crypto, "randomUUID")
      .mockReturnValue(mintedConv);

    mockSendChatMessage.mockResolvedValueOnce({
      type: "coach",
      answer: "Your Extra Deck has 15 cards.",
      conversation_id: mintedConv,
      remaining_budget: 4,
      cache_hit: false,
    });

    try {
      const setMessages = jest.fn();
      const { result } = renderHook(() =>
        useDeckAssistantChat({
          currentDeck: LIVE_DECK,
          deckFormat: "Master Duel",
          conversationId: undefined,
          isAuthenticated: true,
          onConversationChange,
          saveDeck: jest.fn().mockResolvedValue(LIVE_DECK.id),
        }),
      );

      await act(async () => {
        await result.current.sendMessage(
          "How many Extra Deck cards do I have?",
          setMessages,
        );
      });

      expect(mockSendChatMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: mintedConv,
        }),
      );
      expect(onConversationChange).toHaveBeenCalledWith(mintedConv);
      const sentIds = mockSendChatMessage.mock.calls.map(
        (call) => (call[0] as { conversationId?: string }).conversationId,
      );
      expect(sentIds).not.toContain(priorConv);
      expect(sentIds).toContain(mintedConv);
    } finally {
      uuidSpy.mockRestore();
    }
  });

  it("posts telemetry feedback to the recommendation-feedback Edge Function with Bearer auth", async () => {
    const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const origFetch = global.fetch;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    const mockFetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        telemetry_id: "tel-1",
        message: "Telemetry recorded successfully.",
      }),
    } as Response);
    global.fetch = mockFetch as unknown as typeof fetch;

    try {
      const res = await submitTelemetryFeedback({
        deckFingerprint: "fp-123",
        suggestionId: "deck-assistant-m1",
        accepted: true,
      });
      expect(res.success).toBe(true);
      expect(mockFetch).toHaveBeenCalledWith(
        "https://example.supabase.co/functions/v1/recommendation-feedback",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            Authorization: "Bearer mock-jwt-token",
            "Content-Type": "application/json",
          }),
        }),
      );
    } finally {
      global.fetch = origFetch;
      process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
    }
  });

  it("renders thumbs on short assistant replies, hides them on error notices, and shows visible feedback status", async () => {
    const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const origFetch = global.fetch;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    const mockFetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, message: "ok" }),
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: "Database unavailable" }),
      } as Response);
    global.fetch = mockFetch as unknown as typeof fetch;

    try {
      render(
        <MessageList
          conversationId="770e8400-e29b-41d4-a716-446655440002"
          messages={[
            {
              id: "short-msg",
              role: "assistant",
              content: "You run 2 copies.",
              timestamp: new Date(),
            },
            {
              id: "err-msg",
              role: "assistant",
              content: "Rate limited.",
              timestamp: new Date(),
              isError: true,
            },
          ]}
        />,
      );

      // Only the non-error short reply gets thumbs (not the error notice)
      const helpfulButtons = screen.getAllByRole("button", { name: "Helpful" });
      expect(helpfulButtons).toHaveLength(1);

      const prose = screen.getByText("You run 2 copies.");
      const markdownRoot = prose.closest('[data-testid="assistant-markdown"]');
      expect(markdownRoot).toBeTruthy();
      expect(markdownRoot?.className).toContain("font-open-sans");

      fireEvent.click(helpfulButtons[0]);

      await waitFor(() => {
        const statusEl = screen.getByTestId("feedback-status-short-msg");
        expect(statusEl.textContent).toBe("Saved — marked helpful");
        expect(statusEl.className).not.toContain("sr-only");
      });

      // Clicking Not helpful when server fails shows visible error status
      const notHelpfulBtn = screen.getByRole("button", { name: "Not helpful" });
      fireEvent.click(notHelpfulBtn);

      await waitFor(() => {
        const statusEl = screen.getByTestId("feedback-status-short-msg");
        expect(statusEl.textContent).toBe("Could not save feedback right now.");
      });
    } finally {
      global.fetch = origFetch;
      process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
    }
  });

  it("uses Open Sans for body/card-effect copy, reserves Orbitron for headings, and sets coach temperature to 0.2", () => {
    const layoutSrc = readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8");
    expect(layoutSrc).toContain("${openSans.className}");
    expect(layoutSrc).not.toContain("${orbitron.className}");

    const cssSrc = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(cssSrc).toContain("var(--font-open-sans)");
    expect(cssSrc).toContain("line-height: 1.5");
    expect(cssSrc).toContain("var(--font-heading)");

    const tailwindSrc = readFileSync(
      join(process.cwd(), "tailwind.config.ts"),
      "utf8",
    );
    expect(tailwindSrc).toContain('"open-sans"');
    expect(tailwindSrc).toContain("var(--font-open-sans)");

    const coachSrc = readFileSync(
      join(process.cwd(), "supabase/functions/strategist/coach-response.ts"),
      "utf8",
    );
    expect(coachSrc).toContain("temperature: 0.2");
    expect(coachSrc).toContain("if (err instanceof GroqRateLimitError)");

    const edgeIndexSrc = readFileSync(
      join(process.cwd(), "supabase/functions/strategist/index.ts"),
      "utf8",
    );
    // Single Groq call per turn: no LLM classifyIntent call in strategist/index.ts
    expect(edgeIndexSrc).not.toContain("await classifyIntent(");
    expect(edgeIndexSrc).toContain('action === "budget_status"');
  });

  it("honors unlimited exemption from budget_status and chat responses without locking exempt users", async () => {
    // Seed a stale locked budget in localStorage to prove unlimited clears it
    localStorage.setItem(
      "mda_strategist_budget_v1",
      JSON.stringify({
        remainingBudget: 0,
        resetAtIso: "2026-12-05T10:00:00.000Z",
        refusedLocked: true,
      }),
    );

    mockGetStrategistBudgetStatus.mockResolvedValueOnce({
      remainingBudget: 5,
      limit: 5,
      resetAtIso: null,
      unlimited: true,
    });

    mockSendChatMessage.mockResolvedValueOnce({
      type: "coach",
      answer: "Unlimited analysis worked.",
      conversation_id: "660e8400-e29b-41d4-a716-446655440009",
      remaining_budget: 5,
      unlimited: true,
      cache_hit: false,
    });

    const setMessages = jest.fn();
    const { result } = renderHook(() =>
      useDeckAssistantChat({
        currentDeck: LIVE_DECK,
        deckFormat: "Master Duel",
        conversationId: undefined,
        isAuthenticated: true,
        saveDeck: jest.fn().mockResolvedValue(LIVE_DECK.id),
      }),
    );

    await waitFor(() => {
      expect(result.current.isUnlimited).toBe(true);
    });
    expect(result.current.isBudgetLocked).toBe(false);
    expect(result.current.resetAtIso).toBeNull();

    await act(async () => {
      await result.current.sendMessage("Unlimited test prompt", setMessages);
    });

    expect(mockSendChatMessage).toHaveBeenCalledTimes(1);
    expect(result.current.isUnlimited).toBe(true);
    expect(result.current.isBudgetLocked).toBe(false);
  });
});
