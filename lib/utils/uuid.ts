const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Returns true only when `value` is a canonical RFC-4122 UUID string.
 * Guards Supabase UUID column queries from placeholder IDs like `"temp"` or `"ssr-live-deck-placeholder"`.
 */
export function isValidUuid(value: string | null | undefined): value is string {
  if (typeof value !== "string") return false;
  return UUID_REGEX.test(value.trim());
}
