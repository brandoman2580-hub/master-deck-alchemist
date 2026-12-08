import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Deck Tester",
  description:
    "Opening Hand & Hypergeometric Probability Lab — exact starter, interaction, and brick odds for going first or second, plus a tagged draw lab. Not a duel simulator.",
  keywords: [
    "yugioh deck tester",
    "opening hand probability",
    "hypergeometric deck consistency",
    "yugioh brick chance",
    "going first going second odds",
  ],
  openGraph: {
    title: "Deck Tester | Master Deck Alchemist",
    description:
      "Truthful opening-hand consistency lab with exact hypergeometric odds and a Fisher–Yates draw lab.",
  },
};

export default function DeckTesterLayout({
  children,
}: {
  children: ReactNode;
}) {
  return <>{children}</>;
}
