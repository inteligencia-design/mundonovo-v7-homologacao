-- Apply to the contracts project only when the production integration is ready.
-- Existing grants and Auth users are read in place.
grant usage on schema auth, portal_v7_private to service_role;
grant select (id,email,email_confirmed_at,deleted_at,banned_until,raw_user_meta_data) on auth.users to service_role;
grant select (pricing_user_id,contracts_user_id,active) on portal_v7_private.contract_sso_links to service_role;

create or replace function public.portal_v7_admin_directory(p_digest text)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with admin as (
    select 1
    from public.portal_v7_authorize_module(p_digest, 'user_admin') a
    where a.issuer = 'contracts'
      and exists (
        select 1 from auth.users u where u.id = a.user_id and u.deleted_at is null
          and (u.banned_until is null or u.banned_until <= statement_timestamp())
      )
  ), portal_identities as (
    select g.issuer, g.user_id, array_agg(g.module_name order by g.module_name) as grants
    from portal_v7_private.module_grants g
    where exists (select 1 from admin)
    group by g.issuer, g.user_id
    having bool_or(g.module_name = 'portal')
  )
  select jsonb_build_object(
    'identities', coalesce((
      select jsonb_agg(jsonb_build_object(
        'issuer', i.issuer, 'id', i.user_id, 'grants', i.grants,
        'email', u.email,
        'name', coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''),
        'active', case when i.issuer = 'contracts' then
          u.email_confirmed_at is not null and u.deleted_at is null
          and (u.banned_until is null or u.banned_until <= statement_timestamp())
        end
      ) order by i.issuer, i.user_id)
      from portal_identities i
      left join auth.users u on i.issuer = 'contracts' and i.user_id = u.id
    ), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object('pricingId', l.pricing_user_id, 'contractsId', l.contracts_user_id))
      from portal_v7_private.contract_sso_links l
      where l.active
        and exists (select 1 from portal_identities i where i.issuer='pricing' and i.user_id=l.pricing_user_id)
        and exists (select 1 from portal_identities i where i.issuer='contracts' and i.user_id=l.contracts_user_id)
    ), '[]'::jsonb)
  )
  where exists (select 1 from admin)
$$;
revoke all on function public.portal_v7_admin_directory(text) from public, anon, authenticated;
grant execute on function public.portal_v7_admin_directory(text) to service_role;
