import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Deck Archives",
  description:
    "Manage your saved Yu-Gi-Oh! decks. View, edit, and organize your deck collection for Master Duel and TCG formats.",
  keywords: [
    "saved decks",
    "deck archives",
    "yugioh deck collection",
    "deck management",
    "my decks",
  ],
  openGraph: {
    title: "Deck Archives | Master Deck Alchemist",
    description:
      "Manage your saved Yu-Gi-Oh! decks. View, edit, and organize your deck collection.",
  },
};

export default function DeckArchivesLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return children;
}
