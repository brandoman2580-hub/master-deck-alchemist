/**
 * @jest-environment jsdom
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UserMenu } from "@/components/ui/user-menu";

const mockSignOut = jest.fn().mockResolvedValue({ error: null });

jest.mock("next/navigation", () => ({
  usePathname: () => "/workshop",
}));

jest.mock("@/context/deck-context", () => ({
  useDeck: () => ({
    currentDeck: {
      id: "deck-1",
      name: "Test",
      deckFormat: "TCG",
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
      user: { email: string; user_metadata?: { name?: string } };
    }) => unknown,
  ) =>
    selector({
      user: {
        email: "duelist@example.com",
        user_metadata: { name: "Brandin" },
      },
    }),
}));

describe("UserMenu", () => {
  beforeEach(() => {
    mockSignOut.mockClear();
  });

  it("opens a v1 frosted menu above page chrome with Help enabled", async () => {
    const user = userEvent.setup();
    render(<UserMenu />);

    const trigger = screen.getByRole("button", { name: "User menu" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger.className).toMatch(/bg-white\/10/);
    expect(trigger.className).toMatch(/border-white\/20/);

    await user.click(trigger);

    await waitFor(() => {
      expect(trigger).toHaveAttribute("aria-expanded", "true");
    });

    const menu = document.querySelector("[data-mda-user-menu]");
    expect(menu).toBeInTheDocument();
    expect(menu?.className).toMatch(/z-\[1000\]/);
    expect(menu?.querySelector("[data-mda-glass-popover]")).toBeInTheDocument();
    expect(menu?.querySelector("[data-mda-glass-surface]")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /help/i })).toBeEnabled();
    expect(screen.getByRole("menuitem", { name: /logout/i })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
});
