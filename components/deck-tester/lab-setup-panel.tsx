"use client";

import { useState, useEffect, useLayoutEffect, useRef, useMemo } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DECK_MODES } from "@/lib/constants";
import { DeckType } from "@/types/types";
import { Info, Loader2, FlaskConical } from "lucide-react";
import { getUserDecks, getMetaDecks } from "@/lib/supabaseDecks";
import { formatDeck } from "@/app/deck-tester/utils";
import { useUserStore } from "@/store/useUserStore";
import { useModeStore } from "@/store/modeStore";
import { useDeck } from "@/context/deck-context";
import { openLoginModal } from "@/lib/helpers";

export interface LabSetupSelection {
  deck: DeckType;
}

interface LabSetupPanelProps {
  onAnalyze: (selection: LabSetupSelection) => void;
  analyzeLoading: boolean;
  selectedDeckId: string | null;
}

/**
 * Left-rail setup for Opening Hand & Hypergeometric Probability Lab.
 * Deck + format only — no opponent, no AI test types, no Strategist entry.
 */
export function LabSetupPanel({
  onAnalyze,
  analyzeLoading,
  selectedDeckId,
}: LabSetupPanelProps) {
  const [userDecks, setUserDecks] = useState<DeckType[]>([]);
  const [metaDecks, setMetaDecks] = useState<DeckType[]>([]);
  const [loading, setLoading] = useState(false);
  const [localDeckId, setLocalDeckId] = useState<string | null>(selectedDeckId);
  const [infoModalOpen, setInfoModalOpen] = useState(false);

  const user = useUserStore((state) => state.user);
  const deckFormat = useModeStore((state) => state.deckFormat);
  const setDeckFormat = useModeStore((state) => state.setDeckFormat);
  const { updateDeckMode } = useDeck();

  const tcgRef = useRef<HTMLButtonElement>(null);
  const masterDuelRef = useRef<HTMLButtonElement>(null);
  const btnRefs = useMemo(
    () => ({ TCG: tcgRef, "Master Duel": masterDuelRef }),
    [],
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const [sliderStyle, setSliderStyle] = useState<React.CSSProperties>({});

  useLayoutEffect(() => {
    if (containerRef.current && btnRefs[deckFormat]?.current) {
      const containerRect = containerRef.current.getBoundingClientRect();
      const btnRect = btnRefs[deckFormat].current.getBoundingClientRect();
      setSliderStyle({
        left: btnRect.left - containerRect.left,
        width: btnRect.width,
      });
    }
  }, [deckFormat, btnRefs]);

  useEffect(() => {
    setLocalDeckId(selectedDeckId);
  }, [selectedDeckId]);

  useEffect(() => {
    setLoading(true);
    const fetchAll = async () => {
      try {
        const meta = await getMetaDecks();
        setMetaDecks(
          meta
            .filter((d) => {
              const mode =
                (d as { mode?: string; deckFormat?: string }).deckFormat ??
                (d as { mode?: string }).mode ??
                "Master Duel";
              return mode === deckFormat;
            })
            .map(formatDeck),
        );

        if (user) {
          const mine = await getUserDecks(user.id);
          setUserDecks(
            mine
              .filter((d) => {
                const mode =
                  (d as { mode?: string; deckFormat?: string }).deckFormat ??
                  (d as { mode?: string }).mode ??
                  "Master Duel";
                return mode === deckFormat;
              })
              .map(formatDeck),
          );
        } else {
          setUserDecks([]);
        }
      } catch {
        // Soft-fail: empty lists
      }
      setLoading(false);
    };
    void fetchAll();
  }, [user, deckFormat]);

  const allDecks = useMemo(
    () => [...userDecks, ...metaDecks],
    [userDecks, metaDecks],
  );

  const handleAnalyze = () => {
    if (!localDeckId) return;
    const deck = allDecks.find((d) => d.id === localDeckId);
    if (!deck) return;
    onAnalyze({ deck });
  };

  return (
    <Card className="w-full md:w-80 shrink-0 glass-panel">
      <CardHeader>
        <CardTitle className="text-white font-display tracking-wider">
          PROBABILITY LAB
        </CardTitle>
        <CardDescription className="text-white/70">
          Opening hand consistency via exact hypergeometric odds — not a duel
          simulator.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <div
            ref={containerRef}
            className="relative flex w-fit bg-white/5 border border-white/10 backdrop-blur-xl rounded-lg"
          >
            <span
              className="absolute top-0 bottom-0 transition-all duration-200 bg-white/10 rounded-lg"
              style={{ ...sliderStyle, zIndex: 0 }}
            />
            {DECK_MODES.map((mode) => (
              <button
                key={mode}
                ref={btnRefs[mode]}
                type="button"
                onClick={() => {
                  setDeckFormat(mode);
                  updateDeckMode(mode);
                  setLocalDeckId(null);
                }}
                className={`relative z-10 px-3 py-2 font-semibold transition-colors duration-200 focus:outline-none font-display text-xs flex items-center justify-center gap-1
                  ${deckFormat === mode ? "text-white" : "text-white/60"}`}
                aria-pressed={deckFormat === mode}
                style={{
                  background: "transparent",
                  position: "relative",
                }}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="block font-medium text-white/80 font-display text-xs">
              What this lab measures
            </label>
            <Dialog open={infoModalOpen} onOpenChange={setInfoModalOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-5 w-5 text-white/80 hover:text-white hover:bg-white/10"
                  aria-label="Lab information"
                >
                  <Info className="h-4 w-4" />
                </Button>
              </DialogTrigger>
              <DialogContent className="text-white max-w-2xl bg-white/10 border border-white/20 backdrop-blur-xl">
                <DialogHeader>
                  <DialogTitle className="text-white/90 font-display">
                    Opening Hand & Hypergeometric Lab
                  </DialogTitle>
                  <DialogDescription className="text-white/70">
                    Truthful consistency math from card role bitmasks — no fake
                    game engine.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 mt-4 text-sm text-white/80">
                  <p>
                    <strong className="text-white">Starter access</strong> —
                    P(≥1 starter) in a 5-card (going 1st) or 6-card (going 2nd)
                    opening hand.
                  </p>
                  <p>
                    <strong className="text-white">2+ interaction</strong> —
                    P(≥2 Hand Traps / Board Breakers) in the opening hand.
                  </p>
                  <p>
                    <strong className="text-white">Brick chance</strong> — P(≥1
                    Garnet/Brick) in the opening hand.
                  </p>
                  <p>
                    <strong className="text-white">Draw lab</strong> — Fisher–Yates
                    deal tagged Playable / Brick / Interaction-Heavy. Labeled as
                    opening-hand analysis only.
                  </p>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <div>
          <label className="block mb-2 font-medium text-white/80">
            Your Deck
          </label>
          <Select
            value={localDeckId || ""}
            onValueChange={(v) => setLocalDeckId(v)}
          >
            <SelectTrigger className="bg-white/10 border-white/20 text-white focus:outline-none rounded-lg">
              <SelectValue
                placeholder={
                  loading
                    ? "Loading decks…"
                    : allDecks.length === 0
                      ? "No decks"
                      : "Choose a deck"
                }
              />
            </SelectTrigger>
            <SelectContent className="bg-white/20 border-white/30 backdrop-blur-xl rounded-lg">
              {userDecks.length > 0 && (
                <>
                  <div className="font-bold px-2 py-1 text-white/80">
                    Your Decks
                  </div>
                  {userDecks.map((deck) => (
                    <SelectItem
                      key={deck.id}
                      value={deck.id}
                      className="text-white focus:bg-white/20 focus:text-white"
                    >
                      {deck.name}
                    </SelectItem>
                  ))}
                </>
              )}
              {metaDecks.length > 0 && (
                <>
                  <div className="font-bold px-2 py-1 text-white/80">
                    Meta Decks
                  </div>
                  {metaDecks.map((deck) => (
                    <SelectItem
                      key={`meta-${deck.id}`}
                      value={deck.id}
                      className="text-white focus:bg-white/20 focus:text-white"
                    >
                      {deck.name}
                    </SelectItem>
                  ))}
                </>
              )}
            </SelectContent>
          </Select>
          {!user && (
            <p className="mt-2 text-xs text-white/60">
              <button
                type="button"
                className="underline hover:text-white transition-colors"
                onClick={() => openLoginModal()}
              >
                Log in
              </button>{" "}
              to analyze your saved decks. Meta decks work without login.
            </p>
          )}
        </div>
      </CardContent>
      <CardFooter className="flex flex-col gap-2">
        <Button
          onClick={handleAnalyze}
          disabled={analyzeLoading || loading || !localDeckId}
          className="w-full"
        >
          {analyzeLoading ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Loading roles…
            </>
          ) : (
            <>
              <FlaskConical className="h-4 w-4 mr-2" />
              Analyze Opening Hands
            </>
          )}
        </Button>
      </CardFooter>
    </Card>
  );
}
