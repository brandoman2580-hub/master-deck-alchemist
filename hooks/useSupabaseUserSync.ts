import { useEffect } from "react";
import { useUserStore } from "../store/useUserStore";
import { createClient } from "@/utils/supabase/client";
import { clearSignedInDeckState } from "@/lib/deck/clear-signed-in-deck-state";

export function useSupabaseUserSync() {
  const setUser = useUserStore((state) => state.setUser);

  useEffect(() => {
    const supabase = createClient();

    // Get current user on mount
    supabase.auth.getUser().then(({ data }) => setUser(data.user ?? null));

    // Listen for auth state changes
    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === "SIGNED_OUT") {
          clearSignedInDeckState();
        }
        setUser(session?.user ?? null);
      },
    );

    return () => {
      listener?.subscription.unsubscribe();
    };
  }, [setUser]);
}
