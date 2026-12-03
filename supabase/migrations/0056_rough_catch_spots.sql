-- A rough spot caught: the area a catch came from, not the spot itself.
--
-- 0050 gave a catch its "spot caught", read off the photo to about a metre, shared with the
-- crew or kept private. Somebody who wants the crew to know "the north end of the bay" without
-- handing over the rock they stood on now has a third choice in the Log a catch form: post it
-- rough. The browser snaps the position to the nearest point of a grid a fiftieth of a degree
-- apart (about 2 km north to south) before anything is sent, so the exact position never
-- reaches the database; the app shows a rough spot as a circle a mile around that point,
-- which always holds where the photo was taken.
--
-- `is_rough` is what tells the app to draw a circle and not a pin. The check below holds it to
-- the truth: a spot that says it is rough is on the grid, so a bug in the app can't post the
-- exact place under a label that promises otherwise. Like the position it is set once, when
-- the spot is put on: there is no update grant for it (0050's grant is `is_private` alone),
-- because a spot made rough after the crew had seen it exactly would protect nothing.

alter table public.catch_spots add column if not exists is_rough boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.catch_spots'::regclass and conname = 'catch_spots_rough_on_grid'
  ) then
    alter table public.catch_spots add constraint catch_spots_rough_on_grid
      check (not is_rough or (lat * 50 = round(lat * 50) and lng * 50 = round(lng * 50)));
  end if;
end $$;
