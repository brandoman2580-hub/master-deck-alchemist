"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { LabAnalytics } from "@/lib/deck-tester/lab-deck";
import { formatProbabilityPercent } from "@/lib/deck-tester/lab-deck";

interface HypergeoKpiAnalyticsProps {
  analytics: LabAnalytics;
  deckName: string;
}

function KpiRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between items-center gap-2">
      <span className="text-xs text-white/70">{label}</span>
      <span className="text-sm font-semibold text-white tabular-nums">
        {formatProbabilityPercent(value)}
      </span>
    </div>
  );
}

function HandSizeCard({
  title,
  handSize,
  starterAccess,
  interactionAtLeastTwo,
  brickChance,
}: {
  title: string;
  handSize: number;
  starterAccess: number;
  interactionAtLeastTwo: number;
  brickChance: number;
}) {
  return (
    <Card className="rounded-xl bg-white/10 border border-white/20 backdrop-blur-xl shadow-lg">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-white text-base font-display">
            {title}
          </CardTitle>
          <Badge
            variant="outline"
            className="border-[rgba(20,239,255,0.45)] text-[var(--accent-cyan)] bg-[rgba(20,239,255,0.08)]"
          >
            {handSize} cards
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        <KpiRow label="Starter P(≥1)" value={starterAccess} />
        <KpiRow label="Interaction P(≥2)" value={interactionAtLeastTwo} />
        <KpiRow label="Brick P(≥1)" value={brickChance} />
      </CardContent>
    </Card>
  );
}

/**
 * Analytics panel: going 1st / going 2nd hypergeo KPIs for the selected deck.
 */
export function HypergeoKpiAnalytics({
  analytics,
  deckName,
}: HypergeoKpiAnalyticsProps) {
  const { counts, goingFirst, goingSecond } = analytics;

  return (
    <section aria-label="Hypergeometric probability KPIs" className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-white font-display tracking-wide text-lg">
          {deckName}
        </h2>
        <Badge variant="secondary" className="text-xs">
          Main {counts.deckSize}
        </Badge>
        <Badge variant="outline" className="text-xs text-white/80">
          {counts.starters} starters
        </Badge>
        <Badge variant="outline" className="text-xs text-white/80">
          {counts.interaction} interaction
        </Badge>
        <Badge variant="outline" className="text-xs text-white/80">
          {counts.bricks} bricks
        </Badge>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <HandSizeCard
          title="Going 1st"
          handSize={goingFirst.handSize}
          starterAccess={goingFirst.starterAccess}
          interactionAtLeastTwo={goingFirst.interactionAtLeastTwo}
          brickChance={goingFirst.brickChance}
        />
        <HandSizeCard
          title="Going 2nd"
          handSize={goingSecond.handSize}
          starterAccess={goingSecond.starterAccess}
          interactionAtLeastTwo={goingSecond.interactionAtLeastTwo}
          brickChance={goingSecond.brickChance}
        />
      </div>
    </section>
  );
}
