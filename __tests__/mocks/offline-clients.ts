/**
 * Offline Supabase + Groq stubs for Jest.
 * Guarantees zero network I/O when Strategist guardrail tests run.
 */

export type OfflineGroqCall = {
  model: string;
  messages: unknown[];
  max_tokens?: number;
  temperature?: number;
};

/**
 * In-memory Groq client: records calls, never hits the network.
 */
export function createOfflineGroqMock(options?: {
  responseText?: string;
  failWithStatus?: number;
}) {
  const calls: OfflineGroqCall[] = [];
  const responseText =
    options?.responseText ??
    JSON.stringify({ advice: "stub", recommendations: [] });

  return {
    calls,
    get callCount() {
      return calls.length;
    },
    async chatCompletionsCreate(body: OfflineGroqCall): Promise<{
      ok: boolean;
      status: number;
      json: () => Promise<unknown>;
    }> {
      calls.push(body);
      if (options?.failWithStatus) {
        return {
          ok: false,
          status: options.failWithStatus,
          json: async () => ({
            error: { message: "upstream stub failure" },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: responseText } }],
          usage: { total_tokens: 42 },
        }),
      };
    },
  };
}

/**
 * Minimal Supabase client stub: no fetch, no realtime.
 */
export function createOfflineSupabaseMock(options?: {
  userId?: string | null;
  candidates?: { cardId: string; name?: string }[];
}) {
  const userId = options?.userId ?? null;
  const candidates = options?.candidates ?? [];

  return {
    auth: {
      async getUser() {
        if (!userId) {
          return { data: { user: null }, error: null };
        }
        return {
          data: { user: { id: userId, email: "stub@test.local" } },
          error: null,
        };
      },
    },
    rpc: async (fn: string, _args?: Record<string, unknown>) => {
      if (fn === "get_replacement_candidates") {
        return { data: candidates, error: null };
      }
      return { data: null, error: { message: `unmocked rpc: ${fn}` } };
    },
    from: (_table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }),
  };
}
