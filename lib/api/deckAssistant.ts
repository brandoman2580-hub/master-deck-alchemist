/**
 * Production v1 Card Library Strategist client (`deck-assistant` entry).
 * Routes chat to the Strategist Edge Function.
 */
export {
  getConversationHistory,
  getConversationMessages,
  getStrategistBudgetStatus,
  sendChatMessage,
  updateConversationName,
  StrategistApiError,
  type AssistantMode,
  type DeckAssistantChatRequest,
  type DeckAssistantChatResponse,
  type DeckAssistantRecommendation,
  type RatioSuggestion,
  type StrategistBudgetStatus,
  type StrategistLockScope,
  type StrategistTrigger,
} from "@/lib/api/strategist";
