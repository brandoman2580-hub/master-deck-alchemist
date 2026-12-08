# V2-F Combo Value Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish combo player value: hand → steps → endboard graph with killers/chokes, honest empty states, and an analytics sink for combo interactions. No invented lines.

## Architecture

Combos pane already shares Facts via `useWorkshopFacts` / `lib/combos/*`. This stage adds analytics events and any honesty gaps not covered by V2-B1 banners.

**Tech Stack:** Existing combo graph (`combo-board.tsx`, `lib/combos/deck-combo-graph.ts`), TanStack Query, lightweight analytics sink (existing project pattern — no new vendor without OK).


## Instructions

1. Follow this plan task-by-task with checkbox tracking.
2. Do not skip listed guardrails or dependency stages.
3. No schema, dependency, or config changes without explicit user OK.

## Global Constraints

Inherit portfolio constraints. Depends on B1 progressive banners for incomplete/illegal. Never invent combo lines when `combos.source === "empty"`.

---

### Task 1: Confirm honest empty + killers/chokes coverage

**Files:**
- Read: `components/mda/workshop-combos-pane.tsx`, `lib/engine/combos.ts`, `lib/combos/ash-warnings.ts`
- Test: extend combos pane tests for empty source

- [ ] **Step 1: Failing test if empty source shows fabricated nodes**

```tsx
it("shows honest empty when combos.source is empty", () => {
  // render with empty facts combos
  expect(screen.queryByRole("list", { name: /combo line/i })).not.toBeInTheDocument();
  expect(screen.getByText(/no combo|empty|build/i)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run — fix only if FAIL**

- [ ] **Step 3: Commit only if code changed**

```bash
git commit -m "fix(combos): harden honest empty state for empty combo source"
```

---

### Task 2: Analytics sink for combo interactions

**Files:**
- Create: `lib/analytics/combo-events.ts` (or extend existing analytics helper if one exists — search first)
- Modify: `components/mda/workshop-combos-pane.tsx` / `combo-board.tsx` to emit events
- Test: unit test that emit helpers are called with `{ deckHash, lineId, action }` — no PII

- [ ] **Step 1: Search for existing analytics pattern**

```bash
rg -n "analytics|trackEvent|posthog|telemetry" lib components -g "*.{ts,tsx}" 
```

- [ ] **Step 2: Write failing test for event helper**

```ts
it("records combo_line_viewed with deckHash and lineId", () => {
  const sink = jest.fn();
  trackComboEvent(sink, { type: "combo_line_viewed", deckHash: "abc", lineId: "l1" });
  expect(sink).toHaveBeenCalledWith(
    expect.objectContaining({ type: "combo_line_viewed", deckHash: "abc", lineId: "l1" }),
  );
});
```

- [ ] **Step 3: Implement minimal sink (console/no-op adapter behind interface if no vendor approved)**

- [ ] **Step 4: Pass tests + commit**

```bash
git commit -m "feat(combos): add analytics sink for combo line interactions"
```

**Done when:** Empty honesty verified; killers/chokes remain; analytics events fire without inventing lines or leaking deck PII.
