
create table portal_v7_private.user_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table portal_v7_private.user_admins enable row level security;
revoke all on portal_v7_private.user_admins from public, anon, authenticated;

create function public.portal_staging_access(p_user uuid, p_session uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'admin', exists(select 1 from portal_v7_private.user_admins a where a.user_id = u.id),
    'modules', coalesce((select jsonb_agg(g.module_name order by g.module_name)
      from portal_v7_private.managed_module_grants g where g.issuer = 'contracts' and g.user_id = u.id), '[]'::jsonb))
  from auth.users u
  join auth.sessions s on s.user_id = u.id and s.id = p_session
  join auth.mfa_factors f on f.id = s.factor_id and f.user_id = u.id
  where u.id = p_user and s.aal = 'aal2' and f.status = 'verified' and f.factor_type = 'totp'
    and (s.not_after is null or s.not_after > statement_timestamp())
    and (u.banned_until is null or u.banned_until <= statement_timestamp()) and u.deleted_at is null
    and not exists(select 1 from portal_v7_private.managed_users m
      where m.issuer = 'contracts' and m.user_id = u.id and m.blocked_at is not null)
$$;

create function public.portal_staging_users(p_user uuid, p_session uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', u.id, 'issuer', 'contracts', 'email', u.email,
    'name', left(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''), 200),
    'active', u.email_confirmed_at is not null and m.blocked_at is null and
      (u.banned_until is null or u.banned_until <= statement_timestamp()),
    'canDelete', u.id <> p_user and a.user_id is null,
    'revision', coalesce(m.revision, 0)::text,
    'modules', coalesce((select jsonb_agg(g.module_name order by g.module_name)
      from portal_v7_private.managed_module_grants g where g.issuer = 'contracts' and g.user_id = u.id), '[]'::jsonb)
  ) order by u.email, u.id), '[]'::jsonb)
  from auth.users u
  left join portal_v7_private.managed_users m on m.issuer = 'contracts' and m.user_id = u.id
  left join portal_v7_private.user_admins a on a.user_id = u.id
  where u.deleted_at is null
  having (public.portal_staging_access(p_user, p_session)->>'admin')::boolean is true
$$;

create function public.portal_staging_change(p_user uuid, p_session uuid, p_target uuid,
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
  perform 1 from auth.users where id = p_target and deleted_at is null for update;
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

revoke all on function public.portal_staging_access(uuid,uuid), public.portal_staging_users(uuid,uuid),
  public.portal_staging_change(uuid,uuid,uuid,bigint,text[],text) from public, anon, authenticated;
grant execute on function public.portal_staging_access(uuid,uuid), public.portal_staging_users(uuid,uuid),
  public.portal_staging_change(uuid,uuid,uuid,bigint,text[],text) to service_role;
grant select on portal_v7_private.user_admins to service_role;
grant usage on schema auth to service_role;
grant select on auth.users, auth.sessions, auth.mfa_factors to service_role;
grant update (id) on auth.users to service_role;
