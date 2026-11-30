# V2-B1 Share + Progressive Coaching Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle Share to MDA crop-frame comps and implement progressive coaching: Facts on incomplete lists with honest banners; Strategist auth + warn-not-hard-block mid-tune.

## Architecture

Soft-gate Strategist on auth only; surface incomplete/illegal as warnings. Facts Query runs for any non-empty deck (degraded confidence copy when incomplete/illegal). Share implements approved B0 comps mapped to `--mda-*`. Matchups/Combos share `useWorkshopFacts`.

**Tech Stack:** Next.js, Tailwind/`--mda-*`, TanStack Query, Jest + jest-axe.


## Instructions

1. Follow this plan task-by-task with checkbox tracking.
2. Do not skip listed guardrails or dependency stages.
3. No schema, dependency, or config changes without explicit user OK.

## Global Constraints

Inherit portfolio constraints. Depends on **V2-B0 Share + Workshop comps approved**.

---

### Task 1: Soft-gate Strategist eligibility (warn, don't hard-block)

**Files:**
- Modify: `lib/engine/legality.ts`
- Modify: `components/mda/workshop-strategist/WorkshopStrategistPanel.tsx`
- Test: `lib/engine/__tests__/legality.test.ts` (create if missing) or existing legality tests
- Test: `components/mda/workshop-strategist/WorkshopStrategistPanel.test.tsx` (create/extend)

**Interfaces:**
- Consumes: `evaluateAssistantEligibility(deck, options)` today hard-requires persisted + legal
- Produces: auth-only hard gate; completeness/legality become `warnings: string[]` for UI banner

- [ ] **Step 1: Write failing tests for warn-not-block**

```ts
import { evaluateAssistantEligibility } from "@/lib/engine/legality";

describe("evaluateAssistantEligibility progressive unlock", () => {
  it("does not hard-fail solely because main deck has fewer than 40 cards", () => {
    const deck = {
      id: "d1",
      name: "Test Deck",
      mainDeck: Array.from({ length: 20 }, (_, i) => ({
        id: i + 1,
        name: `Card ${i}`,
        type: "Monster",
        desc: "",
        race: "Warrior",
        card_images: [],
        deckInstanceId: `inst-${i}`,
      })),
      extraDeck: [],
      sideDeck: [],
      deckFormat: "TCG" as const,
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    const result = evaluateAssistantEligibility(deck, {
      savedDeckIds: new Set(["d1"]),
    });
    // Progressive model: ok for mid-tune; warnings carry incompleteness
    expect(result.ok).toBe(true);
    expect(result.errors.length).toBe(0);
  });
});
```

Adjust assertion shape if you introduce `warnings` on a sibling helper — keep Strategist panel able to send when authenticated.

- [ ] **Step 2: Run test to verify it fails**

```bash
npx jest lib/engine/__tests__/legality.test.ts -t "progressive unlock" --no-cache
```

Expected: FAIL (current code pushes "Main deck must have at least 40 cards" into errors when used via assistant path, and panel early-returns on `!eligibility.ok`).

- [ ] **Step 3: Implement soft-gate**

In `lib/engine/legality.ts`:

- Keep `evaluateDeckLegality` for Facts/structure (size rules still compute errors for legality reporting).
- Change Strategist path: add `evaluateStrategistAccess(deck, { isAuthenticated, banlist, savedDeckIds })` returning `{ canChat: boolean; warnings: string[] }` where `canChat === isAuthenticated` (and optional refuse for poison later — out of scope).
- Or: stop using `evaluateAssistantEligibility` as a hard early-return in the panel; compute warnings from `evaluateDeckLegality(..., { requirePersisted: false })` and show a banner while still rendering the chat UI when authenticated.

In `WorkshopStrategistPanel.tsx`:

- Guest → Login CTA (unchanged).
- Authenticated + incomplete/illegal → banner listing warnings; input **enabled**.
- Remove early `if (!eligibility.ok) return ...` hard-block.
- `isReady = isAuthenticated` (quota still server-enforced elsewhere).

- [ ] **Step 4: Run tests to verify pass**

