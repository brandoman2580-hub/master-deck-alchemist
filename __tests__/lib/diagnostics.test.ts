import {
  APP_VERSION_HARDENED,
  LAST_CLIENT_ERROR_KEY,
  captureLastClientError,
  collectDiagnostics,
  formatDiagnosticsBlock,
  readLastClientError,
  redactRoute,
} from "@/lib/diagnostics";

describe("diagnostics collector", () => {
  it("redacts share tokens and query strings", () => {
    expect(redactRoute("/share/secret-token?deck=1")).toBe("/share/[token]");
    expect(redactRoute("/workshop#board")).toBe("/workshop");
  });

  it("collects non-sensitive runtime context", () => {
    const diagnostics = collectDiagnostics({
      pathname: "/share/abc123?x=1",
      deckTitle: "Blue-Eyes",
      deckCardCount: 41.9,
      deckFormat: "Master Duel",
      lastClientError: "Hydration failed",
      viewport: "1280x720",
      userAgent: "JestUA",
    });

    expect(diagnostics).toEqual({
      appVersion: APP_VERSION_HARDENED,
      route: "/share/[token]",
      deckTitle: "Blue-Eyes",
      deckCardCount: 41,
      deckFormat: "Master Duel",
      lastClientError: "Hydration failed",
      viewport: "1280x720",
      userAgent: "JestUA",
    });
  });

  it("formats a diagnostics block for copy / issue body", () => {
    const block = formatDiagnosticsBlock(
      collectDiagnostics({
        pathname: "/deck-tester",
        deckTitle: null,
        lastClientError: null,
        viewport: "800x600",
        userAgent: "Test",
      }),
    );
    expect(block).toContain("App version: v1-hardened");
    expect(block).toContain("Route: /deck-tester");
    expect(block).toContain("Deck: (none loaded)");
    expect(block).toContain("Last client error: (none captured)");
  });

  it("stores and reads the last client error from session storage", () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };

    captureLastClientError(
      { message: "Boom", digest: "d1" },
      storage,
    );
    expect(memory.get(LAST_CLIENT_ERROR_KEY)).toContain("Boom");
    expect(readLastClientError(storage)).toBe("Boom (digest d1)");
  });
});
