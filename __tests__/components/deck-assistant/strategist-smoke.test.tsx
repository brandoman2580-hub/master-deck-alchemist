/**
 * Light Strategist smoke on v1 Card Library Assistant panel (PR5).
 */

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatEmptyState } from "@/components/deck-assistant/chat-empty-state";
import { StrategistCtaChips } from "@/components/deck-assistant/strategist-cta-chips";
import { WorkshopTabCta } from "@/components/mda/workshop-strategist/WorkshopTabCta";

describe("Strategist smoke — Card Library entry", () => {
  it("blocks unsigned users with Strategist copy", () => {
    render(
      <ChatEmptyState isAuthenticated={false} isDeckEmpty={false} />,
    );
    expect(screen.getByText(/log in to use Strategist/i)).toBeInTheDocument();
  });

  it("prompts for deck profile when empty", () => {
    render(
      <ChatEmptyState isAuthenticated isDeckEmpty />,
    );
    expect(
      screen.getByText(/Start Building Your Deck/i),
    ).toBeInTheDocument();
  });

  it("renders structured CTAs without combo/matchup soft-directs", async () => {
    const user = userEvent.setup();
    const onSelect = jest.fn();
    render(<StrategistCtaChips onSelect={onSelect} />);

    expect(screen.getByRole("group", { name: /Strategist suggestions/i }))
      .toBeInTheDocument();
    expect(screen.queryByText(/combo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/matchup/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Tune ratios/i }));
    expect(onSelect).toHaveBeenCalledWith(
      expect.stringMatching(/ratios/i),
      { mode: "tune_copies", trigger: "tune_ratios" },
    );
  });

  it("does not render combo/matchup Workshop soft CTAs", () => {
    const onOpen = jest.fn();
    const { rerender } = render(
      <WorkshopTabCta
        redirectHint="workshop_combos"
        onOpenWorkshopTab={onOpen}
      />,
    );
    expect(screen.queryByTestId("workshop-tab-cta")).not.toBeInTheDocument();

    rerender(
      <WorkshopTabCta
        redirectHint="workshop_matchups"
        onOpenWorkshopTab={onOpen}
      />,
    );
    expect(screen.queryByTestId("workshop-tab-cta")).not.toBeInTheDocument();
  });
});
