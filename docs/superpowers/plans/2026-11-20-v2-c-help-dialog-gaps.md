# V2-C Help Dialog Gaps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close Help/auth overlay gaps toward PRD §5.5: prefer native `<dialog showModal()>`, overscroll containment, `:user-invalid`, and autocomplete — without new schema/env unless explicitly approved.

## Architecture

Help feedback feature is largely shipped (form, screenshot strip, rate limit, Resend). This plan migrates modal chrome semantics and form validation polish only.

**Tech Stack:** Next.js client components, native Dialog API, existing `app/help/actions.ts` / `lib/help/*`.


## Instructions

1. Follow this plan task-by-task with checkbox tracking.
2. Do not skip listed guardrails or dependency stages.
3. No schema, dependency, or config changes without explicit user OK.

## Global Constraints

Inherit portfolio constraints. No new Supabase migration without user OK. Auth-gated feedback remains.

---

### Task 1: Audit current Help + Login overlays

**Files:**
- Read: `components/mda/help/help-dialog.tsx`, `components/ui/login-modal.tsx`, `components/mda/landing-auth-modal.tsx`
- Create: short notes in plan checklist reply (or `docs/superpowers/plans/v2-c-dialog-audit.md`)

- [ ] **Step 1: Record which overlays use Radix vs native dialog**

Table: file → primitive → gap (focus trap duplicate? autocomplete? `:user-invalid`?).

- [ ] **Step 2: Confirm feedback backend already exists**

```bash
rg -n "submitFeedback|feedback_reports|strip-image" app/help lib/help supabase/migrations
```

Expected: actions + migration present — do not recreate.

- [ ] **Step 3: Commit audit notes if file created**

```bash
git commit -m "docs(v2-c): help and auth dialog audit for native dialog migration"
```

---

### Task 2: Migrate Help hub to native `<dialog>`

**Files:**
- Modify: `components/mda/help/help-dialog.tsx`
- Modify: `app/globals.css` (dialog:modal overscroll rules if missing)
- Test: `components/mda/help/help-dialog.test.tsx` (+ jest-axe)

- [ ] **Step 1: Write failing a11y/behavior tests**

```tsx
it("opens as a modal dialog and returns focus on close", async () => {
  // open from trigger; assert dialog open; Escape closes; focus returns
});
```

- [ ] **Step 2: Run — FAIL under Radix-only assumptions if tests target native dialog API**

- [ ] **Step 3: Implement native dialog**

```tsx
<dialog ref={ref} className="...">
  {/* FAQ + diagnostics toggle + feedback form */}
</dialog>
// open: ref.current.showModal()
// close: ref.current.close()
```

CSS:

```css
dialog:modal { overscroll-behavior: contain; }
dialog::backdrop { overflow: hidden; overscroll-behavior: contain; }
```

Do **not** add redundant `role="dialog"` / hand-rolled focus trap on native modal.

Forms: `autocomplete` on email/password if present; hints via `aria-describedby` above inputs; validation styled with `:user-invalid`.

- [ ] **Step 4: Pass tests**

```bash
npx jest components/mda/help/help-dialog.test.tsx --no-cache
```

- [ ] **Step 5: Commit**

```bash
git commit -m "refactor(help): prefer native dialog modal semantics for Help hub"
```

---

### Task 3: Auth modal autocomplete + :user-invalid polish

**Files:**
- Modify: `components/ui/login-form.tsx`, `components/ui/signup-form.tsx`, and the modal shell that hosts them
- Test: form tests asserting `autoComplete` attributes

- [ ] **Step 1: Failing test for autocomplete attributes**

```tsx
expect(screen.getByLabelText(/email/i)).toHaveAttribute("autocomplete", "email");
expect(screen.getByLabelText(/password/i)).toHaveAttribute("autocomplete", expect.stringMatching(/password/));
```

- [ ] **Step 2: Run — FAIL if missing**

- [ ] **Step 3: Implement attributes + :user-invalid styles; never disable paste**

- [ ] **Step 4: Pass tests + lint**

- [ ] **Step 5: Commit**

```bash
git commit -m "fix(auth): autocomplete and user-invalid validation for login forms"
```

**Done when:** Help uses native modal semantics (or documented Radix-equivalent with inert + focus return); auth forms autocomplete-correct; no new schema.
