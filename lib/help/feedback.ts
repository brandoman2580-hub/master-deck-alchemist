/** Help hub FAQ copy (Option B — no DB feedback). */

export const HELP_ANSWERS = [
  {
    id: "open",
    title: "Where a deck opens",
    body: "Archives is home. Choose a deck there. The Workshop opens on that deck's last board.",
  },
  {
    id: "share",
    title: "How share import works",
    body: "Open the share link to preview the list. Import copies it into the Workshop so you can edit your own copy.",
  },
  {
    id: "format",
    title: "Banlist and format",
    body: "Each deck uses one format, TCG or Master Duel. Copy limits and the banlist follow that format. On Master Duel, the list includes Maxx \"C\".",
  },
  {
    id: "strategist",
    title: "What the Strategist will and will not do",
    body: "The Strategist reads the deck you have open and can suggest cuts, adds, and ratio changes you apply yourself. It does not invent card names, and it is not a general chat.",
  },
  {
    id: "resume",
    title: "How to resume an unfinished deck",
    body: "Unfinished decks stay on Archives. Open one to continue the last board. The landing page does not resume a deck.",
  },
  {
    id: "report",
    title: "How to send a report",
    body: "Open Help from the avatar menu and choose Report. Pick Bug Report, Card Data / Bitmask, or Feature Feedback, then open a pre-filled GitHub issue or email. Copy Diagnostics is available for webmail.",
  },
] as const;