```bash
npx jest lib/engine/__tests__/legality.test.ts components/mda/workshop-strategist --no-cache
```

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/engine/legality.ts components/mda/workshop-strategist/WorkshopStrategistPanel.tsx lib/engine/__tests__/ components/mda/workshop-strategist/
git commit -m "feat(strategist): warn on incomplete decks instead of hard-blocking mid-tune"
```

---

### Task 2: Progressive Facts Query + incomplete/illegal banners

**Files:**
- Modify: `hooks/useWorkshopFacts.ts`
- Create: `components/mda/workshop-coaching-banner.tsx`
- Modify: `components/mda/workshop-matchups-pane.tsx`, `components/mda/workshop-combos-pane.tsx`
- Test: `hooks/__tests__/useWorkshopFacts.test.tsx` (or colocated)
- Test: `components/mda/workshop-coaching-banner.test.tsx` (+ jest-axe)

**Interfaces:**
- Consumes: `useWorkshopFacts()` currently `enabled = mainDeck.length >= 40`
- Produces: `enabled = mainDeck.length > 0`; banner props `{ warnings: string[]; tone: "incomplete" | "illegal" }`

- [ ] **Step 1: Write failing test — Facts enable for non-empty incomplete deck**

```ts
it("enables facts query when main deck is non-empty but under 40", () => {
  // mock useDeck with 15-card main
  // assert query enabled / loading path runs (not short-circuited to null solely for size)
});
```

- [ ] **Step 2: Run test — expect FAIL**

```bash
npx jest hooks/__tests__/useWorkshopFacts.test.tsx --no-cache
```

- [ ] **Step 3: Implement**

```ts
const enabled = currentDeck.mainDeck.length > 0;
```

Pass through legality/diagnostics from Facts envelope for banner copy. Never invent matchup tiers or combo lines when empty (`combos.source: "empty"` already).

Banner component: semantic `role="status"`; text uses ink tokens (not cyan fill as text); visible incomplete/illegal messaging.

- [ ] **Step 4: Run tests + a11y**

```bash
npx jest hooks/__tests__/useWorkshopFacts.test.tsx components/mda/workshop-coaching-banner.test.tsx --no-cache
```

Expected: PASS; axe violations = 0

- [ ] **Step 5: Commit**

```bash
git add hooks/useWorkshopFacts.ts components/mda/workshop-coaching-banner.tsx components/mda/workshop-matchups-pane.tsx components/mda/workshop-combos-pane.tsx
git commit -m "feat(workshop): progressive Facts on incomplete decks with coaching banners"
```

---

### Task 3: Share MDA restyle per B0 comps

**Files:**
- Modify: `components/mda/share/share-deck-client.tsx`
- Modify: `app/share/[token]/page.tsx` (thin compose only)
- Test: `components/mda/share/share-deck-client.test.tsx`
- Read: B0 approved Share frame URL from `docs/superpowers/plans/v2-b0-comps-inventory.md`

**Interfaces:**
- Consumes: `SharePayload` / persisted deck props
- Produces: MDA crop-frame preview + Import CTA → `/workshop`

- [ ] **Step 1: Write failing test for Import CTA and MDA chrome landmarks**

```tsx
it("renders Import control that routes toward workshop", () => {
  render(<ShareDeckClient /* fixture */ />);
  expect(screen.getByRole("button", { name: /import/i })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run test — FAIL if still slate-only shell without MDA landmarks**

- [ ] **Step 3: Implement Share shell**

Replace `bg-slate-950` / legacy slate palette with `--mda-*` / utility classes (`bg-[var(--mda-bg)]`, crop frame, L-brackets per comps). Keep Import behavior; no schema changes.

- [ ] **Step 4: Verify**

```bash
npx jest components/mda/share --no-cache
npm run lint
```

- [ ] **Step 5: Commit**

```bash
git add components/mda/share app/share
git commit -m "feat(share): restyle public share preview to MDA crop-frame shell"
```

**Done when:** Guest login CTA still soft-gates Strategist; authenticated mid-tune works with warnings; Facts run under 40 with banners; Share matches B0 comps on tokens.
