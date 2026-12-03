import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isUuid, readJsonObjectBody } from "../request-guards.ts";

function post(body: string): Request {
  return new Request("http://localhost/functions/v1/strategist", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

Deno.test("readJsonObjectBody returns the parsed object for the T-03 request", async () => {
  const body = await readJsonObjectBody(
    post(
      JSON.stringify({
        action: "chat",
        deck_id: "00000000-0000-4000-8000-000000000001",
        user_query: "How many cards?",
      }),
    ),
  );
  assertEquals(body?.action, "chat");
  assertEquals(body?.deck_id, "00000000-0000-4000-8000-000000000001");
});

Deno.test("readJsonObjectBody returns null instead of throwing on malformed bodies", async () => {
  // A console fetch with an object body sends the string "[object Object]".
  assertEquals(await readJsonObjectBody(post("[object Object]")), null);
  assertEquals(await readJsonObjectBody(post("")), null);
  assertEquals(await readJsonObjectBody(post("[1,2]")), null);
  assertEquals(await readJsonObjectBody(post("null")), null);
  assertEquals(await readJsonObjectBody(post('"chat"')), null);
});

Deno.test("isUuid accepts deck ids and rejects placeholders that would 500 in Postgres", () => {
  assertEquals(isUuid("00000000-0000-4000-8000-000000000001"), true);
  assertEquals(isUuid("550E8400-E29B-41D4-A716-446655440000"), true);
  assertEquals(isUuid("ssr-live-deck-placeholder"), false);
  assertEquals(isUuid("temp"), false);
  assertEquals(isUuid(""), false);
  assertEquals(isUuid(42), false);
  assertEquals(isUuid(undefined), false);
});
