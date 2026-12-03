# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository. More than one person works on this site, each with their own Claude sessions: read "Getting started" and "Working alongside other contributors" before your first change.

## What this is

Fishy Friends is a mobile-first fishing-club social app: auth, profiles/avatars, a "Fish Year" monthly catch challenge, a species checklist, tournaments with leaderboards, personal bests, likes/comments/notifications, and an activity feed. React (Create React App) + React Router, talking directly to Supabase (Auth, Postgres, Storage) from the browser — there is no custom backend server.

The site is statically hosted from the committed `docs/` directory (GitHub Pages) and rebuilt automatically by CI on every push to the `deploy` branch. See "Deployment and the `deploy` branch workflow" below — the branch/build/verify sequence there is not optional local convention, it's how this repo is actually shipped.

## Getting started (a new contributor or a fresh session)

1. **Access.** The repository is `ribauandre/fishyfriends` on GitHub (public; the owner adds collaborators, who then have push access). Its default branch is `deploy`, which is also the live site: a fresh clone is the current site. In Claude Code on the web, add the repository to the session's environment; nothing else needs configuring for ordinary work.
2. **Install and test**: `npm ci`, then the test suite (below). Everything is tested against mocks, so no credentials are needed to change code and prove it works.
3. **Run it against the real club, optionally.** Copy `.env.example` to `.env.local` and fill in the project URL and the *publishable* key — the values the live bundle already carries; ask the owner for them. Then `npm start`. To get past the sign-in page, sign up on the site with your own email and ask the club's admin to approve the account (`/admin`). Anything you do signed in locally touches the **live** database, the same as the site.
4. **Never needed, never asked for**: the database password (`SUPABASE_DB_URL`, a repository secret only CI reads — migrations run in the deploy, not from anyone's machine), a Supabase secret/service-role key, or the backup's private key.
5. **Read before changing a feature**: the matching file in `guides/` (table under "Feature guides"), and `guides/security.md` before anything that touches the database's rules.
6. **To see the site on a phone as members do**, install it to the home screen: README, "Install it on your phone".

## Commands

Install:
```bash
npm ci
```

Dev server (`http://localhost:3000`):
```bash
npm start
```

Full test suite (CRA/Jest — always pass `--watchAll=false` outside of interactive use):
```bash
CI=true npx react-scripts test --watchAll=false
```

Single test file or pattern:
```bash
CI=true npx react-scripts test --watchAll=false --testPathPattern=FishYear
```

Production build:
```bash
npm run build
```

Build the GitHub Pages `docs/` output locally (requires real Supabase env vars — normally only CI does this):
```bash
npm run build:github
```

There is no separate lint script. ESLint (`react-app` config) runs as part of `npm start` / `npm run build` — check build output for warnings rather than looking for an `npm run lint` command.

If CRA reports a missing `node_modules/.cache/default-development/0.pack`: stop any running `npm start` first, then `rm -rf node_modules/.cache` and restart. Never delete that cache while the dev server is running.

## Architecture

### Everything flows through `AuthContext`

`src/context/AuthContext.js` is the single source of truth for all data-fetching and mutation — session/profile state, and one async function per read or write (`listAnglers`, `uploadPersonalBest`, `listFishYearCatches`, `logFishYearCatch`, `listTournaments`, `submitTournamentEntry`, `listLikes`/`likeTarget`/`unlikeTarget`, `listRecentActivity`, notifications, etc.). Pages and components consume it via `useAuth()` and never call `supabase` directly. When adding a feature that reads or writes data, add the function here first, then consume it from the page/component — don't reach for `src/lib/supabase.js` from a component.

The provider fails closed when Supabase isn't configured (`isSupabaseConfigured` false) — it never fabricates a local user. CRA env vars are compiled into the public bundle, so a fake-login fallback would mask real deployment misconfiguration.

The reads that don't come through the provider at all are the public services': the River Gauges page's readings are fetched from USGS by `utils/riverGauges.js`, the Forecast page's week of weather and waves from Open-Meteo by `utils/fishingForecast.js` and a salt-water place's tides from NOAA by `utils/tides.js`, and the weather where a catch's photo was taken from Open-Meteo by `utils/catchWeather.js` when the catch is being logged (Home's "right now" line has asked Open-Meteo for an angler's home water since before any of them, through `utils/fishingConditions.js`). They are not the club's data and Supabase has no part in fetching them; the club's *lists* — which gauges, which fishing places — are the provider's, like everything else, and so is the one thing of theirs that is kept: the weather logged beside a catch (`catch_weather`).

The one exception to "fetch on demand" is `subscribeToActivity`, a Supabase Realtime `postgres_changes` subscription (`fish_year_catches`/`personal_bests`/`tournament_entries` INSERTs) that gives Home's activity feed a live "someone just posted" update instead of waiting for a refetch. It only works because those three tables were added to the `supabase_realtime` publication in migration `0015` — adding Realtime to another table needs the same publication step, not just a new `.on(...)` handler. Both live channels (this one and the game's dock) are opened through `utils/liveChannels.js` as members-only channels; see "Live channels" in `guides/security.md` before adding a third.

