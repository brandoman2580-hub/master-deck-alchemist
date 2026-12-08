/**
 * @jest-environment jsdom
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe, toHaveNoViolations } from "jest-axe";
import { HelpDialog } from "@/components/mda/help/help-dialog";
import { HELP_INITIAL_STATE } from "@/lib/help/option-b";

expect.extend(toHaveNoViolations);

const submitHelpFeedback = jest.fn(async () => HELP_INITIAL_STATE);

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

jest.mock("@/app/help/actions", () => ({
  submitHelpFeedback: (...args: unknown[]) => submitHelpFeedback(...args),
}));

describe("HelpDialog Option B redesign", () => {
  beforeEach(() => {
    submitHelpFeedback.mockReset();
    submitHelpFeedback.mockResolvedValue(HELP_INITIAL_STATE);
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

    const dialog = screen.getByRole("dialog", { name: "Help" });
    expect(dialog).toBeInTheDocument();
    expect(dialog.className).toMatch(/bg-white\/10/);
    expect(dialog.className).toMatch(/backdrop-blur-xl/);
    expect(dialog.className).toMatch(/border-white\/20/);
    expect(dialog.className).not.toContain("bg-[#14181f]");
    expect(await axe(container)).toHaveNoViolations();

    await user.click(screen.getByRole("tab", { name: "Report" }));
    expect(screen.getByRole("radio", { name: "Bug" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Card Data Issue" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "App Feedback" })).toBeInTheDocument();
    expect(screen.getByLabelText("What happened")).toBeInTheDocument();
    expect(screen.getByLabelText(/Screenshot, optional/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submit Feedback" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open GitHub Issue" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send via Email" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy Diagnostics" })).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("shows an error summary when the category is missing", async () => {
    const user = userEvent.setup();
    render(<HelpDialog open onOpenChange={jest.fn()} pathname="/deck-archives" />);
    await user.click(screen.getByRole("tab", { name: "Report" }));
    await user.type(screen.getByLabelText("What happened"), "Search kept the old query.");
    await user.click(screen.getByRole("button", { name: "Submit Feedback" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Select a category.");
    expect(submitHelpFeedback).not.toHaveBeenCalled();
  });

  it("submits through the server action", async () => {
    submitHelpFeedback.mockResolvedValue({
      success: true,
      issueUrl: "https://github.com/brandoman2580-hub/master-deck-alchemist/issues/42",
    });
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
    await user.click(screen.getByRole("radio", { name: "Bug" }));
    await user.type(screen.getByLabelText("What happened"), "Save failed after rename.");
    await user.click(screen.getByRole("button", { name: "Submit Feedback" }));

    await waitFor(() => expect(submitHelpFeedback).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("status")).toHaveTextContent(/Feedback sent/i);
    expect(screen.getByRole("link", { name: /View the issue/i })).toHaveAttribute(
      "href",
      "https://github.com/brandoman2580-hub/master-deck-alchemist/issues/42",
    );
  });
});
