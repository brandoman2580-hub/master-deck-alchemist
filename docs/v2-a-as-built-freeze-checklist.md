# V2-A As-built Freeze Checklist

**Date:** 2026-11-20  
**PRD:** [docs/PRD-master-deck-alchemist.md](./PRD-master-deck-alchemist.md)  
**Plan:** [docs/superpowers/plans/2026-11-20-v2-a-as-built-freeze.md](./superpowers/plans/2026-11-20-v2-a-as-built-freeze.md)  
**Scope:** Read-only verification. No product/runtime code changed in V2-A.

## Instructions

1. Treat this checklist as the V2-A freeze record.
2. Do not change product/runtime code under V2-A.
3. Route drifts to the listed owner stages.

## Dev Notes

Verified 2026-11-20 against Workshop IA, tokens, cache matrix, and Strategist eligibility.

Status values: `aligned` | `drift`

| # | Expectation | Status | Evidence | Owner stage |
|---|-------------|--------|----------|-------------|
| 1 | Workshop top tabs = `build \| matchups \| combos` | **aligned** | `app/workshop/workshop-shell.tsx` — `WorkshopShellTab = "build" \| "matchups" \| "combos"`; tab list labels Build / Matchups / Combos | — |
| 2 | Build rail = `library \| strategist` only (not top-level tabs) | **aligned** | `components/mda/workshop-build-pane.tsx` — `BrowserTab = "library" \| "strategist"`; tablist ids `workshop-browser-library` / `workshop-browser-strategist` | — |
| 3 | `--mda-*` tokens present in `app/globals.css` and documented in `docs/mda-design-tokens.md` | **aligned** (vocabulary) / **drift** (hex values) | Vocabulary present: `--mda-bg`, `--mda-cyan`, etc. in both files. **Hex drift:** docs/PRD list `--mda-bg: #e6e9ea`, `--mda-cyan: #38d6ff`; live `app/globals.css` uses `--mda-bg: #e6eef3`, `--mda-cyan: #0c6e8a` | **V2-D** (comps reconcile tokens) |
| 4 | Catalog = TanStack Query + IndexedDB; live deck = Zustand only; Facts = shared Query by `deckHash`+`deckFormat` | **aligned** | `docs/v2-client-cache-matrix.md`; catalog via `lib/query/card-library.ts`; live deck `store/liveDeckStore.ts` + `lib/deck/live-deck-session.ts`; Facts `hooks/useWorkshopFacts.ts` key `workshopFactsQueryKey(deckHash, deckFormat, banlistEpoch)` | — |
| 5 | Soft auth: guest Strategist → Login CTA | **aligned** | `components/mda/workshop-strategist/WorkshopStrategistPanel.tsx` — `if (!isAuthenticated)` renders Log in + `openLoginModal()` | — |
| 6 | Progressive coaching: Facts on incomplete; Strategist warn-not-hard-block | **drift** | Facts hard-gated: `hooks/useWorkshopFacts.ts` `enabled = currentDeck.mainDeck.length >= 40`. Strategist hard-blocks: `evaluateAssistantEligibility` → `requirePersisted: true` + size/rename/legal errors in `lib/engine/legality.ts`; panel early-returns when `!eligibility.ok` and gates input with `isReady = isAuthenticated && eligibility.ok` | **V2-B1** |
| 7 | Formats live: TCG \| Master Duel only in type/UI contract | **aligned** | `types/deck.ts` — `DeckFormat = "TCG" \| "Master Duel"` (OCG not in union) | — |

## Explicit non-actions (V2-A)

- No restyle, Strategist architecture change, or OCG work
- No schema / dependency / config changes
- Progressive coaching fix deferred to **V2-B1**
- Token hex reconciliation deferred to **V2-D** (after B0 comps)

## Next stages

1. [V2-B0 External comps](./superpowers/plans/2026-11-20-v2-b0-external-comps.md) — design gate before mass restyle  
2. [V2-B1 Share + progressive coaching](./superpowers/plans/2026-11-20-v2-b1-share-progressive-coaching.md) — owns row 6 drift  
3. Parallel after A: [V2-C Help dialog gaps](./superpowers/plans/2026-11-20-v2-c-help-dialog-gaps.md)
