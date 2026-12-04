import { render, screen } from "@testing-library/react";
import { DeckTabs } from "@/components/deck-builder/deck-tabs";
import type { DeckType } from "@/types/types";
import {
  EMPTY_LIVE_DECK_STATS,
  SSR_LIVE_DECK_PLACEHOLDER,
} from "@/store/liveDeckStore";

jest.mock("@/lib/animations", () => ({
  SPRING_CONFIG: { gentle: { tension: 120, friction: 20 } },
  useCounterAnimation: (value: number) => value,
  fadeInVariants: {},
}));

jest.mock("@/components/deck-builder/card-section", () => ({
  CardSection: () => <div data-testid="card-section" />,
}));

const emptyDeck = SSR_LIVE_DECK_PLACEHOLDER as unknown as DeckType;

const baseProps = {
  currentDeck: emptyDeck,
  deckFormat: "Master Duel" as const,
  activeDragId: null,
  removingDeckCardIds: new Set<string>(),
  removeCardFromDeck: jest.fn(),
  addCardToDeck: jest.fn(),
};

describe("DeckTabs hydration-safe counts", () => {
  it("renders SSR empty main count with under-minimum color", () => {
    render(<DeckTabs {...baseProps} stats={EMPTY_LIVE_DECK_STATS} />);

    const count = screen.getByText("0/60");
    expect(count).toHaveClass("text-yellow-400");
  });

  it("renders a legal main count with settled color after client stats arrive", () => {
    render(
      <DeckTabs
        {...baseProps}
        stats={{ ...EMPTY_LIVE_DECK_STATS, mainCount: 41 }}
      />,
    );

    const count = screen.getByText("41/60");
    expect(count).toHaveClass("text-white/80");
  });
});
