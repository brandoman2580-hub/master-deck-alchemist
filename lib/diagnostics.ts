/**
 * Client-side diagnostic context for Help Option B.
 * Zero Supabase storage — gathered on demand for GitHub / mailto / clipboard.
 */

export const APP_VERSION_HARDENED = "v1-hardened";

export const LAST_CLIENT_ERROR_KEY = "mda:last-client-error";

export type LastClientErrorRecord = {
  message: string;
  digest?: string | null;
  at?: string;
};

export type DiagnosticContext = {
  appVersion: string;
  route: string;
  deckTitle: string | null;
  deckCardCount: number | null;
  deckFormat: string | null;
  lastClientError: string | null;
  viewport: string | null;
  userAgent: string | null;
};

export type CollectDiagnosticsInput = {
  pathname: string;
  deckTitle?: string | null;
  deckCardCount?: number | null;
  deckFormat?: string | null;
  /** Injected in tests; defaults to reading sessionStorage. */
  lastClientError?: string | null;
  viewport?: string | null;
  userAgent?: string | null;
  appVersion?: string;
};

/**
 * Drop query strings and share tokens so diagnostics never carry a secret link.
 */
export function redactRoute(pathname: string): string {
  const path = pathname.split("?")[0]?.split("#")[0] ?? "";
  return path.replace(/\/share\/[^/]+/g, "/share/[token]").slice(0, 200);
}

export function readLastClientError(
  storage: Pick<Storage, "getItem"> | null | undefined = defaultSessionStorage(),
): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LAST_CLIENT_ERROR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastClientErrorRecord;
    if (typeof parsed?.message !== "string" || !parsed.message.trim()) return null;
    const message = parsed.message.trim().slice(0, 500);
    const digest =
      typeof parsed.digest === "string" && parsed.digest.trim()
        ? ` (digest ${parsed.digest.trim().slice(0, 64)})`
        : "";
    return `${message}${digest}`;
  } catch {
    return null;
  }
}

export function captureLastClientError(
  error: { message?: string; digest?: string },
  storage: Pick<Storage, "setItem"> | null | undefined = defaultSessionStorage(),
): void {
  if (!storage) return;
  const message = (error.message ?? "Unknown error").trim().slice(0, 500);
  const record: LastClientErrorRecord = {
    message: message || "Unknown error",
    digest: error.digest ?? null,
    at: new Date().toISOString(),
  };
  try {
    storage.setItem(LAST_CLIENT_ERROR_KEY, JSON.stringify(record));
  } catch {
    // Ignore quota / private-mode failures.
  }
}

export function collectDiagnostics(input: CollectDiagnosticsInput): DiagnosticContext {
  const viewport =
    input.viewport !== undefined
      ? input.viewport
      : typeof window !== "undefined"
        ? `${window.innerWidth}x${window.innerHeight}`
        : null;
  const userAgent =
    input.userAgent !== undefined
      ? input.userAgent
      : typeof navigator !== "undefined"
        ? navigator.userAgent.slice(0, 300)
        : null;

  return {
    appVersion: input.appVersion ?? APP_VERSION_HARDENED,
    route: redactRoute(input.pathname),
    deckTitle: normalizeOptional(input.deckTitle),
    deckCardCount:
      typeof input.deckCardCount === "number" && Number.isFinite(input.deckCardCount)
        ? Math.max(0, Math.floor(input.deckCardCount))
        : null,
    deckFormat: normalizeOptional(input.deckFormat),
    lastClientError:
      input.lastClientError !== undefined
        ? normalizeOptional(input.lastClientError)
        : readLastClientError(),
    viewport,
    userAgent,
  };
}

export function formatDiagnosticsBlock(diagnostics: DiagnosticContext): string {
  const lines = [
    `App version: ${diagnostics.appVersion}`,
    `Route: ${diagnostics.route || "(unknown)"}`,
    `Deck: ${
      diagnostics.deckTitle
        ? `${diagnostics.deckTitle} (${diagnostics.deckCardCount ?? 0} cards)`
        : "(none loaded)"
    }`,
    `Format: ${diagnostics.deckFormat ?? "(n/a)"}`,
    `Viewport: ${diagnostics.viewport ?? "(n/a)"}`,
    `User-Agent: ${diagnostics.userAgent ?? "(n/a)"}`,
    `Last client error: ${diagnostics.lastClientError ?? "(none captured)"}`,
  ];
  return lines.join("\n");
}

function normalizeOptional(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 200) : null;
}

function defaultSessionStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
