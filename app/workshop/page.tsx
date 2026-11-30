import { redirect } from "next/navigation";

/**
 * v2 Workshop chrome is retired for v1 Hardened.
 * Preserve the URL so old links land on the production deck builder.
 */
export default function WorkshopRedirectPage() {
  redirect("/deck-builder");
}
