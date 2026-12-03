-- A river on the forecast list, paired with its gauge.
--
-- The club keeps two lists of waters: the fishing places the forecast is read for (0051) and
-- the river gauges (0048). A river can be on both, added separately, and neither page knew of
-- the other: a river's forecast said "the gauges have what it is doing now" and sent its
-- reader to the list of every gauge, and a gauge's page said nothing of the week ahead.
--
-- `gauge_site_no` on a river place names the gauge on that river (its USGS station number,
-- which is also the gauge page's address). It can only name a gauge that is on the club's own
-- list: the foreign key sees to that, and takes the pairing off again if the gauge is removed.
-- Only a river can have one.
--
-- A place still can't be edited: its name, its kind and its pin are fixed, as before. The
-- pairing is the one thing that can change afterwards, and by the same people who can remove
-- the place: whoever added it, or the admin.

alter table public.fishing_places add column if not exists gauge_site_no text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'fishing_places_gauge_fkey' and conrelid = 'public.fishing_places'::regclass) then
    alter table public.fishing_places add constraint fishing_places_gauge_fkey
      foreign key (gauge_site_no) references public.river_gauges (site_no) on update cascade on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'fishing_places_gauge_on_a_river' and conrelid = 'public.fishing_places'::regclass) then
    alter table public.fishing_places add constraint fishing_places_gauge_on_a_river check (gauge_site_no is null or kind = 'river');
  end if;
end $$;

create index if not exists fishing_places_gauge_idx on public.fishing_places (gauge_site_no) where gauge_site_no is not null;

-- A new place may come with its gauge, and the pairing is the only column that can be changed.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant insert (gauge_site_no) on table public.fishing_places to authenticated;
    grant update (gauge_site_no) on table public.fishing_places to authenticated;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'fishing_places' and policyname = 'Whoever added a place, or the admin, pairs it with a gauge') then
    drop policy "Whoever added a place, or the admin, pairs it with a gauge" on public.fishing_places;
  end if;
end $$;

create policy "Whoever added a place, or the admin, pairs it with a gauge" on public.fishing_places for update to authenticated
  using ((select public.is_member()) and (added_by = (select auth.uid()) or (select public.is_admin())))
  with check ((select public.is_member()) and (added_by = (select auth.uid()) or (select public.is_admin())));

-- The rivers already on both lists under the same name are paired now, where the name is one
-- gauge's alone (a river with two gauges on the list is left for a person to say which). The
-- two rivers the forecast list started with are the first two the gauge list started with.
do $$
declare
  paired integer;
begin
  with one_gauge as (
    select lower(btrim(river)) as river, min(site_no) as site_no from public.river_gauges group by lower(btrim(river)) having count(*) = 1
  )
  update public.fishing_places p set gauge_site_no = g.site_no
  from one_gauge g
  where p.kind = 'river' and p.gauge_site_no is null and lower(btrim(p.name)) = g.river;
  get diagnostics paired = row_count;
  raise notice 'River places paired with their gauge by name: %.', paired;
end $$;
