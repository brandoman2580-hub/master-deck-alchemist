import { redirect } from "next/navigation";

/**
 * Legacy path — canonical builder lives at `/workshop`.
 * `next.config.mjs` also redirects `/deck-builder` → `/workshop`.
 */
export default function DeckBuilderLegacyRedirectPage() {
  redirect("/workshop");
}
