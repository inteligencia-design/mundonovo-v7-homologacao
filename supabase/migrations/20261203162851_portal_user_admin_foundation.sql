create schema if not exists portal_v7_private;
revoke all on schema portal_v7_private from public, anon, authenticated;

create table portal_v7_private.user_admin_audit (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  actor_user_id uuid not null,
  target_issuer text not null check (target_issuer in ('contracts', 'pricing')),
  target_user_id uuid not null,
  action text not null check (action in ('permissions_updated', 'user_blocked', 'user_deleted')),
  previous_modules text[] not null,
  next_modules text[] not null
);
alter table portal_v7_private.user_admin_audit enable row level security;
revoke all on portal_v7_private.user_admin_audit from public, anon, authenticated;

create table portal_v7_private.managed_module_grants (
  issuer text not null check (issuer in ('contracts', 'pricing')),
  user_id uuid not null,
  module_name text not null check (module_name in (
    'quotes', 'supply', 'news', 'intelligence', 'calculator', 'stocks',
    'shipping', 'refineries', 'contracts', 'products', 'curve', 'comex', 'portfolio'
  )),
  primary key (issuer, user_id, module_name)
);
alter table portal_v7_private.managed_module_grants enable row level security;
revoke all on portal_v7_private.managed_module_grants from public, anon, authenticated;

create table portal_v7_private.managed_users (
  issuer text not null check (issuer in ('contracts', 'pricing')),
  user_id uuid not null,
  revision bigint not null default 1 check (revision > 0),
  blocked_at timestamptz,
  primary key (issuer, user_id)
);
alter table portal_v7_private.managed_users enable row level security;
revoke all on portal_v7_private.managed_users from public, anon, authenticated;
alter table portal_v7_private.managed_module_grants
  add foreign key (issuer, user_id)
  references portal_v7_private.managed_users (issuer, user_id)
  on delete cascade;
grant usage on schema portal_v7_private to service_role;
grant select, insert, update, delete on portal_v7_private.managed_module_grants, portal_v7_private.managed_users to service_role;
grant select, insert on portal_v7_private.user_admin_audit to service_role;
grant usage on sequence portal_v7_private.user_admin_audit_id_seq to service_role;
