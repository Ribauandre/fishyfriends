-- One fish, the places it counts.
--
-- The Log a catch form writes one fish to every place it was ticked for: the Fish Year board,
-- the personal bests, any tournament running that day, any trip the angler is on. That is a
-- row in each of four tables, and until now nothing said they were the same fish, so taking
-- one back meant finding and deleting it up to four times over.
--
-- `fish_id` is that tie: one id per press of "Make it official", written on every row that
-- press makes. The app uses it for one thing: when a member deletes a catch of theirs, it
-- looks for their own other rows with the same id and offers to remove those too.
--
-- It is written by the browser, like the species and the date, so it proves nothing: a member
-- could put any id on a row of theirs, another member's fish's included. Nothing may ever
-- treat it as saying two accounts' rows belong together. The app only reads it beside
-- user_id, and who can delete what is decided by the policies already on each table, which
-- this migration does not touch (no policy, grant or function changes: these four tables are
-- granted by table, so the column comes under the grants they have).
--
-- Rows logged before this have no fish_id and behave as before. They are not guessed at.

alter table public.fish_year_catches add column if not exists fish_id uuid;
alter table public.personal_bests add column if not exists fish_id uuid;
alter table public.tournament_entries add column if not exists fish_id uuid;
alter table public.trip_catches add column if not exists fish_id uuid;

comment on column public.fish_year_catches.fish_id is 'Ties the rows one press of "Make it official" wrote. Written by the client: only ever read beside user_id.';
comment on column public.personal_bests.fish_id is 'Ties the rows one press of "Make it official" wrote. Written by the client: only ever read beside user_id.';
comment on column public.tournament_entries.fish_id is 'Ties the rows one press of "Make it official" wrote. Written by the client: only ever read beside user_id.';
comment on column public.trip_catches.fish_id is 'Ties the rows one press of "Make it official" wrote. Written by the client: only ever read beside user_id.';

create index if not exists fish_year_catches_fish_idx on public.fish_year_catches (fish_id) where fish_id is not null;
create index if not exists personal_bests_fish_idx on public.personal_bests (fish_id) where fish_id is not null;
create index if not exists tournament_entries_fish_idx on public.tournament_entries (fish_id) where fish_id is not null;
create index if not exists trip_catches_fish_idx on public.trip_catches (fish_id) where fish_id is not null;
