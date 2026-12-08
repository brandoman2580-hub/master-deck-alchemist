"use client";

import { Badge } from "@/components/ui/badge";
import { roleBadgeLabels } from "@/lib/deck-tester/lab-deck";
import { cn } from "@/lib/utils";

interface RoleBadgeListProps {
  roleMask: number;
  className?: string;
}

/**
 * Decoded role chips for a card_intelligence / heuristic mask.
 * Uses v1 cyan accent borders (production Deck Tester chrome).
 */
export function RoleBadgeList({ roleMask, className }: RoleBadgeListProps) {
  const labels = roleBadgeLabels(roleMask);
  return (
    <div className={cn("flex flex-wrap gap-1", className)} aria-label="Card roles">
      {labels.map((label) => (
        <Badge
          key={label}
          variant="outline"
          className="border-[rgba(20,239,255,0.45)] text-[var(--accent-cyan)] bg-[rgba(20,239,255,0.08)] text-[10px] px-1.5 py-0"
        >
          {label}
        </Badge>
      ))}
    </div>
  );
}
