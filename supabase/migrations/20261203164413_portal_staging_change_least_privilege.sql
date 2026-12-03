create or replace function public.portal_staging_change(p_user uuid, p_session uuid, p_target uuid,
  p_revision bigint, p_modules text[], p_operation text)
returns text language plpgsql security invoker set search_path = '' as $$
declare current_revision bigint;
declare before_modules text[];
begin
  perform pg_catalog.pg_advisory_xact_lock(729120341::bigint);
  if (public.portal_staging_access(p_user, p_session)->>'admin')::boolean is distinct from true then return 'forbidden'; end if;
  if p_operation not in ('update', 'block') or p_modules is null then return 'invalid'; end if;
  if p_operation = 'block' and (p_target = p_user or exists(
    select 1 from portal_v7_private.user_admins where user_id = p_target
  )) then return 'protected'; end if;
  perform 1 from auth.users where id = p_target and deleted_at is null;
  if not found then return 'missing'; end if;
  select revision into current_revision from portal_v7_private.managed_users
    where issuer = 'contracts' and user_id = p_target;
  if coalesce(current_revision, 0) is distinct from p_revision then return 'conflict'; end if;
  select coalesce(array_agg(module_name order by module_name), '{}') into before_modules
    from portal_v7_private.managed_module_grants where issuer = 'contracts' and user_id = p_target;

  insert into portal_v7_private.managed_users as m (issuer, user_id, blocked_at)
  values ('contracts', p_target, case when p_operation = 'block' then statement_timestamp() end)
  on conflict (issuer, user_id) do update set revision = m.revision + 1,
    blocked_at = coalesce(excluded.blocked_at, m.blocked_at);

  delete from portal_v7_private.managed_module_grants where issuer = 'contracts' and user_id = p_target;
  if p_operation = 'update' then
    insert into portal_v7_private.managed_module_grants (issuer, user_id, module_name)
    select distinct 'contracts', p_target, v from unnest(p_modules) as v;
  end if;
  insert into portal_v7_private.user_admin_audit (actor_user_id,target_issuer,target_user_id,action,previous_modules,next_modules)
  values (p_user,'contracts',p_target,case when p_operation = 'block' then 'user_blocked' else 'permissions_updated' end,
    before_modules, case when p_operation = 'block' then '{}'::text[] else p_modules end);
  return 'ok';
end $$;

revoke update (id) on auth.users from service_role;
