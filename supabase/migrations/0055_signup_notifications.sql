-- The admin's bell says when somebody is waiting to join.
--
-- An account is not a membership (0042): a new sign-up sees a waiting room until the admin
-- lets them in. Until now the only word of it was a row on the admin's Home page, seen if
-- the admin happened to open Home. Everything else that happens to a member reaches the bell;
-- this now does too.
--
-- The notification is written by the database, not by the person waiting: they are not a
-- member, so the insert policy on notifications (rightly) refuses them, and they are never
-- told who the admin is. It is written when their profile row is first made, which is the
-- moment they have confirmed their email and opened the site, the same accounts the admin's
-- list shows (list_club_accounts). One for each admin, once for each account, and it is taken
-- off the bell again when anybody decides about that account, so the bell never says someone
-- is waiting who isn't.
--
-- A notification is never a reason a profile can't be made: whatever goes wrong in here is
-- swallowed, and the profile is saved regardless.

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('comment', 'like', 'trip_join', 'trip_expense', 'map_invite', 'signup'));
alter table public.notifications drop constraint if exists notifications_target_type_check;
alter table public.notifications add constraint notifications_target_type_check
  check (target_type in ('personal_best', 'fish_year_catch', 'tournament_entry', 'trip', 'waypoint_map', 'club_member'));

create or replace function public.tell_admins_someone_is_waiting()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Somebody already decided about (a member, or turned down) is not waiting.
  if exists (select 1 from public.club_members m where m.user_id = new.id) then
    return new;
  end if;
  -- The admin's list holds confirmed emails only; so does the bell.
  if not exists (select 1 from auth.users u where u.id = new.id and u.email_confirmed_at is not null) then
    return new;
  end if;
  insert into public.notifications (recipient_id, actor_id, actor_name, type, target_type, target_id, preview)
  select m.user_id, new.id, left(coalesce(nullif(btrim(new.display_name), ''), 'New angler'), 80), 'signup', 'club_member', new.id, ''
  from public.club_members m
  where m.is_admin and m.status = 'approved'
    and not exists (
      select 1 from public.notifications n
      where n.recipient_id = m.user_id and n.type = 'signup' and n.target_id = new.id
    );
  return new;
exception when others then
  return new;
end;
$$;

revoke all on function public.tell_admins_someone_is_waiting() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.tell_admins_someone_is_waiting() from anon, authenticated;
  end if;
end $$;

create or replace trigger tell_admins_someone_is_waiting after insert on public.profiles
  for each row execute function public.tell_admins_someone_is_waiting();

-- Decided: let in, turned down, or removed. Nobody is waiting any more, on anybody's bell.
create or replace function public.clear_waiting_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.notifications n where n.type = 'signup' and n.target_id = new.user_id;
  return new;
exception when others then
  return new;
end;
$$;

revoke all on function public.clear_waiting_notifications() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.clear_waiting_notifications() from anon, authenticated;
  end if;
end $$;

create or replace trigger clear_waiting_notifications after insert or update on public.club_members
  for each row execute function public.clear_waiting_notifications();

-- Only the database says somebody is waiting: a member can't put one of these on the admin's
-- bell under their own name. (The rest of the policy is as 0042 wrote it.)
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notifications' and policyname = 'Members notify others as themselves') then
    drop policy "Members notify others as themselves" on public.notifications;
  end if;
end $$;

create policy "Members notify others as themselves" on public.notifications for insert to authenticated
  with check ((select public.is_member()) and actor_id = (select auth.uid()) and actor_id <> recipient_id and type <> 'signup');
