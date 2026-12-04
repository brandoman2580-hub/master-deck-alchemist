-- T-19 follow-up: allow multiple Strategist conversations per deck+user.
--
-- Root cause after #33: chatbot_conversations had UNIQUE (deck_id, user_id)
-- via constraint/index unique_deck_conversation. That made every
-- create_strategist_conversation / client-minted insert fail once a thread
-- already existed, so "New Conversation" could never isolate — turns kept
-- appending into the single deck thread (get_or_create_conversation reuse).

ALTER TABLE public.chatbot_conversations
  DROP CONSTRAINT IF EXISTS unique_deck_conversation;
DROP INDEX IF EXISTS public.unique_deck_conversation;

-- Keep lookup indexes for History (already present on many envs; IF NOT EXISTS is safe).
CREATE INDEX IF NOT EXISTS idx_chatbot_conversations_deck_user_updated
  ON public.chatbot_conversations (deck_id, user_id, updated_at DESC);

-- Accept an optional client-minted conversation id so the Edge resolve path
-- can insert the exact UUID the client already bound to the new thread.
-- search_path includes extensions so generate_deck_fingerprint can call digest().
CREATE OR REPLACE FUNCTION public.create_strategist_conversation(
  p_deck_id uuid,
  p_user_id uuid,
  p_deck_snapshot jsonb DEFAULT '{}'::jsonb,
  p_conversation_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id uuid;
  v_snapshot jsonb := COALESCE(p_deck_snapshot, '{}'::jsonb);
  v_fingerprint text;
BEGIN
  IF p_deck_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'deck_id and user_id are required';
  END IF;

  BEGIN
    v_fingerprint := public.generate_deck_fingerprint(
      COALESCE(v_snapshot->'main', '[]'::jsonb),
      COALESCE(v_snapshot->'extra', '[]'::jsonb),
      COALESCE(v_snapshot->'side', '[]'::jsonb)
    );
  EXCEPTION WHEN OTHERS THEN
    v_fingerprint := 'unknown';
  END;

  IF p_conversation_id IS NULL THEN
    INSERT INTO public.chatbot_conversations (
      deck_id,
      user_id,
      deck_snapshot,
      deck_fingerprint
    )
    VALUES (
      p_deck_id,
      p_user_id,
      v_snapshot,
      COALESCE(v_fingerprint, 'unknown')
    )
    RETURNING id INTO v_id;
  ELSE
    INSERT INTO public.chatbot_conversations (
      id,
      deck_id,
      user_id,
      deck_snapshot,
      deck_fingerprint
    )
    VALUES (
      p_conversation_id,
      p_deck_id,
      p_user_id,
      v_snapshot,
      COALESCE(v_fingerprint, 'unknown')
    )
    RETURNING id INTO v_id;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_strategist_conversation(uuid, uuid, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_strategist_conversation(uuid, uuid, jsonb, uuid)
  TO authenticated, service_role;

-- Keep the 3-arg overload working for older Edge bundles / callers.
CREATE OR REPLACE FUNCTION public.create_strategist_conversation(
  p_deck_id uuid,
  p_user_id uuid,
  p_deck_snapshot jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  RETURN public.create_strategist_conversation(
    p_deck_id,
    p_user_id,
    p_deck_snapshot,
    NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_strategist_conversation(uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_strategist_conversation(uuid, uuid, jsonb)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
