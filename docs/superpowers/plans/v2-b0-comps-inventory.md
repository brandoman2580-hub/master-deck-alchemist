## Instructions

Create an inventory of existing Stitch / Figma design artifacts for the V2‑B0 external UI comps gate. Fill the table honestly from repository evidence and link any design directories or URLs. Confirm against the `design/` tree and `docs/mda-ui-retool-inventory.md`.

- Desktop-primary: treat desktop (viewport ≥1280px) as the primary breakpoint for V2‑B0 visual work unless an artifact explicitly targets a different breakpoint.
- Token mapping: visual comps MUST be mapped to the project's design tokens (`--mda-*`). Mapping is pending a canonical SSoT Figma file and comps approval; do not proceed with visual implementation until the SSoT/tokens are confirmed.

## V2‑B0 Comps Inventory

| Surface | Existing artifact path / URL | Status | Notes |
|--------:|-----------------------------|:------:|-------|
| Landing | `design/stitch/sticky-word-stack/` | exploration | Stitch prototype + screenshot present; not an approved multi-surface Figma SSoT. |
| Workshop | (no design asset) | missing/partial | No Stitch/Figma for Workshop surfaces in `design/`. Code components exist (see `docs/mda-ui-retool-inventory.md` §C) but visual comps missing. |
| Archives | `design/deck-archives-stitch/` | exploration | Stitch demo + screenshot present. |
| Share | (no design asset) | missing | Share slate replacement is discussed in PRD/docs but no Stitch or Figma file found. |
| Help | (no design asset) | missing/partial | Help hub is specified in docs (2c stub) but there is no approved multi-surface Figma URL locked in repo. |

## Confirmation steps taken
- Inspected `design/` tree: found Stitch outputs for Landing (`sticky-word-stack`) and Archives (`deck-archives-stitch`) but no Workshop / Share / Help comps.
- Cross-checked `docs/mda-ui-retool-inventory.md` for component & surface coverage (Sections A–I). Docs confirm code components exist for Workshop/Share/Help but visual designs are not present under `design/`.
- No approved multi-surface Figma URL was found in `docs/` or top-level PRD §3.

## Recommendations / Gaps
- Create a single source-of-truth Figma file (multi-page) and add its canonical URL to `docs/mda-ui-retool-inventory.md` and `docs/.tracked` when approved.
- Prioritize Workshop surface comps (Build, Matchups, Combos, Library, Strategist) for V2‑B0 visual pass.

## Dev Notes
- This is a docs-only change for the external design gate. See `.superpowers/sdd/task-1-report.md` for full task report.