### Routing

`src/App.js`: `AuthProvider` → `Router` → `Navbar` + `AppTour` (mounted once, globally, so it can spotlight nav items from any route) → routed pages. `ProtectedRoute` reads `user`/`loading` from `useAuth()` and redirects to `/account` when signed out, carrying the page asked for (path, query and hash) so sign-in lands back on it — in router state for a sign-in on the spot, and in `localStorage` (`utils/returnTo.js`, a day's expiry, in-app paths only) for a sign-up, whose confirmation email opens the site at `/`, where `RootRedirect` picks it up. `public/404.html` and the restore script in `public/boot.js` keep the query and hash through GitHub Pages' deep-link redirect. A signed-in account that isn't a club member (see "Who is a member" below) gets `components/WaitingRoom` on every protected route, with no nav. Current routes: `/account` (public), `/home`, `/profile` and `/profile/account` (Profile's two pages), `/fish-year`, `/anglers`, `/tournaments`, `/tournaments/:tournamentId`, `/gauges` and `/gauges/:siteNo` (river gauges: the list, and one river's own page — one route with an optional station number; see `guides/river-gauges.md`), `/forecast` and `/forecast/:placeId` (which day to fish this week, at each water on the club's list, with the week's moon, and one place's own page with its tides — the same shape of route; see `guides/forecast.md`), `/year-of-fish` and `/year-of-fish/:year` (a member's year in review, a story over the whole screen; see `guides/year-of-fish.md`), `/admin` (the admin only: members, who can open a photo, who can listen in live, backups, the photo clean-up, bug reports). `/` and the legacy `/fluke-tournament` both redirect (`/fluke-tournament` → `/tournaments` — the tournament feature was renamed from a single hardcoded "Fluke Tournament" to a general, user-creatable Tournaments feature; don't reintroduce the old name).

### Data ownership

Everything of the club's is Supabase-backed now — profiles/avatars, personal bests + their likes/comments, Fish Year catches + their likes/comments, tournaments + entries + their likes/comments, custom species suggestions, and notifications. There is no local-only/unpersisted data left in the app; if you're tempted to stash something in component state instead of a table, that's a signal to check whether it should be a migration instead.

**Who is a member — the security model.** The full rules, and why each exists, are in `guides/security.md`: read it before touching a migration, policy, grant, database function, storage rule, outside host or Realtime channel. The short version, none of which is optional:

- **Signed out sees nothing.** `anon` has no grant on any table and may call only `club_stats()`.
- **An account is not a membership.** The admin approves each sign-up (`club_members`, managed on `/admin`). Every policy is `to authenticated` and asks `(select public.is_member())`; never `using (true)`, never a policy without a role. The deploy fails on either.
- **Grants are per command and no wider than the app uses.** Every new table: RLS on, grants to `authenticated` only, policies, a `count_writes` trigger (daily limits), a `stamp_names` line if it stores a name, a length limit on every free-text column (and a matching `maxLength` on its input).
- **Photos** are shown through signed links (`components/Photo`, never a bare `<img src={photo_url}>`) and stored with no metadata; nothing ever writes a position back into a file.
- **Owner-rights (`security definer`) functions** pin `search_path`, are revoked from `public`/`anon`, and check `is_member()` themselves if they answer anything about another account.
- **No secrets in the browser.** Only the publishable key goes in a `REACT_APP_` variable; no API key for any service goes in the bundle. A new outside host must be added to the Content-Security-Policy in `public/index.html` or it is silently blocked.
- **The repository and its Actions logs are public**: never commit or print a member's name, email or data. Migrations report counts only.
- **Check before deploying** a change to any of the above: `supabase/security/attack-tests.mjs` on a scratch Postgres (its header has the commands). The deploy also re-checks the live database and stops if anything has drifted.

