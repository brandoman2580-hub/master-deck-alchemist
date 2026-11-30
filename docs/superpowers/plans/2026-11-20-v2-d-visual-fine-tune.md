# V2-D Visual Fine-Tune Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align spacing, typography, hover, and glass/surface treatment with approved B0 comps across Landing, Workshop, Archives, Share, and Help — **zero new product behavior**.

## Architecture

Token and utility-only changes. Reconcile `docs/mda-design-tokens.md` hex values with `app/globals.css` where V2-A recorded drift. Prefer comps → tokens → components; no new routes or coaching logic.

**Tech Stack:** Tailwind, `app/globals.css`, Orbitron/`--font-heading`, MDA atoms (`ClipButton`, frames, chips).


## Instructions

1. Follow this plan task-by-task with checkbox tracking.
2. Do not skip listed guardrails or dependency stages.
3. No schema, dependency, or config changes without explicit user OK.

## Global Constraints

Inherit portfolio constraints. Depends on B1/B2/C surfaces closed enough to fine-tune. **Zero new product behavior.**

---

### Task 1: Reconcile token doc vs globals.css

**Files:**
- Modify: `app/globals.css` and/or `docs/mda-design-tokens.md` (pick comps as SSoT for hex)
- Read: `docs/v2-a-as-built-freeze-checklist.md` drift notes

- [ ] **Step 1: Diff PRD/token doc vs live CSS**

```bash
rg -n "--mda-bg:|--mda-cyan:|--mda-ink:" app/globals.css docs/mda-design-tokens.md docs/PRD-master-deck-alchemist.md
```

- [ ] **Step 2: Record chosen SSoT hex per role (comps win)**

- [ ] **Step 3: Update CSS and/or docs to match; no component logic changes**

- [ ] **Step 4: Visual smoke on `/`, `/workshop`, `/deck-archives`, `/share/[token]`**

- [ ] **Step 5: Commit**

```bash
git commit -m "fix(tokens): reconcile MDA token values with approved comps"
```

---

### Task 2: Spacing / type / hover agreement pass

**Files:**
- Modify: touched surface components only (Landing, Workshop chrome, Archives cards, Share, Help) — list exact paths during execution from comps delta
- Stories: update co-located CSF3 stories if atoms change visually

- [ ] **Step 1: Checklist of visual deltas from comps (spacing, type scale, hover scale)**

- [ ] **Step 2: Apply CSS/Tailwind-only fixes; ClipButton hover `scale-[1.01]` / active `scale-[0.99]` under `prefers-reduced-motion: no-preference`

- [ ] **Step 3: Run Storybook tests if `components/**` changed**

```bash
npm run test:storybook
npm run lint
```

- [ ] **Step 4: Commit**

```bash
git commit -m "style(mda): visual fine-tune surfaces to match approved comps"
```

**Done when:** Comps agreement on spacing/type/hover; no behavior changes; token doc and CSS agree.
