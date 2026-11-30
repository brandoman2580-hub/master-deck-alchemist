"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ThemeProvider } from "next-themes";
import { DeckProvider } from "../context/deck-context";
import Navbar from "../components/navbar";
import { useSupabaseUserSync } from "../hooks/useSupabaseUserSync";
import { AppQueryProvider } from "@/lib/query/client";

/**
 * Routes that own their own chrome (no legacy Navbar).
 * Production v1 landing/builder/tester/saved-decks use the Navbar.
 */
function usesMdaShell(pathname: string): boolean {
  return (
    pathname.startsWith("/deck-archives") ||
    pathname.startsWith("/workshop") ||
    pathname.startsWith("/auth/reset-password")
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const hideLegacyNavbar = usesMdaShell(pathname);
  const archivesOwnsLandmarks = pathname.startsWith("/deck-archives");
  useSupabaseUserSync();

  // Catalog hydrate lives in DeckProvider via useCardLibrary (Query + IDB).

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem
      disableTransitionOnChange
    >
      <AppQueryProvider>
        <DeckProvider>
          <div className="relative z-20 flex min-h-screen flex-col">
            {hideLegacyNavbar ? null : <Navbar />}
            {archivesOwnsLandmarks ? (
              <div className="min-h-0 flex-1 overflow-y-auto scroll-smooth">
                {children}
              </div>
            ) : (
              <main
                id="main-content"
                className="min-h-0 flex-1"
                tabIndex={-1}
                aria-label="Main content"
                role="main"
              >
                {children}
              </main>
            )}
          </div>
        </DeckProvider>
      </AppQueryProvider>
    </ThemeProvider>
  );
}
