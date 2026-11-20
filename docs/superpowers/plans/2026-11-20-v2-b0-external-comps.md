# V2-B0 External UI Comps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce and lock approved external production comps (Figma preferred; Lovable/Stitch for exploration) for Landing, Workshop, Archives, Share, and Help before any mass restyle.

## Architecture

Design-ops gate only. No mass surface coding. Existing Stitch dumps under `design/` are exploration evidence, not approved SSoT until frames are locked and user-approved.

**Tech Stack:** Figma / Lovable / Google Stitch; MDA tokens from `docs/mda-design-tokens.md` / `app/globals.css` as implementation vocabulary.


## Instructions

1. Follow this plan task-by-task with checkbox tracking.
2. Do not skip listed guardrails or dependency stages.
3. No schema, dependency, or config changes without explicit user OK.

## Global Constraints

Inherit portfolio constraints. Additionally:

- No mass restyle PRs until comps are approved
- Map comps onto `--mda-*` — do not invent a parallel palette
- Desktop-primary (≥1280) is the primary frame; tablet drawers are secondary annotations

---

### Task 1: Inventory existing design artifacts

**Files:**
- Read: `design/stitch/sticky-word-stack/`, `design/deck-archives-stitch/`, `docs/mda-ui-retool-inventory.md`, `docs/PRD-master-deck-alchemist.md` §3
- Create: `docs/superpowers/plans/v2-b0-comps-inventory.md` (working inventory inside this stage)

- [ ] **Step 1: List current Stitch/Figma assets and gaps**

Create `docs/superpowers/plans/v2-b0-comps-inventory.md` with a table:

| Surface | Existing artifact path/URL | Status | Notes |
|---------|---------------------------|--------|-------|
| Landing | `design/stitch/sticky-word-stack/` | exploration | Not CSS-scroll SSoT |
| Workshop | (fill) | missing/partial | Build + Matchups + Combos + rails |
| Archives | `design/deck-archives-stitch/` | exploration | |
| Share | (fill) | missing | PRD crop-frame command shell |
| Help | (fill) | missing/partial | FAQ + feedback dialog |

- [ ] **Step 2: Confirm inventory against repo**

```bash
Get-ChildItem -Recurse design -File | Select-Object -ExpandProperty FullName
```

Expected: Stitch dumps present; no approved multi-surface Figma URL locked in docs yet.

- [ ] **Step 3: Commit inventory**

```bash
git add docs/superpowers/plans/v2-b0-comps-inventory.md docs/superpowers/plans/2026-11-20-v2-b0-external-comps.md
git commit -m "docs(v2-b0): comps inventory for external design gate"
```

---

### Task 2: Produce / lock approved comps pack

**Files:**
- Modify: `docs/superpowers/plans/v2-b0-comps-inventory.md` (add approved URLs)
- External: Figma file (preferred) or Lovable/Stitch project

**Interfaces:**
- Produces: locked handoff URLs per surface for B1/B2/C/D consumers

- [ ] **Step 1: Create or update frames for all five surfaces**

Minimum frames (desktop ≥1280):

1. Landing — brand-first hero + scroll chapters (Workshop, Facts, Strategist, Matchups/Combos, Archives/Share)
2. Workshop Build — deck chrome, 3 tabs, Library|Strategist rail
3. Workshop Matchups / Combos — incomplete/illegal banner placement
4. Archives — grid/list + cap banners
5. Share — MDA crop-frame preview + Import CTA
6. Help — FAQ + feedback form in modal/dialog shell

Map all colors to `--mda-*` roles (canvas, ink, cyan accent, hazard).

- [ ] **Step 2: User approval gate**

Stop and get explicit user OK. Record in inventory:

```markdown
## Approved comps (locked)

| Surface | URL (Figma/Stitch/Lovable) | node-id | Approved by | Date |
|---------|----------------------------|---------|-------------|------|
| Landing | https://... | ... | | |
| Workshop | | | | |
| Archives | | | | |
| Share | | | | |
| Help | | | | |
```

- [ ] **Step 3: Commit locked handoff table**

```bash
git add docs/superpowers/plans/v2-b0-comps-inventory.md
git commit -m "docs(v2-b0): lock approved external comps handoff URLs"
```

**Done when:** User-approved frame list linked from inventory; B1/B2 must not start mass restyle without those URLs.
