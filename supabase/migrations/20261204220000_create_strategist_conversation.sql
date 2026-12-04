-- Always-create conversation RPC for Strategist "New Conversation".
-- get_or_create_conversation reuses the latest deck/user thread (ORDER BY updated_at DESC LIMIT 1)
-- which caused T-19 pile-up when the client omitted conversation_id after closing a chat.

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
  v_snapshot jsonb := COALESCE(p_deck_snapshot, '{}'::jsonb);
  v_fingerprint text;
BEGIN
  IF p_deck_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'deck_id and user_id are required';
  END IF;

  v_fingerprint := public.generate_deck_fingerprint(
    v_snapshot->'main',
    v_snapshot->'extra',
    v_snapshot->'side'
  );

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

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_strategist_conversation(uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_strategist_conversation(uuid, uuid, jsonb)
  TO authenticated, service_role;
