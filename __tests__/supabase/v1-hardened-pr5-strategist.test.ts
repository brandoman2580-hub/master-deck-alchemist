/**
 * Migration smoke for Strategist call-log (PR5).
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(__dirname, "..", "..");

function readMigration(name: string): string {
  return fs.readFileSync(
    path.join(ROOT, "supabase", "migrations", name),
    "utf8",
  );
}

describe("v1 Hardened PR5 strategist_call_log migration", () => {
  const sql = readMigration("20261130200000_strategist_call_log.sql");

  it("creates strategist_call_log with user_id + cache_key", () => {
    expect(sql).toMatch(/create table if not exists public\.strategist_call_log/i);
    expect(sql).toMatch(/user_id uuid not null/i);
    expect(sql).toMatch(/cache_key text not null/i);
    expect(sql).toMatch(/enable row level security/i);
  });

  it("does not drop live decks or combo tables here", () => {
    expect(sql).not.toMatch(/drop table.*decks/i);
  });
});
