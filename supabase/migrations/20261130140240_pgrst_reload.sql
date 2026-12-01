-- Reload PostgREST schema cache so new RPCs appear in the Data API.
notify pgrst, 'reload schema';
