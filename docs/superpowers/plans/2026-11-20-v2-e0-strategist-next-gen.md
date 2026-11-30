# V2-E0 Strategist Next-Gen Design Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Inventory hybrid RAG vs Facts-only paths, define community-shaped UI actionables, choose keep / Facts-only / budgeted hybrid, and write a dedicated rebuild plan — **no Strategist rebuild code in this stage**.

## Architecture

Design gate only. Live coach remains Facts Brain + hybrid RAG until a separate post-E0 plan is approved.

**Tech Stack:** Docs + read-only inspection of `supabase/functions/strategist/`, eval matrix under `docs/strategist-eval-matrix.md`.


## Instructions

1. Follow this plan task-by-task with checkbox tracking.
2. Do not skip listed guardrails or dependency stages.
3. No schema, dependency, or config changes without explicit user OK.

## Global Constraints

Inherit portfolio constraints. **No de-RAG or major coach UX rewrite code until this gate’s decision plan is approved.**

---

### Task 1: Inventory live RAG vs Facts paths

**Files:**
- Read: `supabase/functions/strategist/` (`rag-retrieval.ts`, `synergy-retrieval.ts`, packing/prompt files), `docs/strategist-optimization-plan.md`, `docs/strategist-eval-matrix.md`
- Create: `docs/superpowers/plans/v2-e0-strategist-inventory.md`

- [ ] **Step 1: Map request flow**

Document:

| Path | Entry file | When used | Failure mode players feel |
|------|------------|-----------|---------------------------|
| Facts snippet packing | | always/modes | |
| Synergy RAG | `synergy-retrieval.ts` | | |
| Hybrid RAG | `rag-retrieval.ts` | | |
| Refusal / poison | | | |

- [ ] **Step 2: Confirm with ripgrep**

```bash
rg -n "rag|synergy|retrieve|factsSnippet" supabase/functions/strategist -g "*.ts"
```

- [ ] **Step 3: Commit inventory**

```bash
git commit -m "docs(v2-e0): inventory Strategist RAG vs Facts paths"
```

---

### Task 2: Define player jobs + UI actionables

**Files:**
- Modify: `docs/superpowers/plans/v2-e0-strategist-inventory.md` (add jobs section)

- [ ] **Step 1: Write JTBD list**

Minimum actionables (PRD):

1. Apply tune (copy-count suggestion)
2. Open Matchups tab
3. Open Combos tab
4. Copy package / soft CTA payloads (`softCta?: "matchups" | "combos"`)

- [ ] **Step 2: Map each to current UI affordance or gap**

- [ ] **Step 3: Commit**

```bash
git commit -m "docs(v2-e0): strategist player jobs and UI actionables"
```

---

### Task 3: Decision + dedicated plan

**Files:**
- Create: `docs/superpowers/plans/2026-11-20-v2-e0-decision.md` (or dated decision record)
- Create (only after decision): dedicated rebuild plan path named in the decision (e.g. `docs/superpowers/plans/YYYY-MM-DD-strategist-rebuild.md`) — **empty/not started until choice made with user**

- [ ] **Step 1: Propose decision options with eval criteria**

(a) Keep tightened hybrid RAG  
(b) Facts + rules-only retrieval  
(c) Hybrid with hard RAG budget  

Each option lists: eval metrics from `docs/strategist-eval-matrix.md`, latency/cost, player-visible failure modes.

- [ ] **Step 2: Stop for explicit user choice (a/b/c)**

- [ ] **Step 3: Record decision; if (b) or (c), draft dedicated rebuild plan header only after approval to proceed writing it**

- [ ] **Step 4: Commit decision record**

```bash
git commit -m "docs(v2-e0): strategist next-gen decision record"
```

**Done when:** Inventory + jobs + locked (a/b/c) decision exist; no rebuild code merged under this stage.
