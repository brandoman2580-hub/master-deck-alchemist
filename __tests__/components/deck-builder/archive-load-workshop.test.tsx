import { TextDecoder, TextEncoder } from "util";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DeckBuilder from "@/app/deck-builder/deck-builder-client";
import { DeckHeader } from "@/components/deck-builder/deck-header";
import { CardSection } from "@/components/deck-builder/card-section";
import {
  SSR_LIVE_DECK_PLACEHOLDER,
  useLiveDeckStore,
} from "@/store/liveDeckStore";
import { useModeStore } from "@/store/modeStore";
import type { ClientDeck, DeckCard } from "@/types/deck";
import type { DeckType } from "@/types/types";

if (typeof globalThis.TextEncoder === "undefined") {
  globalThis.TextEncoder = TextEncoder;
}
if (typeof globalThis.TextDecoder === "undefined") {
  globalThis.TextDecoder = TextDecoder as unknown as typeof globalThis.TextDecoder;
}

const { renderToString } = require("react-dom/server") as typeof import("react-dom/server");

jest.mock("@dnd-kit/core", () => ({
  DndContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DragOverlay: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  useDroppable: () => ({ setNodeRef: jest.fn(), isOver: false }),
  useDraggable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: jest.fn(),
    transform: null,
    isDragging: false,
  }),
  useSensor: () => ({}),
  useSensors: () => [],
  PointerSensor: function PointerSensor() {},
  closestCenter: jest.fn(),
  pointerWithin: jest.fn(),
}));

jest.mock("@/lib/animations", () => ({
  SPRING_CONFIG: { gentle: { tension: 120, friction: 20 } },
  ANIMATION_DURATION: { fast: 0.1, normal: 0.2 },
  EASING: { smooth: "easeInOut" },
  SCALE: { initial: 0.95 },
  useCounterAnimation: (value: number) => value,
  fadeInVariants: { hidden: { opacity: 0 }, visible: { opacity: 1 } },
  slideInDownVariants: { hidden: { opacity: 0 }, visible: { opacity: 1 } },
  scaleInVariants: { hidden: { opacity: 0 }, visible: { opacity: 1 } },
}));

jest.mock("@/components/deck-builder/card-browser", () => ({
  CardBrowser: () => <div data-testid="card-browser" />,
}));

jest.mock("@/components/deck-builder/deck-builder-tips", () => ({
  __esModule: true,
  default: () => <div data-testid="deck-builder-tips" />,
}));

jest.mock("@/components/deck-builder/drag-overlay", () => ({
  DragOverlayComponent: () => null,
}));

jest.mock("@/components/ui/card-image", () => ({
  CardImage: ({ alt }: { alt?: string }) => (
    <img alt={alt ?? "Card"} src="https://example.com/card.jpg" />
  ),
}));

