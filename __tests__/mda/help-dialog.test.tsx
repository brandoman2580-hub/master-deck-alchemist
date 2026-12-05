/**
 * @jest-environment jsdom
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe, toHaveNoViolations } from "jest-axe";
import { HelpDialog } from "@/components/mda/help/help-dialog";
import { HELP_GITHUB_ISSUES_NEW, HELP_SUPPORT_EMAIL } from "@/lib/help/option-b";

expect.extend(toHaveNoViolations);

jest.mock("next/navigation", () => ({
  usePathname: () => "/workshop",
}));

jest.mock("@/context/deck-context", () => ({
  useDeck: () => ({
    currentDeck: {
      id: "deck-1",
      name: "Lab Deck",
      deckFormat: "Master Duel",
      mainDeck: [{}, {}, {}],
      extraDeck: [],
      sideDeck: [],
    },
  }),
}));

describe("HelpDialog Option B", () => {
  const openSpy = jest.fn();

  beforeEach(() => {
    openSpy.mockReset();
    Object.defineProperty(window, "open", { configurable: true, value: openSpy });
  });

  it("opens answers without axe violations, then the report form", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <HelpDialog
        open
        onOpenChange={jest.fn()}
        pathname="/share/secret-token"
        deckName="Lab Deck"
        deckCardCount={40}
        deckFormat="Master Duel"
      />,
    );

    expect(screen.getByRole("dialog", { name: "Help" })).toBeInTheDocument();
    expect(screen.getByText("Where a deck opens")).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    await user.click(screen.getByRole("tab", { name: "Report" }));
    expect(screen.getByRole("radio", { name: "Bug Report" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Card Data / Bitmask" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Feature Feedback" })).toBeInTheDocument();
    expect(screen.getByLabelText("What happened")).toBeInTheDocument();
    expect(screen.getByLabelText(/Include diagnostics/)).toBeChecked();
    expect(screen.getByRole("button", { name: "Open GitHub Issue" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send via Email" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy Diagnostics" })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(HELP_SUPPORT_EMAIL))).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("shows an error summary and keeps the typed message when the category is missing", async () => {
    const user = userEvent.setup();
    render(
      <HelpDialog open onOpenChange={jest.fn()} pathname="/deck-archives" />,
    );
    await user.click(screen.getByRole("tab", { name: "Report" }));
    await user.type(screen.getByLabelText("What happened"), "Search kept the old query.");
    await user.click(screen.getByRole("button", { name: "Open GitHub Issue" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Select a category.");
    expect(screen.getByLabelText("What happened")).toHaveValue("Search kept the old query.");
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("opens a pre-filled GitHub issue URL", async () => {
    const user = userEvent.setup();
    render(
      <HelpDialog
        open
        onOpenChange={jest.fn()}
        pathname="/workshop"
        deckName="Blue-Eyes"
        deckCardCount={41}
        deckFormat="TCG"
      />,
    );
    await user.click(screen.getByRole("tab", { name: "Report" }));
    await user.click(screen.getByRole("radio", { name: "Bug Report" }));
    await user.type(screen.getByLabelText("What happened"), "Save failed after rename.");
    await user.click(screen.getByRole("button", { name: "Open GitHub Issue" }));

    expect(openSpy).toHaveBeenCalledTimes(1);
    const url = String(openSpy.mock.calls[0]?.[0] ?? "");
    expect(url.startsWith(`${HELP_GITHUB_ISSUES_NEW}?`)).toBe(true);
    const parsed = new URL(url);
    expect(parsed.searchParams.get("labels")).toBe("bug,needs-triage");
    expect(parsed.searchParams.get("body")).toContain("Save failed after rename.");
    expect(parsed.searchParams.get("body")).toContain("Blue-Eyes (41 cards)");
  });

  it("copies diagnostics to the clipboard", async () => {
    const user = userEvent.setup();
    render(
      <HelpDialog open onOpenChange={jest.fn()} pathname="/deck-tester" />,
    );
    await user.click(screen.getByRole("tab", { name: "Report" }));
    await user.click(screen.getByRole("button", { name: "Copy Diagnostics" }));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(/Diagnostics copied/i),
    );
    await expect(navigator.clipboard.readText()).resolves.toContain(
      "App version: v1-hardened",
    );
  });
});
