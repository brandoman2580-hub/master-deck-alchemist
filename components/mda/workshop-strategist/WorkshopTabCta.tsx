"use client";

import type { RedirectHint } from "@/lib/engine/assistant-contract";
import type { WorkshopTab } from "@/components/mda/workshop-deck-chrome";

/**
 * v1 Hardened PR5: combo / matchup soft-direct CTAs are disabled.
 * Keep the component so older messages / props do not crash; render nothing.
 */
const HINT_TO_TAB: Partial<
  Record<RedirectHint, { tab: WorkshopTab; label: string; aria: string }>
> = {
  // workshop_matchups / workshop_combos intentionally omitted
};

export type WorkshopTabCtaProps = {
  redirectHint?: RedirectHint | null;
  onOpenWorkshopTab?: (tab: Extract<WorkshopTab, "matchups" | "combos">) => void;
};

/**
 * Steel keycap plus “Open tab” caption inside a Strategist reply.
 * Combo/matchup soft-directs are stripped in PR5 — this always returns null
 * for those hints.
 */
export function WorkshopTabCta({
  redirectHint,
  onOpenWorkshopTab,
}: WorkshopTabCtaProps) {
  if (!redirectHint || !onOpenWorkshopTab) return null;
  const mapped = HINT_TO_TAB[redirectHint];
  if (!mapped) return null;

  return (
    <div className="mt-3 flex items-center gap-2 border-t border-[#dce5eb] pt-2.5">
      <button
        type="button"
        data-testid="workshop-tab-cta"
        aria-label={mapped.aria}
        onClick={() => onOpenWorkshopTab(mapped.tab as "matchups" | "combos")}
        className="flex h-6 items-center border border-[#28303b] bg-[#14181f] px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#e2e2e8] transition-colors hover:border-[#bfe5f3]"
      >
        {mapped.label}
      </button>
      <span className="text-[11px] text-[#5b6369]">Open tab</span>
    </div>
  );
}
