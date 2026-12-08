"use client";

import { useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type { DeckType } from "@/types/types";
import { LabSetupPanel } from "@/components/deck-tester/lab-setup-panel";
import { HypergeoKpiAnalytics } from "@/components/deck-tester/hypergeo-kpi-analytics";
import { DrawLabAnalytics } from "@/components/deck-tester/draw-lab-analytics";
import { ErrorCard } from "@/components/deck-tester/error-card";
import { EmptyState } from "@/components/deck-tester/empty-state";
import { useCardIntelligence } from "@/hooks/queries/useCardIntelligence";
import {
  computeLabAnalytics,
  expandMainDeckForLab,
  type LabCardInput,
} from "@/lib/deck-tester/lab-deck";
import {
  slideInLeftVariants,
  fadeInVariants,
  staggerContainer,
  staggerItem,
} from "@/lib/animations";

/**
 * Deck Tester — Opening Hand & Hypergeometric Probability Lab.
 * No duel-sim framing; no Strategist entry (PR5 owns Assistant entry).
 */
export default function DeckTester() {
  const [selectedDeck, setSelectedDeck] = useState<DeckType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const cardIds = useMemo(() => {
    if (!selectedDeck?.mainDeck) return [] as number[];
    return selectedDeck.mainDeck
      .map((c) => c.id)
      .filter((id): id is number => typeof id === "number" && id > 0);
  }, [selectedDeck]);

  const { intelligence, isLoading, error: intelError } =
    useCardIntelligence(cardIds);

  const labInputs: LabCardInput[] = useMemo(() => {
    if (!selectedDeck?.mainDeck) return [];
    return selectedDeck.mainDeck.map((card) => ({
      id: card.id,
      name: card.name,
      type: card.type,
      desc: card.desc,
      atk: card.atk,
      card_images: card.card_images,
    }));
  }, [selectedDeck]);

  const copies = useMemo(
    () => expandMainDeckForLab(labInputs, intelligence),
    [labInputs, intelligence],
  );

  const analytics = useMemo(
    () => (copies.length > 0 ? computeLabAnalytics(copies) : null),
    [copies],
  );

  const handleAnalyze = ({ deck }: { deck: DeckType }) => {
    setError(null);
    if (!deck.mainDeck || !Array.isArray(deck.mainDeck) || deck.mainDeck.length === 0) {
      setError("Selected deck has an empty or invalid main deck.");
      setSelectedDeck(null);
      return;
    }
    setSelectedDeck(deck);
  };

  const displayError = error || intelError;

  return (
    <div className="min-h-screen bg-transparent px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-8 sm:pb-10 relative">
      <div ref={containerRef} className="max-w-7xl mx-auto relative z-10">
        <div className="flex flex-col md:flex-row gap-4 sm:gap-6 lg:gap-8">
          <motion.div
            initial="hidden"
            animate="visible"
            variants={slideInLeftVariants}
          >
            <LabSetupPanel
              onAnalyze={handleAnalyze}
              analyzeLoading={Boolean(selectedDeck) && isLoading}
              selectedDeckId={selectedDeck?.id ?? null}
            />
          </motion.div>

          <motion.div
            className="grow flex flex-col relative"
            initial="hidden"
            animate="visible"
            variants={fadeInVariants}
          >
            <ErrorCard
              error={displayError}
              onDismiss={() => {
                setError(null);
                if (intelError) setSelectedDeck(null);
              }}
            />

            <AnimatePresence mode="wait">
              {selectedDeck && analytics && !isLoading ? (
                <motion.div
                  key={selectedDeck.id}
                  className="space-y-6"
                  initial="hidden"
                  animate="visible"
                  exit="hidden"
                  variants={staggerContainer(0.1)}
                >
                  <motion.div variants={staggerItem}>
                    <HypergeoKpiAnalytics
                      analytics={analytics}
                      deckName={selectedDeck.name}
                    />
                  </motion.div>
                  <motion.div variants={staggerItem}>
                    <DrawLabAnalytics copies={copies} />
                  </motion.div>
                </motion.div>
              ) : (
                <motion.div
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <EmptyState loading={Boolean(selectedDeck) && isLoading} />
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
