/**
 * Compatibility shim — prefer `@/utils/supabase/client` in new code.
 */
export {
  createClient,
  getAccessToken,
} from "@/utils/supabase/client";

import { createClient } from "@/utils/supabase/client";

/** Legacy singleton used by restored master API modules. */
export const supabase = createClient();

/** Edge Function base URL (legacy named export used by restored deck-tester agent). */
export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;