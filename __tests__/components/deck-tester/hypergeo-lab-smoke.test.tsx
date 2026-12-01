/**
 * Deck Tester hypergeo lab smoke — no Strategist entry, truthful framing.
 * @jest-environment jsdom
 */

import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HypergeoKpiAnalytics } from "@/components/deck-tester/hypergeo-kpi-analytics";
import { DrawLabAnalytics } from "@/components/deck-tester/draw-lab-analytics";
import { EmptyState } from "@/components/deck-tester/empty-state";
import { encodeRoles } from "@/lib/bitmask-decoder";
import type { LabAnalytics, LabCardCopy } from "@/lib/deck-tester/lab-deck";

jest.mock("framer-motion", () => {
  const ReactActual = require("react");
  const motion = new Proxy(
    {},
    {
      get: (_target, tag: string) =>
        ReactActual.forwardRef(
          (
            {
              children,
              ...props
            }: React.PropsWithChildren<Record<string, unknown>>,
            ref: React.Ref<unknown>,
          ) =>
            ReactActual.createElement(
              tag,
              { ...props, ref },
              children,
            ),
        ),
    },
  );
  return {
    motion,
    AnimatePresence: ({ children }: React.PropsWithChildren) => <>{children}</>,
  };
});

const sampleAnalytics: LabAnalytics = {
  counts: { deckSize: 40, starters: 9, interaction: 12, bricks: 2 },
  goingFirst: {
    handSize: 5,
    starterAccess: 0.7123,
    interactionAtLeastTwo: 0.45,
    brickChance: 0.22,
  },
  goingSecond: {
    handSize: 6,
    starterAccess: 0.78,
    interactionAtLeastTwo: 0.52,
    brickChance: 0.26,
  },
};

const sampleCopies: LabCardCopy[] = Array.from({ length: 40 }, (_, i) => ({
  cardId: i + 1,
  name: i < 9 ? `Starter ${i}` : `Filler ${i}`,
  roleMask:
    i < 9
      ? encodeRoles(["STARTER"])
      : i < 15
        ? encodeRoles(["HAND_TRAP"])
        : encodeRoles(["EXTENDER"]),
}));

describe("Deck Tester hypergeo lab smoke", () => {
  it("renders going 1st / 2nd KPI labels without Strategist CTA", () => {
    const { container } = render(
      <HypergeoKpiAnalytics analytics={sampleAnalytics} deckName="Test Deck" />,
    );
    expect(screen.getByText("Going 1st")).toBeInTheDocument();
    expect(screen.getByText("Going 2nd")).toBeInTheDocument();
    expect(screen.getByText("Test Deck")).toBeInTheDocument();
    expect(screen.getAllByText("Starter P(≥1)").length).toBe(2);
    expect(container.textContent).not.toMatch(/strategist/i);
    expect(container.textContent).not.toMatch(/send hand/i);
    expect(container.textContent).not.toMatch(/duel simulation/i);
  });

  it("draw lab deals a hand and shows classification without Strategist entry", async () => {
    const user = userEvent.setup();
    render(<DrawLabAnalytics copies={sampleCopies} />);

    expect(
      screen.getByText(/Opening Hand & Consistency Analysis/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /strategist/i })).toBeNull();

    await user.click(
      screen.getByRole("button", { name: /draw test hand/i }),
    );

    expect(screen.getByText(/Playable|Brick|Interaction-Heavy/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /redraw test hand/i })).toBeInTheDocument();
  });

  it("empty state explains hypergeo lab framing", () => {
    render(<EmptyState />);
    expect(
      screen.getByText(/Opening Hand & Hypergeometric Probability Lab/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/not a duel simulator/i)).toBeInTheDocument();
  });
});
