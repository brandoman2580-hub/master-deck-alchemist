# V2-A As-built Freeze Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Freeze current Workshop IA, tokens, and cache ownership as verified law; publish a short drift checklist without restyling or coaching architecture changes.

## Architecture

Read-only verification against PRD §§1–4 and §6.2 V2-A. Record each row as `aligned` | `drift` with `owner-stage` for drifts. No product/runtime code changes.

**Tech Stack:** Docs only — Markdown checklists under `docs/` and this plan file.


## Instructions

1. Follow this plan task-by-task with checkbox tracking.
2. Do not skip listed guardrails or dependency stages.
3. No schema, dependency, or config changes without explicit user OK.

## Global Constraints

Inherit portfolio Global Constraints. Additionally for V2-A:

- No drive-by refactors
- No restyle, Strategist architecture changes, or OCG
- No schema, dependency, or config changes

---

### Task 1: Publish durable freeze checklist

**Files:**
- Create: `docs/v2-a-as-built-freeze-checklist.md`
- Read: `docs/PRD-master-deck-alchemist.md`, `docs/mda-design-tokens.md`, `docs/v2-client-cache-matrix.md`, `app/workshop/workshop-shell.tsx`, `components/mda/workshop-build-pane.tsx`, `app/globals.css`, `store/liveDeckStore.ts`, `hooks/useWorkshopFacts.ts`, `lib/engine/legality.ts`, `components/mda/workshop-strategist/WorkshopStrategistPanel.tsx`, `types/deck.ts`

**Interfaces:**
- Consumes: PRD V2-A execution prompt
- Produces: checklist rows with status + evidence paths + owner-stage

- [x] **Step 1: Create checklist scaffold with seven expected rows**

Rows:

1. Workshop top tabs = `build | matchups | combos`
2. Build rail = `library | strategist` only (not top-level tabs)
3. `--mda-*` tokens present in `app/globals.css` and documented in `docs/mda-design-tokens.md`
4. Catalog = TanStack Query + IndexedDB; live deck = Zustand only; Facts = shared Query by `deckHash`+`deckFormat`
5. Soft auth: guest Strategist → Login CTA
6. Progressive coaching: Facts on incomplete; Strategist warn-not-hard-block
7. Formats live: TCG | Master Duel only in UI selector

- [x] **Step 2: Verify each row against code (read-only)**

```bash
rg -n "WorkshopShellTab|build|matchups|combos" app/workshop/workshop-shell.tsx
rg -n "BrowserTab|library|strategist" components/mda/workshop-build-pane.tsx
rg -n "--mda-bg|--mda-cyan" app/globals.css docs/mda-design-tokens.md
rg -n "liveDeckStore|useWorkshopFacts|evaluateAssistantEligibility|mainDeck.length" store hooks lib components -g "*.{ts,tsx}"
rg -n "DeckFormat" types/deck.ts
```

Expected:

- Rows 1–5, 7 → `aligned`
- Row 6 → `drift` (hard-block + Facts `>= 40`); `owner-stage: V2-B1`
- Note any token **value** mismatches between docs and `globals.css` as `drift` with `owner-stage: V2-D` (vocabulary present; hex may differ)

- [x] **Step 3: Fill checklist statuses and commit freeze artifacts only**

```bash
git add docs/v2-a-as-built-freeze-checklist.md docs/superpowers/plans/
git commit -m "docs(v2-a): as-built freeze checklist and stage plan portfolio"
```

**Done when:** Checklist committed; no runtime files changed; drift owners cite V2-B1 (and V2-D for token hex if needed).
