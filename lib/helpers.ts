/**
 * Compatibility barrel for production v1 UI (`@/lib/helpers`).
 */
export { openLoginModal } from "@/hooks/useOpenLoginModal";
export {
  filterCards,
  getAllowedCopies,
  getArchetypeName,
  getDisabledCards,
  normalizeImportedDeck,
  sanitizeAiText,
} from "@/lib/deck/import";
