create function portal_v7_private.record_staging_auth_deletion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into portal_v7_private.user_admin_audit
    (actor_user_id, target_issuer, target_user_id, action, previous_modules, next_modules)
  select a.actor_user_id, a.target_issuer, a.target_user_id, 'user_deleted', a.previous_modules, '{}'::text[]
  from portal_v7_private.user_admin_audit a
  where a.target_issuer = 'contracts' and a.target_user_id = new.id and a.action = 'user_blocked'
  order by a.id desc limit 1;
  return new;
end $$;
revoke all on function portal_v7_private.record_staging_auth_deletion() from public, anon, authenticated;
create trigger portal_staging_auth_deletion
after update of deleted_at on auth.users for each row
when (old.deleted_at is null and new.deleted_at is not null)
execute function portal_v7_private.record_staging_auth_deletion();
