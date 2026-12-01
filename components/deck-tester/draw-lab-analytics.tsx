"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dices, RotateCcw } from "lucide-react";
import {
  HAND_SIZE_FIRST,
  HAND_SIZE_SECOND,
  classifyLabHand,
  fisherYatesShuffle,
  type HandSize,
  type LabHandLabel,
} from "@/lib/hypergeometric";
import type { LabCardCopy } from "@/lib/deck-tester/lab-deck";
import { RoleBadgeList } from "@/components/deck-tester/role-badge-list";

interface DrawLabAnalyticsProps {
  copies: readonly LabCardCopy[];
}

interface DrawnCard {
  cardId: number;
  name: string;
  roleMask: number;
  imageUrlSmall?: string;
  instanceKey: string;
}

function labelVariant(
  label: LabHandLabel,
): "default" | "destructive" | "outline" {
  if (label === "Brick") return "destructive";
  if (label === "Interaction-Heavy") return "outline";
  return "default";
}

/**
 * Interactive Fisher–Yates draw lab. Analytics owns the test hand UI.
 * No Strategist / AI handoff (entry is Card Library Assistant only — PR5).
 */
export function DrawLabAnalytics({ copies }: DrawLabAnalyticsProps) {
  const [handSize, setHandSize] = useState<HandSize>(HAND_SIZE_FIRST);
  const [hand, setHand] = useState<DrawnCard[] | null>(null);
  const [label, setLabel] = useState<LabHandLabel | null>(null);
  const [drawCount, setDrawCount] = useState(0);

  const deal = (size: HandSize) => {
    const pool = [...copies];
    fisherYatesShuffle(pool);
    const dealt = pool.slice(0, Math.min(size, pool.length)).map((c, i) => ({
      cardId: c.cardId,
      name: c.name,
      roleMask: c.roleMask,
      imageUrlSmall: c.imageUrlSmall,
      instanceKey: `${c.cardId}-${i}-${drawCount + 1}`,
    }));
    setHand(dealt);
    setLabel(classifyLabHand(dealt.map((d) => d.roleMask)));
    setDrawCount((n) => n + 1);
  };

  const onDraw = () => deal(handSize);

  const onHandSizeChange = (size: HandSize) => {
    setHandSize(size);
    if (hand) deal(size);
  };

  return (
    <section aria-label="Opening hand draw lab" className="space-y-4">
      <Card className="rounded-xl bg-white/10 border border-white/20 backdrop-blur-xl shadow-lg">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-white text-base font-display">
              Draw Lab — Opening Hand
            </CardTitle>
            <div
              className="flex rounded-lg border border-white/10 bg-white/5 p-0.5"
              role="group"
              aria-label="Opening hand size"
            >
              <button
                type="button"
                onClick={() => onHandSizeChange(HAND_SIZE_FIRST)}
                aria-pressed={handSize === HAND_SIZE_FIRST}
                className={`px-3 py-1.5 text-xs font-display font-semibold rounded-md transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)] ${
                  handSize === HAND_SIZE_FIRST
                    ? "bg-white/15 text-white"
                    : "text-white/60 hover:text-white"
                }`}
              >
                Going 1st (5)
              </button>
              <button
                type="button"
                onClick={() => onHandSizeChange(HAND_SIZE_SECOND)}
                aria-pressed={handSize === HAND_SIZE_SECOND}
                className={`px-3 py-1.5 text-xs font-display font-semibold rounded-md transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)] ${
                  handSize === HAND_SIZE_SECOND
                    ? "bg-white/15 text-white"
                    : "text-white/60 hover:text-white"
                }`}
              >
                Going 2nd (6)
              </button>
            </div>
          </div>
          <p className="text-xs text-white/60 pt-1">
            Opening Hand & Consistency Analysis — not a full duel simulator.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={onDraw}
              disabled={copies.length === 0}
              className="min-h-9"
            >
              <Dices className="h-4 w-4 mr-2" />
              {hand ? "Redraw Test Hand" : "Draw Test Hand"}
            </Button>
            {hand && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setHand(null);
                  setLabel(null);
                }}
                className="min-h-9 border-white/20 text-white hover:bg-white/10"
              >
                <RotateCcw className="h-4 w-4 mr-2" />
                Clear
              </Button>
            )}
            {label && (
              <Badge
                variant={labelVariant(label)}
                className="self-center text-xs"
                aria-live="polite"
              >
                {label}
              </Badge>
            )}
          </div>

          {hand && hand.length > 0 ? (
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 list-none p-0 m-0">
              {hand.map((card) => (
                <li
                  key={card.instanceKey}
                  className="flex gap-3 rounded-lg border border-white/10 bg-white/5 p-2 backdrop-blur-sm"
                >
                  {card.imageUrlSmall ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={card.imageUrlSmall}
                      alt=""
                      className="h-16 w-11 object-cover rounded-sm shrink-0 bg-black/40"
                    />
                  ) : (
                    <div
                      className="h-16 w-11 rounded-sm shrink-0 bg-white/10"
                      aria-hidden
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-medium text-white break-words leading-snug">
                      {card.name}
                    </p>
                    <RoleBadgeList roleMask={card.roleMask} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-white/50">
              Draw a test hand to classify Playable / Brick / Interaction-Heavy
              from decoded role masks.
            </p>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
