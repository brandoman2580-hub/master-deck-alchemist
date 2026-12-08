"use client";

import { Send, Lock } from "lucide-react";
import { InputWithClear } from "@/components/ui/input-with-clear";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { openLoginModal } from "@/lib/helpers";
import { STRATEGIST_PROMPT_BUDGET } from "@/hooks/useDeckAssistantChat";

interface ChatInputBarProps {
  inputValue: string;
  isLoading: boolean;
  isAuthenticated: boolean;
  isDeckEmpty: boolean;
  isBudgetLocked?: boolean;
  isUnlimited?: boolean;
  remainingBudget?: number;
  cooldownSecondsLeft?: number;
  onInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onInputClear: () => void;
  onKeyPress: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onSend: () => void;
}

export function ChatInputBar({
  inputValue,
  isLoading,
  isAuthenticated,
  isDeckEmpty,
  isBudgetLocked = false,
  isUnlimited = false,
  remainingBudget,
  cooldownSecondsLeft = 0,
  onInputChange,
  onInputClear,
  onKeyPress,
  onSend,
}: ChatInputBarProps) {
  const isDisabled = !isAuthenticated || isDeckEmpty || isBudgetLocked;

  const placeholderText = !isAuthenticated
    ? "Please log in to use Strategist..."
    : isDeckEmpty
      ? "Add cards to your deck first..."
      : cooldownSecondsLeft > 0
        ? `Rate limited — available again in ${cooldownSecondsLeft}s...`
        : isUnlimited
          ? "Ask Strategist about your deck..."
          : isBudgetLocked
            ? `${STRATEGIST_PROMPT_BUDGET}/${STRATEGIST_PROMPT_BUDGET} analyses used — come back later`
            : remainingBudget === 0
              ? "0/5 new analyses left — repeat a cached prompt..."
              : "Ask Strategist about your deck...";

  const tooltipText = !isAuthenticated
    ? "Please log in to use this feature"
    : isDeckEmpty
      ? "Add cards to your deck first"
      : cooldownSecondsLeft > 0
        ? `Strategist is cooling down (${cooldownSecondsLeft}s remaining).`
        : isBudgetLocked
          ? `You've used all ${STRATEGIST_PROMPT_BUDGET} Strategist analyses for now.`
          : null;

  return (
    <div className="border-t border-white/10 p-4 sm:p-6 flex-shrink-0">
      <div className="flex items-center gap-2">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex-1 relative group">
                <InputWithClear
                  placeholder={placeholderText}
                  aria-label="Ask Strategist about your deck"
                  value={inputValue}
                  onChange={onInputChange}
                  onClear={onInputClear}
                  onKeyPress={onKeyPress}
                  disabled={isLoading || isDisabled}
                  className={`font-open-sans flex-1 h-9 text-sm bg-white/5 border border-white/10 text-white placeholder:text-white/50 focus-visible:outline-none rounded-lg transition-all duration-200 focus:border-white/30 focus:bg-white/10 ${
                    isDisabled ? "opacity-50 cursor-not-allowed" : ""
                  }`}
                />
                {isDisabled && (
                  <Lock
                    className="h-3 w-3 absolute right-3 top-1/2 -translate-y-1/2 text-red-400 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
                    aria-hidden="true"
                  />
                )}
              </div>
            </TooltipTrigger>
            {tooltipText && (
              <TooltipContent>
                <p>{tooltipText}</p>
              </TooltipContent>
            )}
          </Tooltip>
        </TooltipProvider>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                onClick={() => {
                  if (!isAuthenticated) {
                    openLoginModal();
                  } else if (isDeckEmpty || isBudgetLocked) {
                    return;
                  } else {
                    onSend();
                  }
                }}
                disabled={!inputValue.trim() || isLoading || isDisabled}
                size="icon"
                aria-label={
                  isBudgetLocked
                    ? "Strategist limit reached"
                    : "Send message to Strategist"
                }
                data-remaining-budget={remainingBudget}
                className={`h-9 w-9 flex-shrink-0 bg-white/10 border border-white/20 text-white disabled:opacity-50 disabled:cursor-not-allowed rounded-lg relative group ${
                  !isDisabled ? "hover:bg-white/15" : ""
                }`}
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                {isDisabled && (
                  <Lock
                    className="h-3 w-3 absolute -top-0.5 -right-0.5 text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                    aria-hidden="true"
                  />
                )}
              </Button>
            </TooltipTrigger>
            {tooltipText && (
              <TooltipContent>
                <p>{tooltipText}</p>
              </TooltipContent>
            )}
          </Tooltip>
        </TooltipProvider>
      </div>
    </div>
  );
}
