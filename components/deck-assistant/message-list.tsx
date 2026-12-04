"use client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { ThumbsUp, ThumbsDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Message } from "./chat-interface-types";
import { CardSlideshow } from "./card-slideshow";
import type { Card } from "@/types/card";
import type { DeckSection } from "@/types/types";
import { submitTelemetryFeedback } from "@/lib/api/recommendationFeedback";

interface MessageListProps {
  messages: Message[];
  onAddCard?: (card: Card, section: DeckSection) => void;
  deckFingerprint?: string;
  conversationId?: string;
  onFeedbackDisapproved?: (cardIds: number[]) => void;
}

interface FeedbackNotice {
  tone: "saved" | "error";
  text: string;
}

/**
 * Message List Component
 * User messages are plain text (right-aligned), assistant messages are rounded
 * bubbles (left-aligned) using legible Open Sans body typography.
 */
export function MessageList({
  messages,
  onAddCard,
  deckFingerprint,
  conversationId,
  onFeedbackDisapproved,
}: MessageListProps) {
  const [feedbackStates, setFeedbackStates] = useState<
    Map<string, "approved" | "disapproved" | null>
  >(new Map());
  const [feedbackNotices, setFeedbackNotices] = useState<
    Map<string, FeedbackNotice>
  >(new Map());

  useEffect(() => {
    if (conversationId) {
      const storageKey = `deck-assistant-feedback-${conversationId}`;
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as Record<
            string,
            "approved" | "disapproved" | null
          >;
          setFeedbackStates(new Map(Object.entries(parsed)));
        } catch {
          // ignore malformed local cache
        }
      }
    }
  }, [conversationId]);

  useEffect(() => {
    if (conversationId && feedbackStates.size > 0) {
      const storageKey = `deck-assistant-feedback-${conversationId}`;
      const toSave = Object.fromEntries(feedbackStates);
      localStorage.setItem(storageKey, JSON.stringify(toSave));
    }
  }, [feedbackStates, conversationId]);

  const handleFeedback = async (
    messageId: string,
    feedback: "approved" | "disapproved",
  ) => {
    const message = messages.find((m) => m.id === messageId);
    if (!message || message.role !== "assistant" || message.isError) {
      return;
    }

    const previousFeedback = feedbackStates.get(messageId);
    setFeedbackStates((prev) => {
      const newMap = new Map(prev);
      newMap.set(messageId, feedback);
      return newMap;
    });
    setFeedbackNotices((prev) => {
      const newMap = new Map(prev);
      newMap.set(messageId, { tone: "saved", text: "Saving feedback..." });
      return newMap;
    });

    if (feedback === "disapproved" && message.recommendations?.length) {
      const ids = message.recommendations
        .map((r) => r.cardId)
        .filter((id) => Number.isFinite(id) && id > 0);
      if (ids.length > 0) {
        onFeedbackDisapproved?.(ids);
      }
    }

    const effectiveFingerprint =
      deckFingerprint || `deck-assistant-${conversationId || "session"}`;

    try {
      await submitTelemetryFeedback({
        deckFingerprint: effectiveFingerprint,
        suggestionId: `deck-assistant-${messageId}`,
        accepted: feedback === "approved",
        cardId: message.recommendations?.[0]
          ? String(message.recommendations[0].cardId)
          : undefined,
        context: {
          originalQuestion:
            messages[messages.indexOf(message) - 1]?.content || "",
          receivedCount: message.recommendations?.length || 0,
        },
      });
      setFeedbackNotices((prev) => {
        const newMap = new Map(prev);
        newMap.set(messageId, {
          tone: "saved",
          text:
            feedback === "approved"
              ? "Saved — marked helpful"
              : "Saved — marked not helpful",
        });
        return newMap;
      });
    } catch {
      setFeedbackStates((prev) => {
        const newMap = new Map(prev);
        newMap.set(messageId, previousFeedback || null);
        return newMap;
      });
      setFeedbackNotices((prev) => {
        const newMap = new Map(prev);
        newMap.set(messageId, {
          tone: "error",
          text: "Could not save feedback right now.",
        });
        return newMap;
      });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {messages.map((message) => {
        const feedbackState = feedbackStates.get(message.id);
        const feedbackNotice = feedbackNotices.get(message.id);
        const hasRecommendations =
          message.recommendations && message.recommendations.length > 0;
        const showFeedback =
          message.role === "assistant" &&
          !message.isError &&
          message.content.trim().length > 0;

        return (
          <motion.div
            key={message.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className={`flex flex-col ${message.role === "user" ? "items-end" : "items-start"}`}
          >
            {message.role === "user" ? (
              <p className="font-open-sans text-white/90 text-sm leading-relaxed [text-wrap:pretty] max-w-[65ch] break-words">
                {message.content}
              </p>
            ) : (
              <div className="bg-white/10 border border-white/20 backdrop-blur-xl rounded-2xl px-4 py-3 max-w-[85%] flex flex-col gap-3">
                <p className="font-open-sans text-white text-sm leading-relaxed [text-wrap:pretty] max-w-[65ch] break-words whitespace-pre-wrap">
                  {message.content}
                </p>
                {hasRecommendations && onAddCard && (
                  <div className="mt-2 -mx-2">
                    <CardSlideshow
                      recommendations={message.recommendations!}
                      onAddCard={onAddCard}
                    />
                  </div>
                )}
                {showFeedback && (
                  <div className="flex flex-wrap items-center gap-2 mt-2 pt-2 border-t border-white/10">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleFeedback(message.id, "approved")}
                      aria-pressed={feedbackState === "approved"}
                      className={`font-open-sans h-7 px-2 text-xs ${
                        feedbackState === "approved"
                          ? "bg-white/20 text-white"
                          : "text-white/70 hover:text-white hover:bg-white/10"
                      }`}
                      aria-label="Helpful"
                    >
                      <ThumbsUp className="h-3 w-3 mr-1" aria-hidden="true" />
                      Helpful
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleFeedback(message.id, "disapproved")}
                      aria-pressed={feedbackState === "disapproved"}
                      className={`font-open-sans h-7 px-2 text-xs ${
                        feedbackState === "disapproved"
                          ? "bg-white/20 text-white"
                          : "text-white/70 hover:text-white hover:bg-white/10"
                      }`}
                      aria-label="Not helpful"
                    >
                      <ThumbsDown className="h-3 w-3 mr-1" aria-hidden="true" />
                      Not helpful
                    </Button>
                    <span
                      aria-live="polite"
                      role={feedbackNotice?.tone === "error" ? "alert" : "status"}
                      data-testid={`feedback-status-${message.id}`}
                      className={`font-open-sans text-xs ml-auto ${
                        feedbackNotice?.tone === "error"
                          ? "text-red-300"
                          : "text-emerald-300"
                      }`}
                    >
                      {feedbackNotice?.text ?? ""}
                    </span>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        );
      })}
    </div>
  );
}
