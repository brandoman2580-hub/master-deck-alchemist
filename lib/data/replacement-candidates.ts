import type {
  GetReplacementCandidatesArgs,
  ReplacementCandidate,
} from "@/types/card-intelligence";
import { createClient } from "@/utils/supabase/client";

const supabase = createClient();

/**
 * Thin client for get_replacement_candidates RPC (Strategist grounding pool).
 */
export async function getReplacementCandidates(
  args: GetReplacementCandidatesArgs,
): Promise<ReplacementCandidate[]> {
  const { data, error } = await supabase.rpc("get_replacement_candidates", {
    p_deck_id: args.p_deck_id,
    p_needed_role_mask: args.p_needed_role_mask,
    p_avoid_lock_mask: args.p_avoid_lock_mask ?? 0,
    p_limit: args.p_limit ?? 8,
  });

  if (error) throw error;
  return (data ?? []) as ReplacementCandidate[];
}
