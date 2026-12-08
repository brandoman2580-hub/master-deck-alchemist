export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * Parse the request body as a JSON object. Returns null for malformed JSON,
 * arrays, primitives, or an empty body so the caller can answer 400 instead of
 * letting `req.json()` throw into the generic 500 handler.
 */
// deno-lint-ignore no-explicit-any
export async function readJsonObjectBody(req: Request): Promise<Record<string, any> | null> {
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
