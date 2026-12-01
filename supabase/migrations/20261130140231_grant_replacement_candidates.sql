-- v1 Hardened PR 3: grant get_replacement_candidates to authenticated
grant execute on function public.get_replacement_candidates(uuid, integer, integer, integer) to authenticated;
