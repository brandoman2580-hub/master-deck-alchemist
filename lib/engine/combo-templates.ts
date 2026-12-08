import type { EngineFormat } from "./types";
import type { ComboTemplateRow } from "./combos";

/**
 * Facts Brain combo_templates were dropped in v1 Hardened PR 3.
 * Kept as a no-op so Workshop/getFacts call sites compile until UI prune.
 */
export async function loadComboTemplates(
  _format: EngineFormat,
  _archetypeName?: string | null,
): Promise<ComboTemplateRow[]> {
  return [];
}
