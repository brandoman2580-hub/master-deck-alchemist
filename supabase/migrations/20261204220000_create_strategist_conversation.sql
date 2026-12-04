-- Always-create conversation RPC for Strategist "New Conversation".
-- get_or_create_conversation reuses the latest deck thread and caused T-19 pile-up
-- when the client omitted conversation_id after closing a chat.

CREATE OR REPLACE FUNCTION public.create_strategist_conversation(
  p_deck_id uuid,
  p_user_id uuid,
  p_deck_snapshot jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_deck_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'deck_id and user_id are required';
  END IF;

  BEGIN
    INSERT INTO public.chatbot_conversations (deck_id, user_id, deck_snapshot)
    VALUES (p_deck_id, p_user_id, COALESCE(p_deck_snapshot, '{}'::jsonb))
    RETURNING id INTO v_id;
  EXCEPTION
    WHEN undefined_column THEN
      BEGIN
        INSERT INTO public.chatbot_conversations (deck_id, user_id)
        VALUES (p_deck_id, p_user_id)
        RETURNING id INTO v_id;
      EXCEPTION
        WHEN undefined_column THEN
          INSERT INTO public.chatbot_conversations (deck_id)
          VALUES (p_deck_id)
          RETURNING id INTO v_id;
      END;
  END;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_strategist_conversation(uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_strategist_conversation(uuid, uuid, jsonb)
  TO authenticated, service_role;
