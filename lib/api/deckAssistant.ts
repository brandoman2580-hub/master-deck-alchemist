/**
 * Production v1 Card Library Strategist client (`deck-assistant` entry).
 * Routes chat to the Strategist Edge Function.
 */
export {
  getConversationHistory,
  getConversationMessages,
  sendChatMessage,
  updateConversationName,
  StrategistApiError,
  type DeckAssistantChatRequest,
  type DeckAssistantChatResponse,
  type DeckAssistantRecommendation,
  type RatioSuggestion,
} from "@/lib/api/strategist";
