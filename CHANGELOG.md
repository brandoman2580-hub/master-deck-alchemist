# Changelog

## Instructions

- Prefer this file for shipped release notes; planning docs stay local/`docs/` (gitignored by default).
- After Brandin verify sign-off: merge this release PR into `master`, then tag `v1.1.0-hardened`.
- Gate: `npm run lint && npm run test:unit && npm run test:edge && npm run build` (CI on the tip).

## [1.1.0-hardened] — 2026-12-05 (Pacific)

Release candidate for **Master Deck Alchemist v1 Hardened** on the `develop` lineage. Promote to `master` and tag `v1.1.0-hardened` only after Brandin signs off the verify checklist.

### Highlights

- Restore production **v1 UI** (scrap v2 chrome) while keeping hardened libs/tests
- Drop combo surface / combo templates; additive `card_intelligence` + replacement RPCs
- **Deck Tester** retool: Opening Hand & Hypergeometric Probability Lab (`/deck-tester`)
- **Strategist** Edge hardening: grounding, 5-call budget, 24h cache, Workshop Assistant entry only
- **Help Option B**: single Submit Feedback → GitHub Issues + Resend email (no new feedback tables)

### Merged stack (selected)

| Area | PRs |
|---|---|
| Hygiene / tests / UI restore | #23, #24, #25 |
| Routes / schema | #27, #26 |
| Deck Tester | #28 |
| Strategist + follow-ups | #29, #32–#36, #30 |
| Help Option B + Submit fix | #37, #38 |

### Verify before promote

See Project store checklist `docs/v1-hardened-verify-checklist.md` (routes, Strategist smoke, Help Submit). Automated gate: `npm run lint && npm run test:unit && npm run test:edge && npm run build` (CI on `develop`).

### Notes

- Golden Strategist fixtures under `__tests__/fixtures/strategist/` remain drafts until Brandin approves
- Production Help env required: `HELP_GITHUB_TOKEN`, `RESEND_API_KEY`, `HELP_FROM` (optional `HELP_TO`)
