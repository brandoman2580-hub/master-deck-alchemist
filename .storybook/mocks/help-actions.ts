import type { HelpFormState } from "@/lib/help/option-b";
import { HELP_INITIAL_STATE } from "@/lib/help/option-b";

/** Browser-safe stub so Storybook/Vitest never loads node:fs server actions. */
export async function submitHelpFeedback(
  _prev: HelpFormState,
  _formData: FormData,
): Promise<HelpFormState> {
  return HELP_INITIAL_STATE;
}

export { HELP_INITIAL_STATE };