**One fish, one name.** The species box is free text, so every writer in `AuthContext` (Fish Year, personal bests, tournament entries, trip catches, trip targets, favourite species, the custom species list) saves `canonicalSpecies(name, customSpecies)` from `utils/speciesNames.js`: a listed species by its label, a common name in `SPECIES_ALIASES` ("striper", "smallie", "tog"), or a typo closest to exactly one of them (one letter off from five letters, two from nine — "Stripped Bass"), else the spelling already on the custom list, else the text tidied. Names that could be several fish ("perch", "trout", "bass") stay as typed. Migration `0039` merged what was already logged by the same rules in SQL; `speciesNames.test.js` parses its label and alias lists out of the migration and holds them equal to the JS, so a new alias goes in both. Where merging would give one angler two personal bests of the same species, the migration leaves that best's name alone rather than pick one.

### Database migrations

`supabase/migrations/NNNN_description.sql` — ordered, and each file must be idempotent (`create table if not exists`, `drop policy if exists` before `create policy`, `add column if not exists`, etc.) because `supabase/run-migrations.mjs` tracks what's applied in `public._migrations_applied` but the files themselves should tolerate re-running. On every push to `deploy`, CI runs this script (needs the `SUPABASE_DB_URL` repo secret — a Postgres connection string via the **session pooler**, not the app's publishable/anon key) before building, so a normal deploy with no new migration is a no-op and a deploy that adds one applies just that file. `supabase/schema.sql` holds no SQL any more (it carried the open policies the audit removed); it says how to set up a new project — replay the migrations — and how to name its first admin.

To ship a schema change: add the next-numbered file to `supabase/migrations/`, write it idempotently, push to `deploy`. No manual SQL-editor step needed.

**Every migration that creates a table grants it in the same file — to signed-in accounts only, and only the commands the app uses.** Since 30 October 2026 Supabase no longer grants the Data API roles access to new tables in `public`, so a table without grants answers supabase-js with "permission denied" however its RLS policies read. Enable RLS, grant, and write the policies together:

```sql
alter table public.my_table enable row level security;
grant select, insert, delete on table public.my_table to authenticated;   -- no update unless the app updates
grant all on table public.my_table to service_role;
create policy "Members see my_table" on public.my_table for select to authenticated
  using ((select public.is_member()));
create policy "Members add their own" on public.my_table for insert to authenticated
  with check ((select public.is_member()) and user_id = (select auth.uid()));
```

