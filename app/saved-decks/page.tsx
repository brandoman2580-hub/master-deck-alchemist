import { redirect } from "next/navigation";

/**
 * Legacy path — canonical archives live at `/deck-archives`.
 * `next.config.mjs` also redirects `/saved-decks` → `/deck-archives`.
 */
export default function SavedDecksLegacyRedirectPage() {
  redirect("/deck-archives");
}
