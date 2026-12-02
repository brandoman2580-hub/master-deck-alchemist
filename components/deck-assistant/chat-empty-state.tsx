"use client";

import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { openLoginModal } from "@/lib/helpers";
import {
  StrategistCtaChips,
  type StrategistCtaSelectOptions,
} from "./strategist-cta-chips";

interface ChatEmptyStateProps {
  isAuthenticated: boolean;
  isDeckEmpty: boolean;
  isBudgetLocked?: boolean;
  error?: string | null;
  onSelectPrompt?: (
    prompt: string,
    options?: StrategistCtaSelectOptions,
  ) => void;
}

export function ChatEmptyState({
  isAuthenticated,
  isDeckEmpty,
  isBudgetLocked = false,
  error,
  onSelectPrompt,
}: ChatEmptyStateProps) {
  return (
    <div
      className="font-open-sans flex flex-col items-center justify-center h-full w-full text-center px-4"
      style={{ minHeight: "100%" }}
    >
      {!isAuthenticated ? (
        <>
          <Lock className="h-12 w-12 text-white/40 mb-4" aria-hidden="true" />
          <p className="text-white/80 text-sm mb-2 font-semibold">
            Authentication Required
          </p>
          <p className="text-white/60 text-xs mb-4">
            Please log in to use Strategist.
          </p>
          <Button
            onClick={openLoginModal}
            className="bg-white/10 hover:bg-white/15 border border-white/20 text-white"
          >
            Log In
          </Button>
        </>
      ) : isDeckEmpty ? (
        <>
          <p className="text-white/80 text-sm mb-2 font-semibold">
            Start Building Your Deck
          </p>
          <p className="text-white/60 text-xs mb-1">
            Add cards to your deck from the Card Browser to get started.
          </p>
          <p className="text-white/60 text-xs">
            Once you have cards, Strategist can analyze ratios, Extra Deck
            materials, and legal card upgrades.
          </p>
        </>
      ) : (
        <>
          <p className="text-white/80 text-sm mb-2">
            Ask Strategist about your deck
          </p>
          <p className="text-white/60 text-xs">
            Free-text questions or pick a structured prompt below.
          </p>
          {onSelectPrompt && (
            <StrategistCtaChips
              disabled={isBudgetLocked}
              onSelect={onSelectPrompt}
            />
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-red-300 text-xs mt-2">
          {error}
        </p>
      )}
    </div>
  );
}
