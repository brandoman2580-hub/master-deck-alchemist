"use client";

import { useState } from "react";
import { DeckType, DeckMode } from "@/types/types";
import { ChatInterface } from "./chat-interface";
import { ConversationHistoryModal } from "./conversation-history-modal";
import { History, Info, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useUserStore } from "@/store/useUserStore";
import { openLoginModal } from "@/lib/helpers";
import { isValidUuid } from "@/lib/utils/uuid";
import { Badge } from "@/components/ui/badge";

interface DeckAssistantProps {
  currentDeck: DeckType;
  deckFormat: DeckMode;
}

/**
 * Strategist panel (Card Library Assistant entry — `deck-assistant`).
 * Signed-in only; deck profile required. No Deck Tester entry.
 */
export function DeckAssistant({ currentDeck, deckFormat }: DeckAssistantProps) {
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [threadEpoch, setThreadEpoch] = useState(0);
  const [isHistoryModalCollapsed, setIsHistoryModalCollapsed] = useState(true);
  const [isInfoDialogOpen, setIsInfoDialogOpen] = useState(false);
  const user = useUserStore((state) => state.user);
  
  // Check if deck is empty
  const isDeckEmpty = 
    currentDeck.mainDeck.length === 0 &&
    currentDeck.extraDeck.length === 0 &&
    currentDeck.sideDeck.length === 0;
  
  const isAuthenticated = !!user;

  // Note: Conversation persistence is handled in ChatInterface component
  // We don't reset conversationId here to allow persistence across deck changes

  const handleSelectConversation = (convId: string) => {
    setConversationId(convId);
    setIsHistoryModalCollapsed(true);
  };

  const handleNewConversation = () => {
    // Wipe local thread first so the previous conversation cannot pile into the next.
    if (typeof window !== "undefined" && isValidUuid(currentDeck.id)) {
      try {
        localStorage.removeItem(`deck-assistant-conversation-${currentDeck.id}`);
      } catch {
        // ignore
      }
    }
    setConversationId(undefined);
    setThreadEpoch((n) => n + 1);
    setIsHistoryModalCollapsed(true);
  };

  const canLoadHistory = isAuthenticated && isValidUuid(currentDeck.id);

  return (
    <div className="flex flex-col relative h-[calc(100vh-250px)]">
      {/* History, Info & Beta Header Controls */}
      <div className="absolute top-4 left-4 z-30 flex items-center gap-2">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  if (!isAuthenticated) {
                    openLoginModal();
                  } else {
                    setIsHistoryModalCollapsed(!isHistoryModalCollapsed);
                  }
                }}
                disabled={!isAuthenticated}
                aria-label="Conversation history"
                className={`h-8 w-8 bg-white/10 border border-white/20 text-white ${
                  isAuthenticated
                    ? "hover:bg-white/15"
                    : "opacity-50 cursor-not-allowed relative group"
                }`}
              >
                <History className="h-4 w-4" aria-hidden="true" />
                {!isAuthenticated && (
                  <Lock className="h-3 w-3 absolute -top-0.5 -right-0.5 text-red-400 opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
                )}
              </Button>
            </TooltipTrigger>
            {!isAuthenticated && (
              <TooltipContent>
                <p>Please log in to use this feature</p>
              </TooltipContent>
            )}
          </Tooltip>
        </TooltipProvider>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  if (!isAuthenticated) {
                    openLoginModal();
                  } else {
                    setIsInfoDialogOpen(true);
                  }
                }}
                disabled={!isAuthenticated}
                className={`h-8 w-8 bg-white/10 border border-white/20 text-white ${
                  isAuthenticated
                    ? "hover:bg-white/15"
                    : "opacity-50 cursor-not-allowed relative group"
                }`}
                aria-label="How to use Strategist"
              >
                <Info className="h-4 w-4" aria-hidden="true" />
                {!isAuthenticated && (
                  <Lock className="h-3 w-3 absolute -top-0.5 -right-0.5 text-red-400 opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
                )}
              </Button>
            </TooltipTrigger>
            {!isAuthenticated && (
              <TooltipContent>
                <p>Please log in to use this feature</p>
              </TooltipContent>
            )}
          </Tooltip>
        </TooltipProvider>
        <Badge
          variant="outline"
          className="h-6 px-2 text-xs font-medium tracking-wide border-cyan-400/40 bg-cyan-500/10 text-cyan-200"
        >
          Beta
        </Badge>
      </div>

      {/* Conversation History Dialog */}
      {canLoadHistory && currentDeck.id && (
        <ConversationHistoryModal
          deckId={currentDeck.id}
          currentConversationId={conversationId}
          onSelectConversation={handleSelectConversation}
          onNewConversation={handleNewConversation}
          isCollapsed={isHistoryModalCollapsed}
          onToggleCollapse={() => setIsHistoryModalCollapsed(true)}
        />
      )}

      {/* Chat Interface */}
      <div className="flex-1 min-h-0">
        <ChatInterface
          key={`strategist-thread-${threadEpoch}`}
          currentDeck={currentDeck}
          deckFormat={deckFormat}
          conversationId={conversationId}
          threadEpoch={threadEpoch}
          onConversationChange={(id) => setConversationId(id)}
          isAuthenticated={isAuthenticated}
          isDeckEmpty={isDeckEmpty}
        />
      </div>

      {/* Information Dialog */}
      <Dialog open={isInfoDialogOpen} onOpenChange={setIsInfoDialogOpen}>
        <DialogContent className="max-w-2xl bg-white/10 border border-white/20 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl font-bold text-white flex items-center gap-2">
              <Info className="h-5 w-5 text-white/80" aria-hidden="true" />
              How to Use Strategist
            </DialogTitle>
            <DialogDescription className="font-open-sans text-white/80 pt-2 leading-relaxed">
              Get deck analysis, summoning breakdowns, and card suggestions grounded in your live deck and official card texts.
            </DialogDescription>
          </DialogHeader>
          <div className="font-open-sans space-y-4 text-sm text-white/90 leading-relaxed [text-wrap:pretty] max-h-[60vh] overflow-y-auto pr-2 pt-4">
            <section className="space-y-2">
              <h3 className="font-heading font-semibold text-white/90 text-base">
                Getting Started
              </h3>
              <p className="leading-relaxed text-white/80">
                Strategist reads the exact live deck you have open (Main, Extra, and Side) along with official card text for cards you ask about. Sign in and keep cards on your deck profile to use it.
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="font-heading font-semibold text-white/90 text-base">
                Asking Good Questions
              </h3>
              <ul className="list-disc pl-5 space-y-1 text-white/80">
                <li><strong>Card Ratios:</strong> &ldquo;How can I adjust my card ratios to improve consistency?&rdquo;</li>
                <li><strong>Extra Deck Materials:</strong> &ldquo;How do I summon Blue-Eyes Ultimate Spirit Dragon in this list?&rdquo;</li>
                <li><strong>Specific Needs:</strong> &ldquo;Which hand traps fit this deck going second?&rdquo;</li>
                <li><strong>Deck Optimization:</strong> &ldquo;What should I cut and add to strengthen this list?&rdquo;</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h3 className="font-heading font-semibold text-white/90 text-base">
                Understanding Responses
              </h3>
              <p className="leading-relaxed text-white/80">
                Strategist returns clear advice plus interactive Add cards matched to the legal out-of-deck cards mentioned in its answer:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-white/80">
                <li><strong>Exact Counts:</strong> Reads live Main, Extra, and Side copy counts</li>
                <li><strong>Card Recommendations:</strong> Verified legal cards from the card database</li>
                <li><strong>Beta Limits:</strong> Five unique analyses per 24 hours, then a temporary lock (cached repeats stay free)</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h3 className="font-heading font-semibold text-white/90 text-base">
                Feedback
              </h3>
              <p className="leading-relaxed text-white/80">
                Use Helpful or Not helpful on Strategist responses to help improve future recommendations.
              </p>
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