jest.mock("@/components/ui/card-preview", () => ({
  CardPreview: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock("@/components/ui/share-link-dialog", () => ({
  ShareLinkDialog: () => null,
}));

jest.mock("@/hooks/useMasterDuelRarity", () => ({
  useMasterDuelRarity: () => new Map<number, string>(),
}));

jest.mock("@/lib/hooks/useAnalytics", () => ({
  useAnalytics: () => ({ track: jest.fn() }),
}));

jest.mock("@/lib/v1/utils/metaDetector", () => ({
  detectMetaDeck: jest.fn().mockResolvedValue(null),
}));

jest.mock("@/context/deck-context", () => ({
  useDeck: () => {
    const currentDeck = useLiveDeckStore((s) => s.currentDeck);
    const banlist = useLiveDeckStore((s) => s.banlist);
    return {
      currentDeck,
      banlist,
      removeCardFromDeck: useLiveDeckStore.getState().removeCardFromDeck,
      clearDeck: useLiveDeckStore.getState().clearDeck,
      renameDeck: useLiveDeckStore.getState().renameDeck,
      getDeckStats: useLiveDeckStore.getState().getDeckStats,
      addCardToDeck: useLiveDeckStore.getState().addCardToDeck,
      updateDeckMode: useLiveDeckStore.getState().updateDeckFormat,
    };
  },
}));

function makeDeckCard(
  id: number,
  name: string,
  instanceIndex: number,
  type = "Effect Monster",
): DeckCard {
  return {
    id,
    deckInstanceId: `inst-${id}-${instanceIndex}`,
    name,
    type,
    desc: `${name} effect`,
    atk: 3000,
    def: 2500,
    level: 8,
    race: "Dragon",
    attribute: "LIGHT",
    card_images: [
      {
        id,
        image_url: `https://example.com/${id}.jpg`,
        image_url_small: `https://example.com/${id}-small.jpg`,
      },
    ],
    card_prices: [],
    card_sets: {
      set_name: "",
      set_code: "",
      set_rarity: "",
      set_rarity_code: "",
      set_price: "",
    },
    misc_info: [{ md_rarity: "Ultra Rare" }],
  };
}

function buildSavedDeck(overrides?: Partial<ClientDeck>): ClientDeck {
  const mainDeck = Array.from({ length: 41 }, (_, i) =>
    makeDeckCard(89631139 + (i % 5), `Main Card ${i + 1}`, i),
  );
  const extraDeck = Array.from({ length: 15 }, (_, i) =>
    makeDeckCard(
      38517737 + (i % 3),
      `Extra Card ${i + 1}`,
      i,
      "Synchro Monster",
    ),
  );
  const sideDeck = Array.from({ length: 3 }, (_, i) =>
    makeDeckCard(14558127, `Side Card ${i + 1}`, i),
  );
  return {
    id: "546d0951-bb2d-4ded-aefa-0454a4e2f599",
    name: "Blue Eyes Metah",
    deckFormat: "Master Duel",
    mainDeck,
    extraDeck,
    sideDeck,
    ...overrides,
  };
}

describe("Workshop archive-load & hydration regression", () => {
  beforeEach(() => {
    useLiveDeckStore.getState().clearDeck("Master Duel");
    useModeStore.getState().setDeckFormat("Master Duel");
  });

  it("DeckHeader updates displayed title when currentDeckName transitions from SSR placeholder to loaded deck", async () => {
    const user = userEvent.setup();
    const emptyDeck = SSR_LIVE_DECK_PLACEHOLDER as unknown as DeckType;
    const loadedDeck = buildSavedDeck() as unknown as DeckType;
    const renameDeck = jest.fn();

    const { rerender } = render(
      <DeckHeader
        currentDeckName={emptyDeck.name}
        currentDeck={emptyDeck}
        user={{ id: "user-1" }}
        deckFormat="Master Duel"
        setDeckFormat={jest.fn()}
        updateDeckMode={jest.fn()}
        clearDeck={jest.fn()}
        renameDeck={renameDeck}
        hasCards={false}
      />,
    );

    expect(screen.getByText("New Deck")).toBeInTheDocument();

    rerender(
      <DeckHeader
        currentDeckName={loadedDeck.name}
        currentDeck={loadedDeck}
        user={{ id: "user-1" }}
        deckFormat="Master Duel"
        setDeckFormat={jest.fn()}
        updateDeckMode={jest.fn()}
        clearDeck={jest.fn()}
        renameDeck={renameDeck}
        hasCards
      />,
    );

    expect(screen.getByText("Blue Eyes Metah")).toBeInTheDocument();
    expect(screen.queryByText("New Deck")).not.toBeInTheDocument();

    // Typing an unsaved draft inside the rename dialog must not overwrite the header title.
    await user.click(screen.getByRole("button", { name: /rename/i }));
    const input = screen.getByPlaceholderText("Deck name");
    expect(input).toHaveValue("Blue Eyes Metah");
    await user.clear(input);
    await user.type(input, "Unsaved Draft");
    expect(screen.getByText("Blue Eyes Metah")).toBeInTheDocument();
    expect(renameDeck).not.toHaveBeenCalled();
  });

  it("CardSection mounts a fresh visible card grid when transitioning from empty SSR placeholder to loaded cards", () => {
    const loadedCards = [
      makeDeckCard(89631139, "Blue-Eyes White Dragon", 0),
      makeDeckCard(14558127, "Ash Blossom & Joyous Spring", 1),
    ];

    const { container, rerender } = render(
      <CardSection
        section="mainDeck"
        cards={[]}
        activeDragId={null}
        removingDeckCardIds={new Set()}
        onRemove={jest.fn()}
        count={0}
        maxCount={60}
        deckFormat="Master Duel"
      />,
    );

    const dropZone = container.querySelector("#mainDeck > div");
    const emptyStateNode = dropZone?.firstElementChild;
    expect(emptyStateNode).not.toBeNull();
    expect(screen.getByText("0 / 60")).toBeInTheDocument();

    rerender(
      <CardSection
        section="mainDeck"
        cards={loadedCards}
        activeDragId={null}
        removingDeckCardIds={new Set()}
        onRemove={jest.fn()}
        count={loadedCards.length}
        maxCount={60}
        deckFormat="Master Duel"
      />,
    );

    const gridNode = container.querySelector("#mainDeck .grid") as HTMLElement | null;
    expect(gridNode).not.toBeNull();
    // Critical regression check: React must NOT reuse the empty-state motion.div
    // whose inline style="opacity: 0" from initial="hidden" would hide all cards.
    expect(gridNode).not.toBe(emptyStateNode);
    expect(gridNode?.style.opacity).not.toBe("0");

    expect(screen.getByAltText("Blue-Eyes White Dragon")).toBeInTheDocument();
    expect(screen.getByAltText("Ash Blossom & Joyous Spring")).toBeInTheDocument();
  });

  it("DeckBuilder keeps SSR first paint empty for hydration safety, then reveals loaded archive name and cards after mount", async () => {
    const user = userEvent.setup();
    const savedDeck = buildSavedDeck({ deckFormat: "TCG" });
    useLiveDeckStore.getState().hydrateDeck(savedDeck, { isDirty: false });

    // SSR markup must remain aligned with the empty placeholder (no 0/yellow vs 41/white mismatch).
    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    let ssrHtml = "";
    try {
      ssrHtml = renderToString(<DeckBuilder />);
    } finally {
      consoleErrorSpy.mockRestore();
    }
    const normalizedSsrHtml = ssrHtml.replace(/<!--\s*-->/g, "");
    expect(normalizedSsrHtml).toContain("New Deck");
    expect(normalizedSsrHtml).toContain("0/60");
    expect(normalizedSsrHtml).toContain("text-yellow-400");
    expect(normalizedSsrHtml).not.toContain("Blue Eyes Metah");

    // Client mount reveals the archive deck's real name and full main/extra/side card lists.
    const { container } = render(<DeckBuilder />);

    await waitFor(() => {
      expect(screen.getByText("Blue Eyes Metah")).toBeInTheDocument();
    });
    expect(screen.queryByText("New Deck")).not.toBeInTheDocument();

    const mainCount = screen.getByText("41/60");
    expect(mainCount).toHaveClass("text-white/80");

    const mainGrid = container.querySelector("#mainDeck .grid") as HTMLElement | null;
    expect(mainGrid).not.toBeNull();
    expect(mainGrid?.style.opacity).not.toBe("0");
    expect(container.querySelectorAll("#mainDeck img")).toHaveLength(41);

    await user.click(screen.getByRole("button", { name: /extra/i }));
    await waitFor(() => {
      expect(container.querySelectorAll("#extraDeck img")).toHaveLength(15);
    });

    await user.click(screen.getByRole("button", { name: /side/i }));
    await waitFor(() => {
      expect(container.querySelectorAll("#sideDeck img")).toHaveLength(3);
    });
  });
});
