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
import type { DeckType } from "@/types/types";

const mockSendChatMessage = jest.fn();
const mockGetConversationMessages = jest.fn();
const mockSupabaseFrom = jest.fn();

jest.mock("@/lib/api/deckAssistant", () => {
  const actual = jest.requireActual("@/lib/api/strategist");
  return {
    ...actual,
    sendChatMessage: (...args: unknown[]) => mockSendChatMessage(...args),
    getConversationMessages: (...args: unknown[]) =>
      mockGetConversationMessages(...args),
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

  it("sends the live Workshop deckSnapshot on every turn and locks immediately on 429 budget_exhausted", async () => {
    mockSendChatMessage.mockResolvedValueOnce({
      type: "coach",
      answer: "You run 2 copies of Blue-Eyes White Dragon.",
      conversation_id: "660e8400-e29b-41d4-a716-446655440001",
      remaining_budget: 4,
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
        deckSnapshot: {
          main: [{ id: 89631139, count: 2 }],
          extra: [{ id: 11443677, count: 1 }],
          side: [],
        },
      }),
    );
    expect(result.current.remainingBudget).toBe(4);
    expect(result.current.isBudgetLocked).toBe(false);

    // 6th call returns 429 -> must NOT retry and must immediately lock
    mockSendChatMessage.mockRejectedValueOnce(
      new StrategistApiError("Budget exhausted", {
        status: 429,
        code: "budget_exhausted",
        remainingBudget: 0,
      }),
    );

    await act(async () => {
      await result.current.sendMessage("Another prompt", setMessages);
    });

    expect(mockSendChatMessage).toHaveBeenCalledTimes(2);
    expect(result.current.remainingBudget).toBe(0);
    expect(result.current.isBudgetLocked).toBe(true);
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

  it("renders assistant prose with Open Sans typography and wires Helpful/Not helpful buttons", async () => {
    const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const origFetch = global.fetch;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    const mockFetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, message: "ok" }),
    } as Response);
    global.fetch = mockFetch as unknown as typeof fetch;

    try {
      render(
        <MessageList
          conversationId="770e8400-e29b-41d4-a716-446655440002"
          messages={[
            {
              id: "msg-1",
              role: "assistant",
              content:
                "Blue-Eyes Ultimate Spirit Dragon requires 2+ Tuners + 1 non-Tuner Blue-Eyes monster, and you can also bring it out via Blue-Eyes Spirit Dragon.",
              timestamp: new Date(),
            },
          ]}
        />,
      );

      const prose = screen.getByText(/Blue-Eyes Ultimate Spirit Dragon/);
      expect(prose.className).toContain("font-open-sans");

      const helpfulBtn = screen.getByRole("button", { name: "Helpful" });
      fireEvent.click(helpfulBtn);

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith(
          "https://example.supabase.co/functions/v1/recommendation-feedback",
          expect.anything(),
        );
      });
    } finally {
      global.fetch = origFetch;
      process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
    }
  });

  it("uses Open Sans for body/card-effect copy and reserves Orbitron for headings", () => {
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
  });
});
