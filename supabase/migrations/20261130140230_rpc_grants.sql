-- v1 Hardened PR 3: revoke default public execute on get_replacement_candidates
revoke all on function public.get_replacement_candidates(uuid, integer, integer, integer) from public;
