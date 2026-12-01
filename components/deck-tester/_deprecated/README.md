# Deprecated — AI duel-sim Deck Tester panels

## Architecture

Quarantined in PR 4 (v1 Hardened). Product `/deck-tester` now uses Opening Hand & Hypergeometric Probability Lab (`lab-setup-panel`, `hypergeo-kpi-analytics`, `draw-lab-analytics`).

## Dev Notes

Do not import these modules from product routes. Strategist entry lives on Card Library Assistant (`deck-assistant`) — not Deck Tester.
