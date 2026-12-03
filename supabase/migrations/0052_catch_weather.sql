-- Catch weather: what the weather was where and when a catch's photo was taken.
--
-- The owner asked: "when someone logs a catch, if the photo has a location pull the weather
-- data for that day and log that also". The Log a catch form does the pulling, in the
-- browser, from Open-Meteo (utils/catchWeather.js): the air, the wind, the sky, the day's
-- rain and the barometer, at the hour on the photo's own clock when the catch date is still
-- the photo's, or for the whole day when the date was typed in. It shows that to whoever is
-- posting, and — unless they leave it off — it is kept here, beside the catch.
--
-- What is kept is the weather and never the place: no position is in this table, so a spot
-- its poster keeps private (0050) is not given away by it, and unlike a spot the weather is
-- the whole club's to read. It is a table of its own, like catch_spots, because one fish is
-- logged to every place it counts (the form writes a row to each of four tables): one
-- weather record a catch row, and exactly one catch a record. Deleting the catch takes it
-- too. A record is written once and not changed — the weather on a day does not change —
-- so there is no update grant; its poster can take it off.

create table if not exists public.catch_weather (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  fish_year_catch_id uuid references public.fish_year_catches(id) on delete cascade,
  personal_best_id uuid references public.personal_bests(id) on delete cascade,
  tournament_entry_id uuid references public.tournament_entries(id) on delete cascade,
  trip_catch_id uuid references public.trip_catches(id) on delete cascade,
  -- The day it is the weather of, and the hour of that day on the place's own clock; no hour
  -- means the whole day (its strongest wind, its worst sky, its average barometer).
  observed_on date not null,
  observed_hour smallint,
  temp_f numeric(4, 1),
  high_f numeric(4, 1),
  low_f numeric(4, 1),
  wind_mph numeric(4, 1),
  gust_mph numeric(4, 1),
  wind_dir smallint,
  cloud_pct smallint,
  -- The World Meteorological Organization's code for the sky (0 clear … 99 thunderstorm with hail).
  weather_code smallint,
  rain_in numeric(4, 2),
  pressure_hpa numeric(5, 1),
  -- How far the barometer moved in the three hours before the hour.
  pressure_change numeric(3, 1),
  created_at timestamptz not null default now(),
  constraint catch_weather_one_catch check (num_nonnulls(fish_year_catch_id, personal_best_id, tournament_entry_id, trip_catch_id) = 1),
  constraint catch_weather_day_range check (observed_on >= date '1940-01-01' and observed_on <= current_date + 2),
  constraint catch_weather_hour_range check (observed_hour between 0 and 23),
  constraint catch_weather_temp_range check (temp_f between -130 and 150 and high_f between -130 and 150 and low_f between -130 and 150),
  constraint catch_weather_wind_range check (wind_mph between 0 and 300 and gust_mph between 0 and 400 and wind_dir between 0 and 360),
  constraint catch_weather_sky_range check (cloud_pct between 0 and 100 and weather_code between 0 and 99),
  constraint catch_weather_rain_range check (rain_in between 0 and 99),
  constraint catch_weather_pressure_range check (pressure_hpa between 800 and 1100 and pressure_change between -99 and 99),
  -- Something was observed: a record of nothing is not kept.
  constraint catch_weather_something check (num_nonnulls(temp_f, high_f, low_f, wind_mph, weather_code) >= 1),
  -- A whole day has no temperature of the moment and no change in the barometer.
  constraint catch_weather_whole_day check (observed_hour is not null or (temp_f is null and pressure_change is null)),
  constraint catch_weather_fish_year_catch_key unique (fish_year_catch_id),
  constraint catch_weather_personal_best_key unique (personal_best_id),
  constraint catch_weather_tournament_entry_key unique (tournament_entry_id),
  constraint catch_weather_trip_catch_key unique (trip_catch_id)
);

create index if not exists catch_weather_user_idx on public.catch_weather (user_id);

alter table public.catch_weather enable row level security;

-- Signed-in accounts only, and no more than the app does: a record is added and removed
-- whole, and never changed.
do $$
begin
  revoke all on table public.catch_weather from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.catch_weather from anon, authenticated;
    grant select, insert, delete on table public.catch_weather to authenticated;
    grant all on table public.catch_weather to service_role;
  end if;
end $$;

-- (Looked for before dropping: "drop policy if exists" puts a line in the deploy log for
-- each one that isn't there, which on a first run is all of them.)
do $$
declare
  old_policy text;
begin
  for old_policy in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'catch_weather'
  loop
    execute format('drop policy %I on public.catch_weather', old_policy);
  end loop;
end $$;

create policy "Members see the weather on a catch" on public.catch_weather for select to authenticated
  using ((select public.is_member()));

-- Only on a catch of your own. The check constraint above says exactly one of the four is
-- named, so exactly one of these can be what lets the row in.
create policy "Members put the weather on a catch of their own" on public.catch_weather for insert to authenticated
  with check (
    (select public.is_member())
    and user_id = (select auth.uid())
    and (
      exists (select 1 from public.fish_year_catches c where c.id = catch_weather.fish_year_catch_id and c.user_id = (select auth.uid()))
      or exists (select 1 from public.personal_bests b where b.id = catch_weather.personal_best_id and b.user_id = (select auth.uid()))
      or exists (select 1 from public.tournament_entries e where e.id = catch_weather.tournament_entry_id and e.user_id = (select auth.uid()))
      or exists (select 1 from public.trip_catches t where t.id = catch_weather.trip_catch_id and t.user_id = (select auth.uid()))
    )
  );

create policy "Members take the weather off their own catches" on public.catch_weather for delete to authenticated
  using ((select public.is_member()) and user_id = (select auth.uid()));

-- A member can only add so many in a day (0047). One record a catch, and the four catch
-- tables allow 900 rows a day between them, so this is never the limit that is met first.
do $$
begin
  if exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.catch_weather'::regclass and t.tgname = 'count_writes' and not t.tgisinternal
  ) then
    drop trigger count_writes on public.catch_weather;
  end if;
  create trigger count_writes after insert on public.catch_weather
    referencing new table as added for each statement execute function public.count_writes('1000', 'weather records');
end $$;
