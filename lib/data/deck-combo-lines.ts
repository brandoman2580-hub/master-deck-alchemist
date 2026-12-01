import type {
  ComboFlowPayload,
  DeckComboGraph,
  DeckComboLineRecord,
} from "@/lib/combos/deck-combo-graph";
import { comboFlowPayload } from "@/lib/combos/deck-combo-graph";

const REMOVED =
  "Combo boards were removed in v1 Hardened. Use Deck Tester / Strategist instead.";

/**
 * deck_combo_lines was dropped in PR 3. Persistence APIs are intentional no-ops
 * / soft failures so remaining Workshop Combos UI does not query a missing table.
 */

/** Lines for one deck — always empty after combo surface drop. */
export async function listDeckComboLines(
  _deckId: string,
): Promise<DeckComboLineRecord[]> {
  return [];
}

export async function createDeckComboLine(_input: {
  deckId: string;
  name: string;
  graph: DeckComboGraph;
}): Promise<DeckComboLineRecord> {
  throw new Error(REMOVED);
}

export async function renameDeckComboLine(
  _id: string,
  _name: string,
): Promise<void> {
  throw new Error(REMOVED);
}

export async function saveDeckComboGraph(
  _id: string,
  _graph: DeckComboGraph,
): Promise<void> {
  throw new Error(REMOVED);
}

/**
 * Writes the board document. Image URLs and Ash warnings are not stored.
 * After PR 3 this only returns a client-side flow payload (no DB write).
 */
export async function saveComboToDeck(
  _deckId: string,
  _lineId: string,
  graph: DeckComboGraph,
  cardsById: ReadonlyMap<
    number,
    {
      card_images?: {
        image_url_small?: string;
        image_url?: string;
      }[];
    }
  > = new Map(),
  remainingFor: (cardId: number) => number = () => 0,
): Promise<ComboFlowPayload> {
  return comboFlowPayload(graph, cardsById, remainingFor);
}

export async function deleteDeckComboLine(_id: string): Promise<void> {
  throw new Error(REMOVED);
}
