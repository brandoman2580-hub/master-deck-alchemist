# v1 Hardened PR 1 — Combo entrypoint catalog

Scan date: 2026-11-30 (America/Los_Angeles)  
Branch: `cursor/v1-hardened-pr1-branch-hygiene-6e51`  
Scope: **catalog + remove only dead entrypoints**. Live Workshop Combos UI / `deck_combo_lines` / Facts Brain templates stay until later stacked PRs. **No schema wipe. No design changes.**

## Architecture

Inventory for stacked v1 Hardened PR 1 (branch hygiene). Separates **dead** combo entrypoints safe to delete now from **live** surfaces deferred to PR 2 (tests), PR 3 (schema/templates), and later UI prune PRs. Does not change product routes, tokens, or migrations.

## Instructions

1. Treat this file as the PR 1 catalog of record for combo entrypoints.
2. Do not remove paths listed under **Live** in this PR.
3. Remote undeploy of `combo-compiler` (if still deployed) is ops follow-up, not a schema migration.

## Removed in this PR (dead; zero app importers)

| Path | Role | Evidence | Disposition |
|------|------|----------|-------------|
| `lib/api/comboCompiler.ts` | Browser client for `combo-compiler` edge | No imports of `compileCombosForDeck` / `explainComboLine` / module path | **DELETED** |
| `supabase/functions/combo-compiler/**` | Edge compile/explain endpoint | Only referenced by dead client + `config.toml` | **DELETED** (source) |
| `supabase/config.toml` `[functions.combo-compiler]` | Local/deploy wiring | Pointed at deleted entrypoint | **REMOVED** |

**Follow-up (ops, not this PR):** if `combo-compiler` is still deployed on project `izshwywgfaozmisedwxm`, undeploy remotely in a later ops pass. Repo no longer ships the source.

## Live — keep until later PRs (do not remove in PR 1)

| Path | Role | Consumers | Planned removal |
|------|------|-----------|-----------------|
| Workshop Combos tab (`workshop-shell` / `workshop-client`) | Product tab | Active UI | Later prune (UI) |
| `components/mda/workshop-combos-pane.tsx` | Combos pane | Workshop | Later prune |
| `components/mda/combo-board.tsx` + `combo-board-layout.ts` | Board UI | Combos pane | Later prune |
| `hooks/queries/useDeckComboLines.ts` | TanStack query | Combos pane | Later prune |
| `lib/data/deck-combo-lines.ts` | Persistence CRUD | Hook | PR 3 (stop usage / drop table) |
| `lib/combos/deck-combo-graph.ts` (+ ash helpers) | Graph model | Board + data layer | With UI prune |
| `lib/engine/combos.ts` | Template validate/compile | get-facts, board, tests | PR 3+ (Facts Brain pivot) |
| `lib/engine/combo-templates.ts` | Load `combo_templates` | get-facts + hook | PR 3 |
| `supabase/functions/_shared/engine/combos.ts` | Deno mirror | Strategist get-facts-edge | With engine prune |
| `supabase/migrations/*combo*` | History | Migrations stay | Additive drop only in PR 3 |
| Jest / Storybook under `__tests__/**` + `*.stories.*` for combos | Coverage | CI | Quarantine/remove in **PR 2** |

## Explicitly out of PR 1

- Dropping `deck_combo_lines` / `combo_templates` (schema) — **PR 3**
- Quarantining combo Jest suites — **PR 2**
- Removing Workshop Combos tab / redesign — later UI PRs; **no design/theme work here**
- Hard-reset to `master` — **forbidden**
