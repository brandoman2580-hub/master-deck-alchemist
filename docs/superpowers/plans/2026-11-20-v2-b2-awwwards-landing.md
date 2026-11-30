# V2-B2 Awwwards Landing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a brand-first Awwwards-caliber landing with Login/Sign up, scroll narrative chapters, CSS scroll-driven motion + `@supports` fallback, LCP rules, and reduced-motion static chapters.

## Architecture

Prefer CSS `animation-timeline` / `view-timeline` with IntersectionObserver fallback (not incomplete polyfills). Replace thin Stitch/GSAP-as-SSoT with comps-locked structure. Hero is brand + one headline + short support + auth CTAs; chapters below fold tell Workshop / Facts / Strategist / Matchups-Combos / Archives-Share.

**Tech Stack:** Next.js App Router RSC where possible, `app/landing-story.css`, Orbitron via `--font-heading`, MDA tokens.


## Instructions

1. Follow this plan task-by-task with checkbox tracking.
2. Do not skip listed guardrails or dependency stages.
3. No schema, dependency, or config changes without explicit user OK.

## Global Constraints

Inherit portfolio constraints. Depends on **V2-B0 Landing comps approved**. No lazy-load on LCP hero. No purple SaaS gradient look.

---

### Task 1: LCP hero + brand-first composition

**Files:**
- Modify: `app/page.tsx`, `components/mda/landing-screen.tsx`, `components/mda/landing-markup.ts`
- Test: `components/mda/landing-screen.test.tsx` (create/extend)

- [ ] **Step 1: Write failing test — hero exposes brand + auth CTAs**

```tsx
it("renders brand wordmark and login/sign-up CTAs in the first viewport composition", () => {
  render(<LandingScreen />);
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /log ?in|sign ?up/i })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run — FAIL if brand is nav-only / hero missing**

- [ ] **Step 3: Implement hero per B0 comps**

- Brand hero-level (not nav-only)
- One headline + one short support sentence
- Login/Sign up with correct `autocomplete` on auth fields in modal
- LCP image: in HTML or preload; `fetchpriority="high"`; never `loading="lazy"`

- [ ] **Step 4: Pass tests**

```bash
npx jest components/mda/landing-screen.test.tsx --no-cache
```

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(landing): brand-first hero with LCP-safe auth CTAs"
```

---

### Task 2: CSS scroll-driven chapters + reduced-motion

**Files:**
- Modify: `app/landing-story.css`, `components/mda/landing-motion.js` (shrink/retire as primary), chapter markup in landing components
- Test: document `@supports` + reduced-motion behavior in a small CSS/unit smoke or Storybook note; Jest for static chapter content presence

- [ ] **Step 1: Assert chapters exist without motion dependency**

```tsx
it("renders narrative chapters for workshop facts strategist matchups archives", () => {
  render(<LandingScreen />);
  // query chapter headings / landmarks present even if motion CSS unsupported
});
```

- [ ] **Step 2: Run — FAIL if chapters missing**

- [ ] **Step 3: Implement**

```css
@supports ((animation-timeline: scroll()) and (animation-range: 0% 100%)) {
  /* scroll-driven chapter transitions */
}
@media (prefers-reduced-motion: reduce) {
  /* static chapters; keep color transitions; no travel/scale requirement */
}
@media (prefers-reduced-motion: no-preference) {
  /* opt-in spatial motion */
}
```

IO fallback only when `@supports` fails. Optional `content-visibility: auto` on below-fold chapters with `contain-intrinsic-size` — never on first viewport.

- [ ] **Step 4: Verify**

```bash
npx jest components/mda/landing-screen.test.tsx --no-cache
npm run lint
```

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(landing): CSS scroll-driven chapters with reduced-motion static story"
```

**Done when:** First viewport brand-first; chapters readable with motion off; LCP hero not lazy; comps mapped to tokens.
