/**
 * Production v1 Card Library Assistant client.
 * Routes chat to the Strategist Edge Function (deck-assistant edge removed).
 * Rebrand / UX polish lands in PR 5 — keep this panel callable from v1 UI.
 */
export {
  getConversationHistory,
  getConversationMessages,
  sendChatMessage,
  updateConversationName,
  type DeckAssistantChatRequest,
  type DeckAssistantChatResponse,
  type DeckAssistantRecommendation,
  type RatioSuggestion,
} from "@/lib/api/strategist";
