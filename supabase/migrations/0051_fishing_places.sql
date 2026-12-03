-- Fishing places: the club's shared list of waters it wants a forecast for (Plan > Forecast).
--
-- The owner's idea: ask "what day would be best to go fishing this week", and have the app
-- look up the wind, the waves and the rain at different locations and say which days are
-- good, and for what. The forecast itself is never stored: the page asks Open-Meteo for it
-- each time it is opened (utils/fishingForecast.js). This table only says WHICH places the
-- club watches, what to call them, and what kind of water each one is — because a beach is
-- judged on its waves, a bay on its wind and a river on the rain that has already fallen
-- (utils/fishingWeek.js).
--
-- Any member can add a place and take back one they added; the admin can remove any. A row
-- can't be edited (no update grant): remove it and add it again. Where a place sits in the
-- list is the database's to say (`position` is not in the insert grant), so the starting
-- list keeps its order and what members add follows it, oldest first.
--
-- A position is kept to three decimal places, about a hundred metres: a forecast is for a
-- few miles of water, and this list is seen by the whole club — it says "Sandy Hook", not
-- which rock. (Where one fish was caught is a different table with different rules: 0050.)

create table if not exists public.fishing_places (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null,
  lat numeric(5, 3) not null,
  lng numeric(6, 3) not null,
  position integer not null default 1000,
  added_by uuid references auth.users(id) on delete set null,
  added_by_name text not null default '',
  created_at timestamptz not null default now(),
  constraint fishing_places_name_len check (char_length(btrim(name)) between 1 and 80 and char_length(name) <= 80),
  constraint fishing_places_kind_known check (kind in ('surf', 'ocean', 'bay', 'lake', 'river')),
  constraint fishing_places_lat_range check (lat between -90 and 90),
  constraint fishing_places_lng_range check (lng between -180 and 180),
  constraint fishing_places_added_by_name_len check (char_length(added_by_name) <= 80)
);

-- One "Sandy Hook" of a kind: the beach and the bay behind it can both be on the list, the
-- same beach twice cannot.
create unique index if not exists fishing_places_name_kind_key on public.fishing_places (lower(btrim(name)), kind);

alter table public.fishing_places enable row level security;

do $$
begin
  revoke all on table public.fishing_places from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.fishing_places from anon, authenticated;
    grant select, delete on table public.fishing_places to authenticated;
    grant insert (name, kind, lat, lng, added_by, added_by_name) on table public.fishing_places to authenticated;
    grant all on table public.fishing_places to service_role;
  end if;
end $$;

-- (Looked for before dropping: "drop policy if exists" puts a line in the deploy log for
-- each one that isn't there, which on a first run is all of them.)
do $$
declare
  old_policy text;
begin
  for old_policy in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'fishing_places'
  loop
    execute format('drop policy %I on public.fishing_places', old_policy);
  end loop;
end $$;

create policy "Members see the club's fishing places" on public.fishing_places for select to authenticated
  using ((select public.is_member()));

create policy "Members add a place under their own name" on public.fishing_places for insert to authenticated
  with check ((select public.is_member()) and added_by = (select auth.uid()));

create policy "Members remove a place they added; the admin any" on public.fishing_places for delete to authenticated
  using ((select public.is_member()) and (added_by = (select auth.uid()) or (select public.is_admin())));

-- The name beside "added by" is the account's, written by the database like every other
-- name on a row (0043), and a member can only add so many in a day (0047).
create or replace trigger stamp_names before insert on public.fishing_places
  for each row execute function public.stamp_names('added_by', 'added_by_name', '');

do $$
begin
  if exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.fishing_places'::regclass and t.tgname = 'count_writes' and not t.tgisinternal
  ) then
    drop trigger count_writes on public.fishing_places;
  end if;
  create trigger count_writes after insert on public.fishing_places
    referencing new table as added for each statement execute function public.count_writes('40', 'places');
end $$;

-- The list it starts with: eight New Jersey waters as public as water gets, two of each kind
-- the club has gauges and fish for — a beach and a bay at each end of the shore, the two big
-- reservoirs of the north, and the first two rivers on the club's own gauge list. They are
-- somewhere to start, not a claim about where anybody fishes: the admin can remove any of
-- them and any member can add their own. Only into an empty table, so running this again
-- never brings back a place somebody removed.
insert into public.fishing_places (name, kind, lat, lng, position)
select seed.name, seed.kind, seed.lat, seed.lng, seed.position
from (values
  ('Sandy Hook',              'surf',  40.450, -73.985, 1),
  ('Raritan Bay',             'bay',   40.480, -74.150, 2),
  ('Island Beach State Park', 'surf',  39.800, -74.090, 3),
  ('Barnegat Bay',            'bay',   39.920, -74.105, 4),
  ('Round Valley Reservoir',  'lake',  40.620, -74.840, 5),
  ('Lake Hopatcong',          'lake',  40.950, -74.630, 6),
  ('South Branch Raritan',    'river', 40.696, -74.872, 7),
  ('Musconetcong River',      'river', 40.672, -75.061, 8)
) as seed (name, kind, lat, lng, position)
where not exists (select 1 from public.fishing_places);
