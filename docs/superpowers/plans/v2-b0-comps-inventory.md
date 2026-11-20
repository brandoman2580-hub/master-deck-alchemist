## Instructions

Create an inventory of existing Stitch / Figma design artifacts for the V2‑B0 external UI comps gate. Fill the table honestly from repository evidence and link any design directories or URLs. Confirm against the `design/` tree and `docs/mda-ui-retool-inventory.md`.

- Desktop-primary: treat desktop (viewport ≥1280px) as the primary breakpoint for V2‑B0 visual work unless an artifact explicitly targets a different breakpoint.
- Token mapping: visual comps MUST be mapped to the project's design tokens (`--mda-*`). Mapping is pending a canonical SSoT approval; do not proceed with mass restyle (B1/B2) until comps are user-approved.

## Architecture

V2-B0 is a design-ops gate. Local Stitch dumps under `design/` remain exploration. Proposed production comps live in Stitch project `2772280062837337903` and must pass `stitch find screens --filter id=<id> --no-cache` before handoff.

## V2‑B0 Comps Inventory (pre-existing exploration)

| Surface | Existing artifact path / URL | Status | Notes |
|--------:|-----------------------------|:------:|-------|
| Landing | `design/stitch/sticky-word-stack/` | exploration | Legacy Stitch dump; superseded by proposed Landing screen below for light HUD. |
| Workshop | (local design/ empty) | proposed | See Proposed comps table (Build + Matchups/Combos). |
| Archives | `design/deck-archives-stitch/` | exploration | Legacy dump; superseded by proposed Archives screen below. |
| Share | (local design/ empty) | proposed | See Proposed comps table. |
| Help | (local design/ empty) | proposed | See Proposed comps table. |

## Proposed comps (pending approval)

Stitch project: `2772280062837337903`  
Verified 2026-11-20 via `stitch find screens --project 2772280062837337903 --filter id=<screenId> --no-cache` (each id returned).

| Surface | URL | node-id | Title | Approved by | Date |
|---------|-----|---------|-------|-------------|------|
| Landing | https://stitch.withgoogle.com/projects/2772280062837337903?node-id=d7eb72b1852c4dbda8e43710108d7810 | `d7eb72b1852c4dbda8e43710108d7810` | Master Deck Alchemist - Light Tactical HUD Landing Page | *(pending)* | |
| Workshop Build | https://stitch.withgoogle.com/projects/2772280062837337903?node-id=52e1fc6773cd4901a73c8d9b5692a033 | `52e1fc6773cd4901a73c8d9b5692a033` | Workshop Build — Light Tactical Avionics HUD | *(pending)* | |
| Workshop Matchups/Combos | https://stitch.withgoogle.com/projects/2772280062837337903?node-id=b5241ab0d4dc4bf98ae2dbffdf7279c9 | `b5241ab0d4dc4bf98ae2dbffdf7279c9` | Workshop — Matchups & Combos Analytics View | *(pending)* | |
| Archives | https://stitch.withgoogle.com/projects/2772280062837337903?node-id=63efce09dce449378b607034633ea9e0 | `63efce09dce449378b607034633ea9e0` | Deck Archives — Light Tactical Avionics HUD | *(pending)* | |
| Share | https://stitch.withgoogle.com/projects/2772280062837337903?node-id=65594a5bc55947d48fbf4debc300db85 | `65594a5bc55947d48fbf4debc300db85` | Public Share Deck Preview — Master Deck Alchemist | *(pending)* | |
| Help | https://stitch.withgoogle.com/projects/2772280062837337903?node-id=935dac34029c485e97d68a356b08ea5f | `935dac34029c485e97d68a356b08ea5f` | Master Deck Alchemist - Help Hub Modal | *(pending)* | |

## Token mapping note

Prompts requested PRD light MDA roles (`--mda-bg` `#e6e9ea`, surfaces, ink, chrome `#425969`, cyan `#38d6ff` interactive-only, sky CTA `#7ec8e8` + cta-ink, hazard). Stitch may rematerialize some roles into its own theme — on approval, lock which hex values become SSoT for V2-D reconciliation against `app/globals.css`.

## Confirmation steps taken
- Inspected `design/` tree (Landing + Archives exploration dumps only).
- Created six DESKTOP screens in project `2772280062837337903`.
- Verified each screen id with `stitch find screens --filter id=<id> --no-cache` before recording URLs.

## Gate

**Do not start V2-B1 / V2-B2 mass restyle until Approved by is filled for the surfaces those stages need.**

## Dev Notes
- Docs-only product-repo change for this gate. Screen binaries live in Stitch, not git.
