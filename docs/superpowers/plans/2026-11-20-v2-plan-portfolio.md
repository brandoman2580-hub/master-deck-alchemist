# MDA v2 Implementation Plan Portfolio

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement each stage plan task-by-task.

**Goal:** Separate [docs/PRD-master-deck-alchemist.md](../../PRD-master-deck-alchemist.md) §6.2 into discrete, reviewable plans that each produce testable software (or a design artifact), starting with V2-A.

## Architecture

One plan file per stage under `docs/superpowers/plans/`. Do not collapse B–G into a single megaplan. Code changes never skip B0 comps approval for mass restyle, or E0 for de-RAG/major Strategist rebuild.

**Tech Stack:** Next.js App Router, Tailwind/`--mda-*` tokens, TanStack Query + IndexedDB, Zustand `liveDeckStore`, Supabase, Groq Strategist (Facts Brain + hybrid RAG until E0), Jest/RTL/jest-axe, Storybook CI, Playwright (V2-G).


## Instructions

1. Follow this plan task-by-task with checkbox tracking.
2. Do not skip listed guardrails or dependency stages.
3. No schema, dependency, or config changes without explicit user OK.

## Global Constraints

- Formats: `TCG` | `Master Duel` only; OCG reserved post-v2
- Soft auth + progressive coaching: Facts on incomplete lists with honest banners; Strategist auth + warn-not-hard-block mid-tune
- No schema / dependency / config changes without explicit in-session OK
- Presentation components must not import `@supabase/supabase-js`
- Visual SSoT: approved Figma/Lovable/Stitch comps mapped to `--mda-*` — no vibe-coded mass restyle
- Prefer native `<dialog showModal()>`; CSS scroll-driven landing with `@supports` + IO fallback; Forced Colors; reduced-motion opt-in for spatial motion
- No `⌘K`, no Redis, no Playwright replacing Jest, no dual-write Context+Zustand live deck
- Verify: `npm run lint && npm run build` (+ Jest / a11y / Storybook when touched)

## File map

| Plan file | Stage | Produces |
|-----------|-------|----------|
| [2026-11-20-v2-a-as-built-freeze.md](./2026-11-20-v2-a-as-built-freeze.md) | V2-A | Drift checklist + freeze notes (no product code) |
| [2026-11-20-v2-b0-external-comps.md](./2026-11-20-v2-b0-external-comps.md) | V2-B0 | Approved comps pack + handoff URLs |
| [2026-11-20-v2-b1-share-progressive-coaching.md](./2026-11-20-v2-b1-share-progressive-coaching.md) | V2-B1 | Share MDA shell + progressive Facts/Strategist UX |
| [2026-11-20-v2-b2-awwwards-landing.md](./2026-11-20-v2-b2-awwwards-landing.md) | V2-B2 | Brand-first scroll landing per comps |
| [2026-11-20-v2-c-help-dialog-gaps.md](./2026-11-20-v2-c-help-dialog-gaps.md) | V2-C | Native-dialog / form polish gaps only |
| [2026-11-20-v2-d-visual-fine-tune.md](./2026-11-20-v2-d-visual-fine-tune.md) | V2-D | Spacing/type/hover agreement vs comps |
| [2026-11-20-v2-e0-strategist-next-gen.md](./2026-11-20-v2-e0-strategist-next-gen.md) | V2-E0 | Decision + dedicated rebuild plan (design gate) |
| [2026-11-20-v2-e-coaching-quality.md](./2026-11-20-v2-e-coaching-quality.md) | V2-E | Quota HUD + harness; E0 code only if approved |
| [2026-11-20-v2-f-combo-value.md](./2026-11-20-v2-f-combo-value.md) | V2-F | Analytics sink + remaining combo honesty gaps |
| [2026-11-20-v2-g-release.md](./2026-11-20-v2-g-release.md) | V2-G | Playwright smokes, NOT_LIVE undeploy, prod smoke |

## Dependency graph

```mermaid
flowchart TD
  A[V2-A As-built freeze] --> B0[V2-B0 External comps]
  B0 --> B1[V2-B1 Share plus progressive coaching]
  B0 --> B2[V2-B2 Awwwards landing]
  B1 --> D[V2-D Visual fine-tune]
  B2 --> D
  C[V2-C Help gaps] --> D
  A --> C
  D --> E[V2-E Coaching quality]
  A --> E0[V2-E0 Strategist design]
  E0 -.->|if rebuild approved| E
  B1 --> F[V2-F Combo value]
  E --> G[V2-G Release]
  F --> G
  D --> G
```

## Execution order

1. Complete V2-A (docs only).
2. Expand and execute **one** next plan at a time (B0 design next for visual trains; C can run in parallel after A).
3. Offer Subagent-Driven vs Inline Execution per stage.

## Durable freeze record

- [docs/v2-a-as-built-freeze-checklist.md](../../v2-a-as-built-freeze-checklist.md)
