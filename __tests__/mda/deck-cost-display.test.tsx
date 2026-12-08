/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
import { DeckCostDisplay } from "@/components/mda/deck-cost-display";
import type { DeckType } from "@/types/deck";

jest.mock("@/lib/card/pricing", () => ({
  getDeckCostSummary: () => ({
    format: "TCG",
    tcg: {
      tcgplayer: null,
      cardmarket: null,
      amazon: null,
      ebay: null,
    },
  }),
}));

jest.mock("@/lib/card/rarity", () => ({
  getRarityBadge: () => null,
}));

const emptyDeck: DeckType = {
  id: "deck-1",
  name: "Cost Fixture",
  deckFormat: "TCG",
  mainDeck: [],
  extraDeck: [],
  sideDeck: [],
};

describe("DeckCostDisplay encoding", () => {
  it("renders em dashes and bullets instead of mojibake placeholders", () => {
    render(<DeckCostDisplay deck={emptyDeck} deckFormat="TCG" />);

    expect(screen.getByText("TCGPlayer").parentElement).toHaveTextContent("—");
    expect(screen.getAllByText("•").length).toBeGreaterThanOrEqual(3);
    expect(document.body.textContent).not.toMatch(/ΓÇö|ΓÇó|├ù/);
  });
});
