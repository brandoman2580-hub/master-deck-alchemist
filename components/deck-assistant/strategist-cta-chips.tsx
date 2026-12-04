"use client";

import type { AssistantMode, StrategistTrigger } from "@/lib/api/strategist";

/**
 * Structured Strategist prompt CTAs for the Card Library Assistant panel.
 * Sends explicit mode + trigger so one-click chips bypass auto classification.
 * No combo / matchup soft-directs (PR5).
 */

export const STRATEGIST_PROMPT_CTAS = [
  {
    id: "ratios",
    label: "Tune ratios",
    trigger: "tune_ratios" as StrategistTrigger,
    mode: "tune_copies" as AssistantMode,
    prompt: "How should I adjust my card ratios for better consistency?",
  },
  {
    id: "hand-traps",
    label: "Find hand traps",
    trigger: "find_hand_traps" as StrategistTrigger,
    mode: "discover_synergy" as AssistantMode,
    prompt: "Which hand traps should I consider adding from legal candidates?",
  },
  {
    id: "cuts",
    label: "Suggest cuts",
    trigger: "suggest_cuts" as StrategistTrigger,
    mode: "tune_copies" as AssistantMode,
    prompt: "What should I cut to tighten this list?",
  },
] as const;

export type StrategistCtaSelectOptions = {
  mode?: AssistantMode;
  trigger?: StrategistTrigger;
};

export type StrategistCtaChipsProps = {
  disabled?: boolean;
  onSelect: (prompt: string, options?: StrategistCtaSelectOptions) => void;
};

export function StrategistCtaChips({
  disabled = false,
  onSelect,
}: StrategistCtaChipsProps) {
  return (
    <div
      className="flex flex-wrap items-center justify-center gap-2 mt-4"
      role="group"
      aria-label="Strategist suggestions"
    >
      {STRATEGIST_PROMPT_CTAS.map((cta) => (
        <button
          key={cta.id}
          type="button"
          disabled={disabled}
          onClick={() =>
            onSelect(cta.prompt, { mode: cta.mode, trigger: cta.trigger })
          }
          className="px-3 py-1.5 text-xs border border-white/20 bg-white/5 text-white/80 rounded-md transition-all duration-200 ease-out hover:scale-[1.01] hover:bg-white/10 hover:text-white active:scale-[0.99] disabled:opacity-40 disabled:pointer-events-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60"
        >
          {cta.label}
        </button>
      ))}
    </div>
  );
}
