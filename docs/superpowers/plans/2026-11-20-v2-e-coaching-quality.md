# V2-E Coaching Quality Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship AI quota HUD (server-authoritative remaining), complete eval harness / 5-deck scripts, and implement V2-E0 rebuild outcome **only if** that decision plan is approved.

## Architecture

Quota chip/HUD reads server remaining; soft-block at zero with “COMM CHANNEL DEPLETED” empty. Monte Carlo / Facts remain numeric SSoT — LLM narration capped. No speculative de-RAG.

**Tech Stack:** Existing Strategist edge, `components/mda/segmented-bar.tsx`, `scripts/strategist-eval.mjs`, Jest.


## Instructions

1. Follow this plan task-by-task with checkbox tracking.
2. Do not skip listed guardrails or dependency stages.
3. No schema, dependency, or config changes without explicit user OK.

## Global Constraints

Inherit portfolio constraints. E0 rebuild code is out of scope unless `v2-e0-decision` chose (b)/(c) and rebuild plan approved.

---

### Task 1: Quota HUD

**Files:**
- Modify: Workshop chrome / Strategist panel (exact path chosen at exec: e.g. `components/mda/workshop-strategist/WorkshopStrategistPanel.tsx` or deck chrome)
- Reuse: `components/mda/segmented-bar.tsx`
- Hook/service: existing quota query if present under `hooks/` — create `hooks/queries/useAiQuota.ts` only if missing
- Test: quota HUD component test + jest-axe

- [ ] **Step 1: Failing test — renders remaining from server shape**

```tsx
it("shows remaining quota from server-authoritative AiQuota", () => {
  render(<QuotaHud quota={{ used: 3, limit: 10, remaining: 7 }} />);
  expect(screen.getByText(/7/)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run — FAIL**

- [ ] **Step 3: Implement HUD + zero state copy “COMM CHANNEL DEPLETED”**

Wire to server remaining; hazard chip when low; do not trust client-only counters as SSoT.

- [ ] **Step 4: Pass tests**

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(strategist): server-authoritative AI quota HUD"
```

---

### Task 2: Eval harness completeness + 5-deck scripts

**Files:**
- Modify/extend: `scripts/strategist-eval.mjs`, `scripts/strategist-eval/`, `docs/strategist-eval-matrix.md`
- Add: five fixture deck JSON/UUID runners under `scripts/strategist-eval/fixtures/` (or documented paths)

- [ ] **Step 1: Document five competitive decks and expected golden dimensions**

- [ ] **Step 2: Add script entry that runs all five non-interactively**

```bash
node scripts/strategist-eval.mjs --fixtures scripts/strategist-eval/fixtures
```

- [ ] **Step 3: Commit fixtures + runner**

```bash
git commit -m "test(strategist): add five-deck eval fixture harness"
```

---

### Task 3: Optional E0 outcome (skip if decision = keep hybrid / not approved)

- [ ] **Step 1: If E0 decision is (a) or missing approval — mark N/A and stop**

- [ ] **Step 2: If (b) or (c) approved — execute the dedicated rebuild plan file referenced by E0 (do not invent scope here)**

**Done when:** Quota HUD live; 5-deck harness runnable; no unauthorized de-RAG.
