/**
 * PR 3 schema additive — migration + RPC contract guards (file-level).
 * Live apply is verified separately via supabase db push / documented dry-run.
 */

import { readFileSync } from "fs";
import { join } from "path";

const migrationsDir = join(process.cwd(), "supabase/migrations");

function readMigration(name: string): string {
  return readFileSync(join(migrationsDir, name), "utf8");
}

describe("PR3 drop_combo_surfaces migration", () => {
  const sql = readMigration("20261130140000_drop_combo_surfaces.sql");

  it("drops deck_combo_lines and combo_templates only", () => {
    expect(sql).toMatch(/drop table if exists public\.deck_combo_lines/i);
    expect(sql).toMatch(/drop table if exists public\.combo_templates/i);
    expect(sql).not.toMatch(/drop table.*\bdecks\b/i);
    expect(sql).not.toMatch(/drop table.*\bcards\b/i);
    expect(sql).not.toMatch(/truncate/i);
  });
});

describe("PR3 card_intelligence migration", () => {
  const sql = readMigration("20261130140100_card_intelligence.sql");

  it("creates card_intelligence with role/lock bitmasks and RLS select", () => {
    expect(sql).toMatch(/create table if not exists public\.card_intelligence/i);
    expect(sql).toContain("role_bitmask");
    expect(sql).toContain("lock_bitmask");
    expect(sql).toContain("utility_score");
    expect(sql).toMatch(/enable row level security/i);
    expect(sql).toMatch(/card_intelligence_select_public/i);
    expect(sql).toMatch(/card_strategy_weights/i);
  });
});

describe("PR3 replacement + save RPCs migrations", () => {
  const deckHashSql = readMigration(
    "20261130140200_replacement_and_save_rpcs.sql",
  );
  const replacementSql = readMigration(
    "20261130140210_get_replacement_candidates.sql",
  );
  const saveSql = readMigration("20261130140220_save_deck_atomic.sql");
  const grantReplacementSql = readMigration(
    "20261130140231_grant_replacement_candidates.sql",
  );
  const grantSaveSql = readMigration("20261130140233_grant_save_deck_atomic.sql");

  it("adds optional decks.deck_hash without wiping decks", () => {
    expect(deckHashSql).toMatch(/add column if not exists deck_hash/i);
    expect(deckHashSql).not.toMatch(/drop table.*decks/i);
  });

  it("defines get_replacement_candidates with auth + role mask filter", () => {
    expect(replacementSql).toMatch(
      /create or replace function public\.get_replacement_candidates/i,
    );
    expect(replacementSql).toContain("p_needed_role_mask");
    expect(replacementSql).toContain("p_avoid_lock_mask");
    expect(replacementSql).toContain("auth.uid()");
    expect(replacementSql).toContain("card_intelligence");
    expect(replacementSql).toContain("master_duel_banlist");
  });

  it("defines save_deck_atomic over decks.cards JSON (no wipe)", () => {
    expect(saveSql).toMatch(/create or replace function public\.save_deck_atomic/i);
    expect(saveSql).toContain("p_cards_json");
    expect(saveSql).not.toMatch(/create table.*deck_cards/i);
  });

  it("grants execute to authenticated only", () => {
    expect(grantReplacementSql).toMatch(
      /grant execute on function public\.get_replacement_candidates/i,
    );
    expect(grantSaveSql).toMatch(
      /grant execute on function public\.save_deck_atomic/i,
    );
    expect(grantReplacementSql).toMatch(/to authenticated/i);
    expect(grantSaveSql).toMatch(/to authenticated/i);
  });

  it("aligns get_replacement_candidates RETURN QUERY column casts with returns table types", () => {
    const fixSql = readMigration(
      "20261204120000_fix_get_replacement_candidates_types.sql",
    );
    expect(fixSql).toMatch(
      /create or replace function public\.get_replacement_candidates/i,
    );
    expect(fixSql).toContain("c.id::bigint as card_id");
    expect(fixSql).toContain("c.name::text as name");
    expect(fixSql).toContain("ci.role_bitmask::integer as role_bitmask");
    expect(fixSql).toContain("ci.lock_bitmask::integer as lock_bitmask");
    expect(fixSql).toContain("ci.utility_score::smallint as utility_score");
    expect(fixSql).toContain("c.archetype::text as archetype");
    expect(fixSql).toMatch(/grant execute on function public\.get_replacement_candidates/i);
  });
});

describe("PR3 combo data-layer stoppage", () => {
  it("combo-templates loader is a no-op", async () => {
    const { loadComboTemplates } = await import(
      "@/lib/engine/combo-templates"
    );
    await expect(loadComboTemplates("TCG", "Snake-Eye")).resolves.toEqual([]);
  });

  it("deck-combo-lines list returns empty without querying", async () => {
    const { listDeckComboLines } = await import(
      "@/lib/data/deck-combo-lines"
    );
    await expect(listDeckComboLines("deck-1")).resolves.toEqual([]);
  });
});
