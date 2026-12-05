/**
 * @jest-environment jsdom
 */
import { webcrypto } from "node:crypto";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorialUserMenu } from "@/components/mda/editorial-user-menu";

const mockSignOut = jest.fn().mockResolvedValue({ error: null });

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto });
}

jest.mock("next/navigation", () => ({
  usePathname: () => "/deck-archives",
}));

jest.mock("@/context/deck-context", () => ({
  useDeck: () => ({
    currentDeck: {
      id: "deck-1",
      name: "Test",
      deckFormat: "Master Duel",
      mainDeck: [],
      extraDeck: [],
      sideDeck: [],
    },
  }),
}));

jest.mock("@/utils/supabase/client", () => ({
  createClient: () => ({
    auth: {
      signOut: () => mockSignOut(),
    },
  }),
}));

jest.mock("@/store/useUserStore", () => ({
  useUserStore: (
    selector: (state: {
      user: { email: string; user_metadata?: { name?: string } } | null;
    }) => unknown,
  ) =>
    selector({
      user: {
        email: "duelist@example.com",
        user_metadata: { name: "Brandin" },
      },
    }),
}));

describe("EditorialUserMenu", () => {
  beforeEach(() => {
    mockSignOut.mockClear();
  });

  it("opens an editorial menu with the signed-in email and logout", async () => {
    const user = userEvent.setup();
    render(<EditorialUserMenu />);

    const trigger = screen.getByRole("button", { name: "User menu" });
    expect(trigger).toHaveTextContent("B");
    expect(trigger.className).toContain("bg-[#14181f]");

    await user.click(trigger);

    expect(await screen.findByText("duelist@example.com")).toBeInTheDocument();
    const help = screen.getByRole("menuitem", { name: /help/i });
    expect(help).not.toHaveAttribute("data-disabled");
    sessionStorage.setItem(
      "mda.live-deck.v1",
      JSON.stringify({
        version: 1,
        isDirty: false,
        currentDeck: {
          id: "deck-1",
          name: "Blue-Eyes",
          mainDeck: [],
          extraDeck: [],
          sideDeck: [],
          deckFormat: "Master Duel",
        },
      }),
    );
    await user.click(screen.getByRole("menuitem", { name: /logout/i }));
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    // The reload after sign-out must not restore the signed-in deck.
    expect(sessionStorage.getItem("mda.live-deck.v1")).toBeNull();

    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: /help/i }));
    expect(await screen.findByRole("dialog", { name: "Help" })).toBeInTheDocument();
  });
});