Nothing for `anon`, ever (the deploy check refuses it). `0034_data_api_grants.sql` granted the older tables, anon included, and `0042` took those back and replaced every policy. The grant is only the door to the API — RLS still decides the rows, so never grant a table that doesn't have RLS on. `run-migrations.mjs`'s own `_migrations_applied` table is deliberately kept out of the API (RLS on, no policies, no grants). After applying migrations the runner checks the whole live `public` schema and **fails the deploy if any table has row-level security off** (Supabase's `rls_disabled_in_public`) — the tracking table itself was flagged for exactly that in October 2026, readable by anyone with the site's public key until it was closed, and the check's first run on the live project found a second one: `public.entries`, a hand-made table no migration or code knows about, open to read, write and delete with the public key until `0035` closed it. It turned out to be the original Fish Year log (March–June 2026, before `fish_year_catches`), never carried over; `0036` copied its rows onto the board for the angler whose display name matched, kept a full copy in `archive.fish_year_entries_v1` (a schema the Data API doesn't expose) and dropped it; `0037` placed more of the archive by stricter-to-looser name rules (exact, email username, first name, first name plus extra, first name and initial, first-name prefix), only where a rule found exactly one person, and `0038` placed the rows typed in by hand (a date in another format, or a month alone — year from the row's `created_at`, a month later than that being the year before). **The repository and its Actions logs are public**: a migration never prints or commits a member's name, email or data — match inside the database and report counts. The runner prints a migration's own `raise notice` lines (code `00000`) in the deploy log, so a data migration can report counts — never names or rows. A table made in the dashboard is outside the migrations, so this check is the only thing that sees it.

An `.insert(...).select()` from the client is an `INSERT ... RETURNING`, and Postgres makes the new row pass the table's **SELECT** policy too, not just its INSERT policy. A SELECT policy that decides visibility by querying the same table (e.g. through a `security definer` helper) can't see the row that statement is inserting, so the insert fails with "new row violates row-level security policy" even for the rightful owner. Waypoints shipped with exactly that (fixed in `0026`). Give such a policy a direct check on the row's own columns (`auth.uid() = owner_id or …`). The same rule is why a `notifications` insert must never be `.select()`ed: only the recipient can read a notification, so the sender reading back what they just inserted always fails. The only way to catch this before deploy is to run the migration against a real Postgres (Postgres 16 is installed in the dev container) with `set role authenticated` and `request.jwt.claims` set, stubbing `auth.uid()` the way Supabase defines it. The Jest mock can't catch it.

### Testing infrastructure

- `src/test-utils/supabaseMock.js` — chainable fake for the Supabase query builder (`select/eq/order/insert/update/delete/upsert/maybeSingle`, all awaitable) plus `auth`/`storage` fakes. Script a table's response with `setResponse(table, response)`, and a database function's (`supabase.rpc(name)`) with `setResponse('rpc:<name>', response)`. A signed-in test user is a club member by default (`rpc:my_membership` answers `approved`); script it as `pending` or `declined` to test the other side. The `auth` fake has the passkey calls too (`signInWithPasskey`, `registerPasskey`, `passkey.list/update/delete`): a sign-in works, a new one registers and the account holds none unless a test scripts otherwise. `storageList`/`storageDownload`/`storageUpdate` are there for the admin's photo clean-up, and `storageCreateSignedUrls` signs whatever it is asked (called with `(bucket, paths, seconds)`). Tests that upload stand-in files mock `utils/compressImage` with a plain pass-through function (the real one refuses a file that isn't a photo; `jest.fn` would be reset by CRA between tests). Also fakes `channel`/`removeChannel` for Realtime: `.on('postgres_changes', { table }, cb)` registrations are recorded by table, and a test triggers one with `await __mock.current.emitPostgresChange(table, newRow)`. Every channel join is answered `SUBSCRIBED` unless a test says otherwise with `__mock.current.setJoinAnswer(({ name, isPrivate }) => …)` (return a status, or `[status, error]` — `joinRefusal(reason)`, exported beside the mock, is the error a refused join arrives with), and `realtime.setAuth` is there because a members-only join hands the socket the account's token first. `utils/liveChannels.test.js` has its own smaller fake client, where a test answers each join by hand.
- `src/lib/__mocks__/supabase.js` — manual Jest mock for `src/lib/supabase.js`. A test that needs `isSupabaseConfigured: true` and a controllable client calls `jest.mock('../lib/supabase')` (path relative to the importing file), imports `{ supabase, isSupabaseConfigured, __mock }`, and calls `__mock.reset()` in `beforeEach` / `__mock.setResponse(...)` to script responses. A test file that does *not* mock the module gets the real one, which reads unset env vars and behaves like an unconfigured deployment — that's what covers "fails closed" guard clauses. Under the mock a stored photo is `https://project.example.test/storage/v1/object/public/<bucket>/<owner id>/<file>` (`supabaseProjectUrl`), and `arrivedBy` is a plain object a test sets (`recovery`, `problem`) before rendering the provider and puts back after. The project's public sign-in settings (`fetchAuthSettings`) say passkeys are off until a test calls `__mock.setAuthSettings({ passkeys_enabled: true })` (or `null`, for settings that couldn't be read); `__mock.authSettingsAsked` counts the asks. jsdom has no passkey API, so a provider test that wants `canUsePasskeys` gives the window one first (see the passkey tests in `AuthContext.configured.test.js`). A page test that mocks `useAuth()` wholesale has no `photoLinks`, and `<Photo>` is then a plain image.
- `src/test-utils/renderWithProviders.js` — renders inside `MemoryRouter` + `AuthProvider`, for components calling `useAuth()`/router hooks directly.
- `src/test-utils/photoBytes.js` — `jpegWithExif({ lat, lng, date })`: the bytes of a photo as a phone writes one (an EXIF block with when and, if asked, where), for tests that put a real file through the real metadata reader instead of mocking it. `exifr` reads a `File` under jsdom, so the Log a catch form's tests pick real files.
- `setupTests.js` polyfills `Element.prototype.scrollIntoView` (unimplemented in jsdom; needed by the deep-link highlight effects in `Participants.tsx`/`Anglers.js`).

Most page-level components mock `useAuth()` wholesale (`jest.mock('./context/AuthContext', () => ({ useAuth: jest.fn() }))`) with a `makeBaseAuth()` helper providing every function the component calls, rather than exercising the real provider — follow that pattern for new page tests. Add coverage for anything touching delete/ownership checks, species registration/dedupe, or EXIF date extraction — those have been the source of real regressions.

Expected, non-failing noise in test output: React Router v7 future-flag warnings, and React "not wrapped in act(...)" warnings from a few fire-and-forget state updates (e.g. `registerSpecies` isn't awaited by its caller). The tests that matter assert on flushed state via `waitFor`, not immediate synchronous reads. Build output may also show a Browserslist-database-age warning; it doesn't block anything.

### Visual system

Dark-mode-only, deliberately not a generic light SaaS look: near-black base, neon yellow-green (`--mint`) primary/active accent, vivid orange (`--coral`) for warnings/likes, halftone-dot textures (`--tex-halftone*`), hard offset "sticker" shadows (`--sticker-shadow`/`-lg`) rather than blurred ones, heavy keyline borders. Motion is sparse and interaction-driven (hover/entrance), not ambient looping — the one intentional exception is `shared-flash`, the pulse that marks a post reached via a share link. Don't reintroduce blurred shadows, painterly noise textures, or perpetual drift/chase animations; those were deliberately removed earlier.

`src/components/FishIllustration.js` renders a species PNG from `src/assets/fish/` as the fallback wherever a catch/personal best has no uploaded photo. Species without dedicated art fall back to `trout` (`fishDetails[species] || fishDetails.trout`) — adding a new species is adding an entry there plus the matching PNG, not drawing new SVG art.

`src/components/AppTour.js` is a first-run onboarding tour, once per **person** (`profiles.tour_completed_at` is the source of truth; `localStorage` only avoids a flash before the profile loads — never make it authoritative). Steps target real elements via `data-tour="..."` and most carry a `route`, so the tour navigates to the page that actually owns a feature before spotlighting it, rather than pointing at a nav link from the wrong page (the game is the exception: on a phone it is the whole screen, so its step points at its tab, `nav-game`). When moving a `data-tour`-tagged element to a different page, update that step's `route` too. `AppTour.test.js` holds the tour to the app: a step in every section of `SECTIONS`, the bell and Profile, and every target still present in the source — so a new section needs a step.

The nav is five sections, defined once in `src/utils/navSections.js` (`SECTIONS`), each one question: Home; Compete, who is ahead (Fish Year, Tournaments, and Crew — the roster at `/anglers`, with everyone's personal bests); Plan, what we are doing together (Trips, Waypoints); Water, whether it is worth going (Forecast, Gauges); and Game. A section with more than one page shows sub-tabs above those pages (`SectionTabs`, mounted in `App`), and its tab reopens whichever of its pages you were on last. A new page goes into a section there rather than becoming a sixth tab (the Year of Fish is in none: it is a story over the whole screen, reached from Home in its season and from nowhere else).

Profile (reached by the avatar) is two pages with the same sub-tabs (`PROFILE_PAGES`): **You** at `/profile` is what gets looked at — your card, your fishing licenses right under it ("Show to warden" is for the dock, so it is not to be scrolled for), your personal bests and the Fish Bingo species checklist; **Account** at `/profile/account` is what gets set once — your details, getting paid back, passkeys, password and devices, reporting a bug. The rarely used ones (Fish Bingo, password and devices, report a bug) sit folded under their headings until tapped, or until a link or a reason opens them (a breached password opens the password section). Sections have anchors other pages link to: `/profile#licenses`, `#personal-bests`, `#fish-bingo`; `/profile/account#getting-paid`, `#password`, `#report-a-bug`, and `#passkeys` where the club has passkeys on. An anchor asked of the wrong half is sent to the right one (`/profile#password` still works), and personal-best notifications open `/profile?best=`. A trip's page has anchors too (`#expenses`, `#packing`, `#catches`), which the links under its title and the bell's expense notification use.

**One form logs a fish** (`components/LogCatchModal.js`, rules in `utils/catchDestinations.js`): it asks where the catch counts — Fish Year, a personal best, a tournament running on the catch date, a trip you're on over that date — and calls each existing writer (`logFishYearCatch`, `uploadPersonalBest`, `submitTournamentEntry`, `logTripCatch`) in turn, so one fish is entered once. Every "log" button opens it with a `preset` (the header's Log a catch button with none, Fish Year with `fishYear`, Profile with `personalBest`, a tournament or trip with its id and a `date` clamped into its window by `dateWithin`) and gets what was written back through `onLogged`. A place that fails stays ticked and the rest are unticked, so a retry only resends what failed. Don't add a fifth per-page catch form; add a destination here. A photo that says where it was taken offers that as the catch's "spot caught", with the poster's choice of who sees it (`guides/spot-caught.md`), and has the weather there looked up and logged beside the catch (`guides/catch-weather.md`).

**Say a thing once.** A page says each fact in one place: before adding a summary box, a second button for the same action, or a line of explanation, check the screen doesn't already say it (the December 2026 trim took out a recap that repeated the month grid above it, a third "Log a catch" on Home, a trip's money stated three ways, and reason lines that restated the numbers under them). A section whose job is finished or rarely needed folds to its heading (`collapsible-section`; the admin page's `is-done`). Fish Year's board runs from the month it is back to January (the months still to come after), opens on that month (and a month just logged to), and a month with no catches is a plain line with nothing to open.

**Home is a to-do list** (`utils/homeAgenda.js`, "On your plate"), and the list is the first thing on it: a short greeting (a headline and "See the board"; no second Log a catch button, the header has one), the list, the Year of Fish banner in its season, one line about your home water (`components/FishingConditions.js`), then the crew's activity. That line is the weather right now at wherever the home water's name geocodes to, opening the forecast; but when the name is one of the club's fishing places (`utils/homeWater.js`: matched by name, nothing stored), it is that place's verdict for today in the forecast page's own words ("Good in the morning: …"), from that place's pin, opening that place — and Account's home-water field offers the club's places for it. On the list: this month's Fish Year fish if it's missing, waypoint map invites, your upcoming trips, RSVPs closing within a week, running tournaments (entered or not), and an unfinished profile — each item linking to where it gets done. The admin's list also carries the club's own chores, each pointing at its section of `/admin` (`#live-channels`, `#backups`; `utils/useHashAnchor.js` scrolls a section into view once its content is in): sign-ups waiting, photos still open by address, open live channels still accepted, no backup key, a nightly backup that has stopped. The dock report date is today's, never a literal. On a phone the header is a slim top bar (brand, bell, avatar, `safe-area-inset-top` — the viewport is `viewport-fit=cover`) and the tabs are an icon-and-label bar along the bottom; on the game the top bar steps aside (`.navbar.is-game`) because the game fills the screen.

Mobile gets fixed bottom nav with safe-area padding, single-column layouts, and full-width touch targets — don't add wide tables or hover-only actions without a touch-usable equivalent.

**The installed app runs under the status bar.** `public/index.html` is `viewport-fit=cover` with a `black-translucent` status bar, so in the home-screen app the page runs edge to edge: `env(safe-area-inset-*)` is real there (59px top on a Dynamic Island iPhone, 34px bottom, 59px each side in landscape, 24/20 on an iPad) and **0 in a Safari tab** — which is why these bugs never show in the browser. Anything fixed or full screen must clear the insets itself: the top bar pads by `env(safe-area-inset-top)` at every width; the game frame starts at it on phones (the top bar steps aside there; at `top: 0` the HUD row sat under the island); full-screen layers pad by the `--safe-top/right/bottom/left` tokens on `:root` and **scroll** when taller than the screen (`.catch-modal-backdrop`, `.warden-view-backdrop` — a modal centred in a fixed box with nothing to scroll had its title and close under the island and Save under the home indicator); a full-screen overlay opened from inside a card renders through a portal into `<body>` (`ImageLightbox` — inside a card's `z-index` context the top bar covered its close, and inside a panel still holding a transform it was panel-sized; `.reveal-in` fills `backwards` for that reason); JS-placed things clamp to the insets (`AppTour`'s `placeCard`); signed out, `.auth-page::before` backs the status bar. A phone on its side is past the 800px breakpoint but only ~390px tall: `@media (min-width: 801px) and (max-height: 500px)` gives it a slimmer header and the game at full width and the phone's chrome scale. **Never put `var(--safe-*)` inside `calc()`**: the build inlines the token's `max()` into the calc as a fallback, cssnano's postcss-calc can't parse it, and CI (which builds with `CI=true`, warnings as errors) fails — use `env()` terms directly or let a padded parent's `100%` do the subtraction. To check a change, the session scratchpad's `safearea/` harness builds the real app with a mocked Supabase and shoots any route in Chromium with the insets set through CDP (`Emulation.setSafeAreaInsetsOverride`), flagging every control in an inset band.

### Feature guides (read the one you need before touching that feature)

Each larger feature has a write-up in `guides/` with the owner's own requests, the decisions already made (and the ones deliberately *not* made — don't build those without asking), the traps found the hard way, and how it is tested. They are not loaded automatically; open the relevant one first.

| Feature | Guide | Main files |
|---|---|---|
| Security model (policies, grants, storage, passwords, passkeys, backups, limits, CSP) | `guides/security.md` | `supabase/migrations/`, `supabase/security/`, `supabase/run-migrations.mjs` |
| User flows (every goal a visitor, a member or the admin has, as a use case: where it starts, the steps, what else leads there) | `guides/user-flows.md` | `utils/navSections.js`, `components/Navbar.js`, `utils/homeAgenda.js`, `components/NotificationBell.js`, `components/LogCatchModal.js` |
| Spot caught (a photo's location on a catch) | `guides/spot-caught.md` | `components/LogCatchModal.js`, `components/SpotCaught.js`, `utils/catchSpots.js` |
| Catch weather (the weather where a photo was taken) | `guides/catch-weather.md` | `utils/catchWeather.js`, `components/CatchWeather.js` |
| River gauges (`/gauges`) | `guides/river-gauges.md` | `RiverGauges.js`, `utils/riverGauges.js`, `utils/riverRead.js` |
| Forecast, tides and moon (`/forecast`) | `guides/forecast.md` | `Forecast.js`, `utils/fishingWeek.js`, `utils/tides.js`, `utils/moonPhases.js` |
| Year of Fish (`/year-of-fish`) | `guides/year-of-fish.md` | `YearOfFish.js`, `utils/yearReview.js`, `utils/reviewSeason.js` |
| Cast & Catch, the fishing game (`/fishing-game`) | `guides/fishing-game.md` | `FishingGame.js`, `components/game/`, `utils/game*.js` |

When you add or change a feature this much, update its guide (or add one and a row here) in the same commit. And when a change moves a page, a button or a section, or adds a way into something, read `guides/user-flows.md` first and change the use case it touches in the same commit.

**About "the session scratchpad's" browser checks.** The guides often say to run a script such as `spots/drive.mjs` or `forecast/drive.mjs` from "the session scratchpad". Those were Playwright scripts written inside one Claude session and **never committed**, so a fresh clone doesn't have them. Treat each mention as a description of what was checked, and when you need that check, write your own the same way: `npm run build` with fake `REACT_APP_SUPABASE_*` values, serve `build/` under `https://www.fishyfriends.club` with Playwright's `context.route`, answer the Supabase project's `/rest/v1`, `/auth/v1` and `/storage/v1` requests from tables kept in memory (so nobody's real account or data is touched), and drive the real pages. Chromium and Playwright are preinstalled in Claude Code's cloud sessions. Keep such scripts out of the repo unless asked.

## Deployment and the `deploy` branch workflow

The `deploy` branch is what ships: pushing to it triggers `.github/workflows/deploy-site.yml`, which installs, verifies the Supabase publishable key isn't a secret key, runs pending migrations, runs `npm run build:github` (builds then replaces `docs/` via `scripts/moveBuildToDocs.js`), and pushes a `Build deploy site` commit. Treat `docs/` as generated output — never hand-edit it; source changes belong in `src/`. Deploys run one at a time (a `concurrency` group; a second push waits), and the checkout keeps no credentials (`persist-credentials: false`): the token that can push to the repository is handed only to the last step, so nothing the install or build runs can publish with it. Packages are installed with `npm ci --ignore-scripts` — the lockfile's exact versions, and no package's install script — because the migration step that follows holds the database password; a dependency that genuinely needs its install script has to be run by name in the workflow, after the migrations.

Two more workflows run on a schedule from this branch: `keep-db-active.yml` (a weekly query so the free project isn't paused) and `backup.yml` (the nightly backup; same install hardening, the same `SUPABASE_DB_URL` secret, `contents: read` only — see "Backups" in the security model). GitHub disables scheduled workflows in a public repository after 60 days with no commit; the Actions tab has the button to turn them back on.

The established workflow for shipping a change in this repo:

1. `git fetch origin deploy`; confirm the previous deploy succeeded (GitHub Actions, the `deploy-site.yml` run for the branch's head) and fast-forward local `deploy` to `origin/deploy` before branching, so you pick up the auto-build commit and the other contributors' work.
2. Branch off `deploy` for the change (`claude/<short-description>` or `<your-name>/<short-description>`).
3. Commit, push the branch.
4. **Ask the person you are working for before pushing to `deploy`, every time, saying what it changes** (and whether it applies a migration): it changes the live site and the live database for every member at once. Show them screenshots of anything visible first.
5. `git fetch origin deploy` again, fast-forward, then `git merge --no-ff` your branch into `deploy` (keep the merge commit). If someone else's work landed meanwhile, this is where you meet it.
6. Re-run the full test suite and `npm run build` on the **merged `deploy` state** (not just your branch), then remove the local `build/` output.
7. Push `deploy`, then verify the resulting GitHub Actions run succeeds (the GitHub API or MCP tools: run → jobs → steps; the run-level status can lag behind the job). Then check the live site once Pages has published it (`https://www.fishyfriends.club/asset-manifest.json` names a new `main.js`).

Never force-push `deploy`, never rewrite its history, never hand-edit `docs/` (the deploy regenerates it). If a push is rejected as non-fast-forward, fetch and merge `origin/deploy` into your local `deploy`, re-test, and push again.

### Working alongside other contributors

- **Fetch first, every time.** Someone else may have deployed since your session started. Branch from a fresh `origin/deploy`, and fetch again just before merging.
- **One deploy at a time.** CI runs deploys one after another (a `concurrency` group), so two pushes don't collide on the server — but each runs the migrations and builds what was on `deploy` at its push. Don't push `deploy` while another contributor's deploy is still running; wait for it to finish and merge its build commit first.
- **Migration numbers.** Migrations are `supabase/migrations/NNNN_name.sql`, applied in name order and tracked by name. Pick the next number from a freshly fetched `deploy`, and if another contributor has taken that number by the time you merge, renumber yours before pushing. Never edit a migration that has already been deployed (it won't run again) — add a new one.
- **Stay in your lane on branches**: don't push to, rebase or delete another contributor's branch. Old `claude/*` branches on the remote are the owner's history; leave them.
- **Changes everyone shares** — the security model, a migration that changes who can see what, deleting or rewriting members' data, the Content-Security-Policy, the deploy or backup workflows — should be agreed with the site's owner as well as with the person you are working for.
- **Keep the docs true.** If a change alters something written here or in a guide, change the text in the same commit, so the next session (yours or someone else's) doesn't work from a stale map.

Required GitHub Actions config: `REACT_APP_SUPABASE_URL` and `REACT_APP_SUPABASE_PUBLISHABLE_DEFAULT_KEY` (Variables take priority over same-named Secrets for the key) and, for automatic migrations, the `SUPABASE_DB_URL` secret. The workflow hard-rejects any key beginning with `sb_secret_` — never put a secret/service-role key in a browser-facing env var; only the publishable/anon key belongs there.

## Other maintenance notes

- Preserve exact filename casing — CI (Linux) is case-sensitive even when local dev (macOS) isn't.
- The public route at `/` must stay compatible with static hosting (no server-side redirect dependency).
- Keep fish illustrations as real art — no emoji or abstract glyphs as the primary fish visual.
- Run both the test suite and a production build after any shared CSS, auth, routing, or deployment change.
- When a feature or file goes, take what only it owned with it, in the same commit: its CSS classes and keyframes, `data-tour` targets, provider functions, assets in `src/assets/`, source art in `art/`, the export nothing else imports, and the lines about it here, in the README and in its guide. The build's lint catches an unused import or local; nothing catches an unused export, stylesheet rule or file.
- The README is for people (installing the app, what it does, who can see what, the owner's Supabase and GitHub set-up). How the code works belongs here and in `guides/`, once.