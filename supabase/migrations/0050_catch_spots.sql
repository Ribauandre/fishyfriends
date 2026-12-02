-- Spot caught: where a catch was landed, when the photo posted with it says.
--
-- A phone stamps each photo with where it was taken. The app has always cut that out of the
-- file before it is stored (0041's audit found 21 photos that had gone up with it), and it
-- still does: nothing here puts a position back into a file. What changes is that the app now
-- reads the position first, shows it to whoever is posting, and — if they leave it on — keeps
-- it here, beside the catch, as its "spot caught". Shown to the club unless the poster keeps
-- it private; then only they can read it. They can change their mind afterwards, or take it
-- off altogether.
--
-- It is a table of its own rather than two columns on each catch because row-level security
-- decides rows, not columns: a private spot on a row every member can read could be read by
-- every member, whatever the app chose to show. Here a private spot is a row nobody else's
-- query returns.
--
-- One fish is logged to every place it counts (the Log a catch form writes a row to each), so
-- one photo's position ends up beside each of those rows: one spot a catch row, and exactly
-- one catch a spot. Deleting the catch takes its spot with it.

create table if not exists public.catch_spots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  fish_year_catch_id uuid references public.fish_year_catches(id) on delete cascade,
  personal_best_id uuid references public.personal_bests(id) on delete cascade,
  tournament_entry_id uuid references public.tournament_entries(id) on delete cascade,
  trip_catch_id uuid references public.trip_catches(id) on delete cascade,
  -- Five decimal places is about a metre, which is all a phone knows. Exact decimals, not
  -- floats, so "the same spot" is a plain equality (making a spot private makes it private on
  -- every post of that fish: the app matches on these two numbers).
  lat numeric(7, 5) not null,
  lng numeric(8, 5) not null,
  is_private boolean not null default false,
  created_at timestamptz not null default now(),
  constraint catch_spots_one_catch check (num_nonnulls(fish_year_catch_id, personal_best_id, tournament_entry_id, trip_catch_id) = 1),
  constraint catch_spots_lat_range check (lat between -90 and 90),
  constraint catch_spots_lng_range check (lng between -180 and 180),
  -- A camera with no fix writes 0, 0: that is the Gulf of Guinea, not a spot.
  constraint catch_spots_somewhere check (not (lat = 0 and lng = 0)),
  constraint catch_spots_fish_year_catch_key unique (fish_year_catch_id),
  constraint catch_spots_personal_best_key unique (personal_best_id),
  constraint catch_spots_tournament_entry_key unique (tournament_entry_id),
  constraint catch_spots_trip_catch_key unique (trip_catch_id)
);

create index if not exists catch_spots_user_place_idx on public.catch_spots (user_id, lat, lng);

alter table public.catch_spots enable row level security;

-- Signed-in accounts only, and no more than the app does: a spot is added and removed whole,
-- and the one thing that can be changed afterwards is whether it is private. Not the
-- position, and not which catch it is on (an update that could re-point a spot would let it
-- be hung on somebody else's catch).
do $$
begin
  revoke all on table public.catch_spots from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.catch_spots from anon, authenticated;
    grant select, insert, delete on table public.catch_spots to authenticated;
    grant update (is_private) on table public.catch_spots to authenticated;
    grant all on table public.catch_spots to service_role;
  end if;
end $$;

-- (Looked for before dropping: "drop policy if exists" puts a line in the deploy log for
-- each one that isn't there, which on a first run is all of them.)
do $$
declare
  old_policy text;
begin
  for old_policy in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'catch_spots'
  loop
    execute format('drop policy %I on public.catch_spots', old_policy);
  end loop;
end $$;

-- A shared spot is the club's to see; a private one is its poster's alone. (The poster's own
-- rows are named by a column of the row itself, so reading back the row just inserted passes:
-- the trap 0026 fixed for waypoints.)
create policy "Members see shared spots and their own" on public.catch_spots for select to authenticated
  using ((select public.is_member()) and (user_id = (select auth.uid()) or not is_private));

-- Only on a catch of your own. The check constraint above says exactly one of the four is
-- named, so exactly one of these can be what lets the row in.
create policy "Members put a spot on a catch of their own" on public.catch_spots for insert to authenticated
  with check (
    (select public.is_member())
    and user_id = (select auth.uid())
    and (
      exists (select 1 from public.fish_year_catches c where c.id = catch_spots.fish_year_catch_id and c.user_id = (select auth.uid()))
      or exists (select 1 from public.personal_bests b where b.id = catch_spots.personal_best_id and b.user_id = (select auth.uid()))
      or exists (select 1 from public.tournament_entries e where e.id = catch_spots.tournament_entry_id and e.user_id = (select auth.uid()))
      or exists (select 1 from public.trip_catches t where t.id = catch_spots.trip_catch_id and t.user_id = (select auth.uid()))
    )
  );

create policy "Members make their own spots private or shared" on public.catch_spots for update to authenticated
  using ((select public.is_member()) and user_id = (select auth.uid()))
  with check ((select public.is_member()) and user_id = (select auth.uid()));

create policy "Members take their own spots off" on public.catch_spots for delete to authenticated
  using ((select public.is_member()) and user_id = (select auth.uid()));

-- A member can only add so many in a day (0047). One spot a catch, and the four catch tables
-- allow 900 rows a day between them, so this is never the limit that is met first.
do $$
begin
  if exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.catch_spots'::regclass and t.tgname = 'count_writes' and not t.tgisinternal
  ) then
    drop trigger count_writes on public.catch_spots;
  end if;
  create trigger count_writes after insert on public.catch_spots
    referencing new table as added for each statement execute function public.count_writes('1000', 'spots');
end $$;
