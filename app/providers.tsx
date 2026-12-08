"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ThemeProvider } from "next-themes";
import { DeckProvider } from "../context/deck-context";
import Navbar from "../components/navbar";
import { useSupabaseUserSync } from "../hooks/useSupabaseUserSync";
import { AppQueryProvider } from "@/lib/query/client";

/**
 * Routes that own their own chrome (no production v1 Navbar).
 * Canonical `/workshop` and `/deck-archives` use v1 Navbar chrome.
 */
function usesMdaShell(pathname: string): boolean {
  return pathname.startsWith("/auth/reset-password");
}

export function Providers({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const hideLegacyNavbar = usesMdaShell(pathname);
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
            <main
              id="main-content"
              className="min-h-0 flex-1"
              tabIndex={-1}
              aria-label="Main content"
              role="main"
            >
              {children}
            </main>
          </div>
        </DeckProvider>
      </AppQueryProvider>
    </ThemeProvider>
  );
}
