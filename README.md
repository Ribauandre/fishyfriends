# Fishy Friends

Fishy Friends is a mobile-first fishing-club clubhouse. It combines member authentication, profiles, avatar uploads, a Fish Year monthly catch challenge, a species checklist ("fish bingo"), an angler directory with personal bests, user-created Tournaments with leaderboards, a crew activity feed, a first-run onboarding tour, catch photos, likes/comments/notifications, and a dark tattoo-inspired fishing visual system.

This README is an implementation handoff for future developers and coding agents. It describes the current architecture, what is persisted, deployment rules, and the main maintenance risks. See `CLAUDE.md` for the condensed command/workflow reference used by coding agents, and `guides/` for the full write-up of each larger feature.

**Live site:** https://www.fishyfriends.club

## Install it on your phone

Fishy Friends is a web app, so there is nothing to download from an app store: you add the site to your home screen and it opens full screen with its own icon, like an app. It keeps itself up to date when the site is deployed (see below).

**iPhone or iPad (Safari)**
1. Open **https://www.fishyfriends.club** in Safari.
2. Tap the **Share** button (the square with an arrow pointing up — at the bottom of the screen on an iPhone, at the top on an iPad).
3. Scroll down and tap **Add to Home Screen**. (On recent iOS, leave **Open as Web App** switched on.)
4. Tap **Add**. The Fishy Friends icon appears on your home screen.

(On iOS 16.4 and later, Chrome and Edge on the iPhone can do the same from their own Share menu.)

**Android (Chrome)**
1. Open **https://www.fishyfriends.club** in Chrome.
2. Tap the **⋮** menu at the top right.
3. Tap **Install app** (on some phones it says **Add to Home screen**), then **Install**.

**Computer (Chrome or Edge)**: open the site and click the install icon at the right end of the address bar (a monitor with a down arrow), or ⋮ menu → **Cast, save and share** → **Install page as app**.

**After installing:** open it from the new icon and sign in once. On an iPhone the installed app keeps its own sign-in, separate from Safari, so you sign in again even if you already had in Safari. When a new version has been deployed, the app downloads it in the background and shows **"A new version of Fishy Friends is ready."** with a **Refresh** button: tap it to switch over.

## Contributing

More than one person works on this site, each with their own Claude Code sessions. Start with `CLAUDE.md`: "Getting started" (access, installing, the optional `.env.local` from `.env.example`, getting a member account approved) and "Working alongside other contributors" (fetch first, one deploy at a time, migration numbers, what to agree with the owner). Every push to the `deploy` branch goes live, database migrations included, so the person a session is working for approves each one.

## Product Surface

The current product's main surfaces (every one but the sign-in page is for signed-in members):

| Route | Access | Purpose |
| --- | --- | --- |
| `/account` | Public | Sign in (with a password, or a passkey where the club has them switched on) and account creation with Supabase Auth. |
| `/home` | Authenticated | Dashboard: welcome banner and the crew activity feed. |
| `/profile` | Authenticated | Edit profile details, upload avatar, sign out, and report a bug. |
| `/fish-year` | Authenticated | Fish Year status board: crew-wide season recap, personal month board, catch logging, and the month-by-month participant board. |
| `/anglers` | Authenticated | Angler directory: log a personal best, the species checklist, and search/browse the roster. |
| `/tournaments` | Authenticated | Browse tournaments and start a new one. |
| `/tournaments/:tournamentId` | Authenticated | One tournament's leaderboard, entry submission, and (creator only) delete. |
| `/gauges` | Authenticated | River gauges: a list for choosing a trout river. Over it, a sentence on how the rivers are running and the average water temperature with what it means for trout. A row a river: for its USGS gauge it says where the gauge is, how it is running for the date (very low to very high) and which way it is going, its flow, and its water temperature where it is measured, with a flow bar that places the river against normal on a scale from a quarter of normal to four times it. A river with more than one gauge is still one row — its name once, and a line for each gauge to pick between; a filter shows just the gauges running one way. Reads USGS again every 15 minutes while open, and says where each number and each rule comes from. |
| `/gauges/:siteNo` | Authenticated | One gauge of one river, by its USGS station number (the river's other gauges are a step sideways): the read in a few words, its flow bar, the numbers behind it, how to fish it, and a chart (three days as measured by default; 7 days, 30 days, a year or a custom range against last year and the long-run normal; water temperature where the gauge has a thermometer). "All rivers" goes back to the list where it was left. |
| `/forecast` | Authenticated | The week ahead: which day to fish, at each water on the club's list. Over the list, the answer in a sentence ("Friday looks best: good at all 8 places, with wind 5 to 8 mph and no rain to speak of. Monday is the one to skip: wind and high water."), the fish usually around this month and what the crew has logged in the last 30 days. A row a place: its name and kind of water (surf, ocean, bay, lake, river), its week as seven bars (a bar's height is the verdict; a cross is a day to stay home; a day four or more off is drawn in outline), its best day. Under the answer, the week's moon ("New moon on Tuesday. Tides run biggest in the days around it."). Salt or fresh water can be asked about alone. Any member adds a place by naming it, saying what kind of water it is and tapping a map. |
| `/forecast/:placeId` | Authenticated | One place's week: its best day and why, each day to a line (the verdict, what holds it there, wind, waves, rain and air; a worse half of the day is named; that day's moon), the fish usually around with what the crew has logged, and for a beach or a bay the Weather Service's own forecast a link away. Salt water also has each day's high and low tides, from NOAA's tide tables for a station near the place: the page names the station, says how far off it is, and offers the others near enough to be the right one. Whoever added a place, or the admin, can remove it. |
| `/year-of-fish` | Authenticated | A member's year in review, a slide at a time: fish, species, best month, the Fish Year board, biggest fish, personal bests, tournament finishes, trips, the crew's likes, the game, an angler type, and a card to keep and share. Offered on Home through December (the year so far) and January (the year just ended), and not there at all the rest of the year: no link anywhere, and the address goes Home. In its season `/year-of-fish/:year` opens another year. Open to every member (`REVIEW_AUDIENCE` in `src/utils/reviewSeason.js` is `'members'`; set to `'admin'` it is a preview only the club's admin is shown, which is how the owner looked at it first). |

`/` redirects to `/home`. `/fluke-tournament` — the old route for a single hardcoded tournament, before Tournaments became a general, user-creatable feature — redirects to `/tournaments`. Unauthenticated visits to protected routes redirect to `/account`.

The app is intentionally account-oriented: the navbar is hidden until a session exists, and all challenge activity is reached from the authenticated shell.

## Technology

- React 19
- Create React App / `react-scripts` 5
- React Router DOM 6
- Supabase JavaScript client
- Supabase Auth, Postgres, and Storage
- TypeScript only for the existing `Participants.tsx` board component
- CSS-first visual system in `src/App.css`

The project has no custom backend server. Browser code talks directly to Supabase using the public publishable/anon key.

## Source Structure

```text
src/
  App.js                       Router, auth provider, protected routes, onboarding tour mount
  App.css                      Global dark theme, responsive layout, sticker/fish illustration styling
  AuthPage.js                  Sign-in, sign-up, disabled configuration state, confirmation state
  Anglers.js                   Angler directory: personal-best form, species checklist, roster search
  FishYear.js                  Fish Year page: season recap, personal board, catch logging modal
  Home.js                      Authenticated dashboard: welcome banner + crew activity feed
  Profile.js                   Profile form and avatar upload UI
  Tournaments.js               Tournament list + create-tournament form
  TournamentDetail.js          One tournament's leaderboard, entry form, delete (creator only)
  YearOfFish.js                Year of Fish: a member's year in review as full-screen slides (tap, keys or swipe to move; share at the end)
  components/YearOfFishBanner.js  Home's way into it, in season
  utils/yearReview.js          What a year says: fish counted once across tables, every slide's numbers and sentences, the angler type
  utils/reviewSeason.js        When the Year of Fish is offered, for which year, and to whom (the admin's preview, or the crew)
  utils/glyphs.js              The out-arrow as type (U+2197 with U+FE0E): on its own iOS draws it as an emoji
  RiverGauges.js               River gauges: the list of rivers and each river's own page (the read, advice, a chart); add/remove a gauge
  components/GaugeChart.js     One gauge's chart (plain SVG): this period, last year, the all-years median over the usual range
  utils/riverGauges.js         Everything asked of USGS (the measured record as CSV, daily means, normals, station search)
  utils/riverRead.js           What a gauge's numbers mean: level, direction, trout temperature bands, how to fish it, the headline
  utils/gaugeChart.js          The chart's arithmetic: axes, date ticks, lines, the band
  Forecast.js                  The week's forecast: the list of places and each place's own page; add/remove a place
  components/PlacePicker.js    A map to tap, for saying where a new place is
  utils/fishingForecast.js     Everything asked of Open-Meteo (weather and marine forecast, a town search)
  utils/fishingWeek.js         What a week's forecast means: a verdict a day for each kind of water, the best day, the answer
  utils/fishingKinds.js        The five kinds of water a place can be (apart from the rules, so the first bundle carries only this)
  utils/fishingSeasons.js      Which fish are usually around by month and kind of water (New Jersey), and the crew's own recent catches
  utils/tides.js               A salt-water place's tides: which NOAA station it reads, and that station's highs and lows
  utils/moonPhases.js          When the new moon, the quarters and the full moon fall, and what the moon is on any day
  utils/moonShape.js           How a moon is drawn for how far through its month it is (geometry only)
  assets/tideStations.json     NOAA's tide stations: id, name, position and when each one's tide turns (rebuilt by scripts/tideStations.mjs)
  constants.js                 Shared constants (the active Fish Year season year)
  context/AuthContext.js       Single source of truth for Supabase reads/writes and session/profile state
  lib/supabase.js              Supabase client and environment-key resolution
  lib/__mocks__/supabase.js    Manual Jest mock for the Supabase client
  components/
    ActivityFeed.js              Crew-wide recent-activity feed (catches, personal bests, tournament entries)
    AppTour.js                   First-run onboarding tour; spotlights real elements via data-tour
    BellIcon.js / ChatIcon.js    Small inline SVG icons (notifications / comments)
    CommentThread.js             Shared comment-thread UI, wired up by the three adapters below
    FishYearCatchComments.js     Comments adapter for Fish Year catches
    PersonalBestComments.js      Comments adapter for personal bests
    TournamentEntryComments.js   Comments adapter for tournament entries
    FishIllustration.js          Reusable species sticker illustration (PNG-backed)
    LikeButton.js                Persisted like toggle, shared across catches/bests/entries
    Navbar.js                    Responsive desktop/mobile authenticated navigation
    NotificationBell.js          Unread-count bell + dropdown for like/comment notifications
    Participants.tsx             Fish Year month-by-month participant board (real likes + comments)
    PersonalBestForm.js          Log-a-personal-best form (photo, date, species, size)
    PostMenu.js                  Share/delete overflow menu on a post
    SpotCaught.js                "Spot caught" on a catch: the label, and the sheet with its map and the poster's choices
    SpotMap.js                   One pin on a small map (the form's preview and the spot's sheet)
    CatchWeather.js              The weather a catch was caught in: the label, and the sheet of what was kept
    MoonIcon.js                  A moon, drawn as it looks that day
    SpeciesChecklist.js          "Fish bingo" checklist, credited from personal bests + Fish Year catches
    SpeciesSelect.js             Species autocomplete with custom-species support
    TournamentEntries.js         Tournament leaderboard rows + entry detail
  assets/fish/                 Species illustration PNGs used by FishIllustration.js
  utils/
    compressImage.js            Client-side image downscale/compression before upload
    photoDate.js                 When a catch photo says it was taken: the day, and the hour on the camera's clock
    photoLocation.js             Where a catch photo says it was taken (read in the browser, before upload)
    catchSpots.js                Spot caught: what counts as a position, how it is written, which rows a change touches
    catchWeather.js              The weather logged with a catch: asking Open-Meteo, shaping the record, wording it
    speciesOptions.js            Canonical species list + icon matching
    timeAgo.js                   Relative timestamp formatting for the activity feed
    tournamentStatus.js          Derives upcoming/active/ended from a tournament's date range
  test-utils/
    renderWithProviders.js       Renders a component inside MemoryRouter + AuthProvider
    supabaseMock.js              Chainable fake Supabase query builder

supabase/
  schema.sql                A note only: how to set up a new project (replay the migrations) and name its admin
  migrations/                Ordered, idempotent SQL files applied automatically on deploy
  run-migrations.mjs         Applies pending files in migrations/ to DATABASE_URL, then checks the live database isn't more open than the app expects
  db.mjs                     The one verified, encrypted way to the database (the migration runner and the backup both use it)
  security/                  stub.sql + attack-tests.mjs: the policies played against on a scratch Postgres
  backup/                    export.mjs (the nightly copy), format.mjs (the encryption), restore.mjs (the way back), drill.mjs (proof)
  reset-crew-data.sql        Manual, one-off dev script: wipes profile/personal-best content (not auth.users)
  reset-storage.mjs          Manual, one-off dev script: empties the avatars/personal-bests Storage buckets
  confirmation-email.html    Branded Supabase signup confirmation template

guides/                      One write-up per larger feature, and the security model: read before changing it
.env.example                 Template for .env.local (public Supabase URL and publishable key only)

scripts/
  moveBuildToDocs.js         Replaces docs/ with the current build/ output
  tideStations.mjs           Rebuilds src/assets/tideStations.json from NOAA's list (run by hand; a few minutes)

.github/workflows/
  deploy-site.yml            Builds docs with Supabase config on deploy pushes
  keep-db-active.yml         Scheduled Supabase REST request
  backup.yml                 Nightly encrypted backup of the database, kept 90 days as an artifact
```

## Application Architecture

### Provider and routing

`src/index.js` renders `App` inside `React.StrictMode`.

`App.js` composes the application in this order:

```text
AuthProvider
  Router
    Navbar
    AppTour
    page wrapper
      Routes
```

`AppTour` is mounted once, globally, beside the navbar (not per-page) so a single tour instance can navigate between routes and spotlight nav items or page content from wherever it's currently pointed.

`ProtectedRoute` reads `user` and `loading` from `useAuth()`:

- While loading, it renders `Loading your dock...`.
- With a session, it renders the requested page.
- Without a session, it redirects to `/account`.

### Auth state and data access

`AuthContext.js` is the single source of truth for all data-fetching and mutation in the app — every page and component reads and writes through `useAuth()`, never through `src/lib/supabase.js` directly. It exposes:

- **Session/profile state**: `user`, `profile`, `personalBests`, `customSpecies`, `loading`, `notice`/`setNotice`, `shouldShowTour`/`completeTour`, `isSupabaseConfigured`.
- **Auth**: `signIn`, `signUp`, `signOut`, `updateProfile`, `uploadAvatar`.
- **Personal bests**: `uploadPersonalBest` (inserts or, matched by species, updates), `deletePersonalBest`, `listAnglers` (the whole roster with each angler's personal bests), `listComments`/`addComment`/`deleteComment`.
- **Fish Year**: `listFishYearCatches`, `logFishYearCatch`, `deleteFishYearCatch`, `listFishYearComments`/`addFishYearComment`/`deleteFishYearComment`.
- **Tournaments**: `listTournaments`, `getTournament`, `createTournament`, `deleteTournament`, `listTournamentEntries`, `getTournamentEntry`, `submitTournamentEntry`, `deleteTournamentEntry`, `listTournamentEntryComments`/`addTournamentEntryComment`/`deleteTournamentEntryComment`.
- **Likes** (shared across personal bests, Fish Year catches, and tournament entries): `listLikes`, `likeTarget`, `unlikeTarget`.
- **Notifications**: `listNotifications`, `markNotificationRead`, `markAllNotificationsRead` (fired automatically by `likeTarget`/`addComment` and friends when the target isn't your own).
- **Activity feed**: `listRecentActivity` — merges recent Fish Year catches, personal bests, and tournament entries into one feed, newest first. `subscribeToActivity` complements it with a live Supabase Realtime subscription on those same three tables, pushing new posts into Home's feed the instant they happen instead of waiting for a refetch — see "Realtime activity feed" below.
- **Bug reports**: `submitBugReport` — inserts into `bug_reports`, private to the reporter.

On startup, the provider calls `supabase.auth.getSession()`, then loads the matching row from `public.profiles`, and subscribes to `onAuthStateChange` so sign-in, confirmation, refresh, and sign-out update the UI.

The provider deliberately fails closed when Supabase is not configured. It does not create fake local users. This is important because CRA environment variables are compiled into the public bundle and a preview-only login would hide deployment configuration problems.

### Realtime activity feed

`Home.js` gets its "someone just posted" feel from `subscribeToActivity` in `AuthContext.js` (the game's "who's on the dock" presence is the app's other use of Supabase Realtime). It opens a single members-only channel (`utils/liveChannels.js`; see "Who can see what") subscribed to `postgres_changes` INSERT events on `fish_year_catches`, `personal_bests`, and `tournament_entries`, and normalizes each incoming row into the exact same item shape `listRecentActivity` returns — `fish_year_catches` and `tournament_entries` snapshot the poster's name/avatar on the row itself so those two go straight through, but `personal_bests` doesn't, so that path does a follow-up `profiles` lookup, and a tournament entry needs a `tournaments` lookup for its parent's name/unit, mirroring the joins `listRecentActivity` already does.

`Home.js` merges live-pushed items with the initial `listRecentActivity()` fetch by deduping on `kind`+`id` and re-sorting/re-trimming to the newest 6 after every merge, so it doesn't matter which of the two resolves first — a catch that streams in before the initial fetch finishes isn't lost when that fetch's result lands.

Realtime only broadcasts changes for a table once it's added to the `supabase_realtime` publication (migration `0015`) — a plain `create table` isn't enough. Adding another table to the live feed later means adding it to that publication (a new migration, `alter publication supabase_realtime add table ...`) in addition to wiring up the `.on('postgres_changes', ...)` handler and item mapping in `subscribeToActivity`.

### Session persistence

`src/lib/supabase.js` creates the client with:

```js
auth: {
  persistSession: true,
  autoRefreshToken: true,
  detectSessionInUrl: true,
}
```

This means Supabase stores a browser session, refreshes access tokens, and can consume the auth callback in the URL after email confirmation. Users should remain signed in when returning on the same device until the Supabase session expires or they explicitly sign out.

## Supabase Configuration

### Browser environment variables

Create `.env.local` for local development:

```bash
REACT_APP_SUPABASE_URL=https://your-project.supabase.co
REACT_APP_SUPABASE_PUBLISHABLE_DEFAULT_KEY=your-publishable-or-anon-key
```

Accepted key fallbacks in `src/lib/supabase.js` are:

1. `REACT_APP_SUPABASE_ANON_KEY`
2. `REACT_APP_SUPABASE_PUBLISHABLE_KEY`
3. `REACT_APP_SUPABASE_PUBLISHABLE_DEFAULT_KEY`
4. `FISHY_SUPABASE_PUBLISHABLE_DEFAULT_KEY`

The deploy workflow prioritizes the exact production name `REACT_APP_SUPABASE_PUBLISHABLE_DEFAULT_KEY`, then supports the anon/publishable alternatives.

Never use any of these in the browser:

- `sb_secret_...`
- a Supabase service-role key
- any server-only private key

The workflow (`scripts/checkSupabaseKey.mjs`) rejects a secret key in either format before building the site: `sb_secret_…`, and the legacy `service_role` JWT, which looks just like the anon one and differs only in a claim inside it. A browser bundle is public by definition.

### Who can see what

Fishy Friends is a private club, and the database is what makes it one (migrations `0041` to `0047`, after the security audit of November 2026):

- **Signed out, nothing.** The public key that ships in the bundle can read no table, list no bucket and call one function: `club_stats()`, the three counts on the sign-in page.
- **An account is not a membership.** Anyone can sign up, but a new account sees only its own profile and a waiting screen until the admin approves it on the admin page (`/admin`, linked from the admin's Profile). `public.club_members` holds who is in; every policy asks `public.is_member()`.
- **Members** see the crew's catches, bests, tournaments, trips and roster. Money and packing lists are for people on that trip; Zelle / Apple Cash details for people you share a trip with; waypoint maps for their owner and anglers who accepted an invitation; licenses and their files for their owner alone.
- **Photos** are uploaded into the member's own folder and can only be replaced or deleted by them. The app shows every photo through a signed link that only a member can ask for and that runs out after a week, not through the address stored in the database. While the photo buckets are public in Supabase's sense, that stored address still opens for anyone holding it; the admin page has the switch that makes the buckets private, after which only the signed links work. Deleting a catch deletes its photo. The license bucket has always been private.
- **Photo metadata** (where a photo was taken, on what, when) is removed in the browser before upload. The admin page can strip it from photos stored before that.
- **Spot caught.** If a catch's photo says where it was taken, the Log a catch form shows that place on a map before anything is posted and offers it as the catch's "spot caught": shared with the crew unless the poster ticks "Keep this spot private", or left off altogether. A private spot is sent to its poster's account and to no other, the admin's included, and that is the database's rule (`catch_spots`, migration `0050`), not the app's. (Like every row the club keeps, it is still in the database for whoever owns the Supabase project, and in the sealed nightly backup.) The poster can make it private, share it or take it off later from the catch. The stored photo itself still carries no location.
- **The weather on a catch.** A photo that says where it was taken also gets the weather there on the catch's date (at the photo's hour, or for the whole day if the date was changed), shown in the form before anything is posted and kept beside the catch unless the poster leaves it off. It is looked up from Open-Meteo, which is told a position rounded to about a kilometre and a date, and nothing about the member. What is kept (`catch_weather`, migration `0052`) is the weather alone, with nothing that says where, so the whole club sees it even when the spot is private.
- **Names can't be borrowed.** The name and photo shown beside a catch, a comment, an expense or a notification are written by the database from the poster's own profile, whatever the request claimed.
- **Passwords** have to be ten characters, not built from your name or email, and not one that appears in known data breaches (checked without the password leaving the browser: five characters of its hash go to Have I Been Pwned's range lookup). A forgotten one is reset by an emailed link; changing one signs the account out everywhere else, and Profile has a "sign out everywhere".
- **Passkeys** (optional, off until the owner switches them on: see "Passkeys" under Supabase Configuration) let a member sign in with Face ID, Touch ID, a fingerprint or a screen lock instead of the password. The passkey stays on the member's device or in their password manager; Supabase keeps its public half and the club never sees a face or a fingerprint. One is added from Profile, after the current password has been typed once, and the password always goes on working. A passkey is not ended by changing the password or by "sign out everywhere", so Profile lists them with when each was added and last used, and says to remove any that isn't recognised.
- **Live updates are for members.** The two live channels (who is on the dock in the game, and "just posted" on Home) are joined as members-only channels, and the database decides who may join. One step is the owner's and can't be done from code: until **"Allow public access to channels"** is turned off in the Supabase dashboard (Realtime, then Settings), the project also accepts open channels, which anyone holding the public key can join. The admin page ("Who can listen in live") tries both kinds from your device and says when it is safe to turn that off.
- **One account can only add so much in a day.** The database counts what each account adds to each table and how many files it stores, and refuses past limits set far above normal use, so a runaway script or a stolen session can't fill the free plan.
- **Nothing on a page calls a third party** to draw it: fonts are served from the site. The outside hosts the app can reach at all are listed in the Content-Security-Policy in `public/index.html`.

`supabase/security/attack-tests.mjs` plays each of those people against the real policies on a scratch Postgres; run it after touching a policy or a grant (see its header). The deploy itself re-checks the live database after every migration run and stops if it is more open than this.

### Backups

Supabase's free plan keeps no backups, so the repository makes its own. Every night `.github/workflows/backup.yml` copies every row out of the database (`supabase/backup/export.mjs`), encrypts the copy, and keeps it for 90 days as an artifact of that workflow run (GitHub: Actions, then Nightly backup, then a run, then Artifacts).

**The key.** This repository is public, so anyone with a GitHub account can download those files. They are encrypted to a key pair the club admin makes on the admin page ("Backups"): the public half is saved to the database for the job to encrypt with; the private half is shown once, to be saved in a password manager, and is stored nowhere else. Nothing on GitHub or in the database can open a backup. If the key file is lost, the backups made with it cannot be opened by anyone; make a new key and the next night's backup uses it.

**What is in one.** Every table in `public` and `archive`, and the accounts (`auth.users`, `auth.identities`) with their password hashes. **Not** photos or license documents: those are files in storage, not rows.

**Checking on them.** The admin page shows the key's fingerprint and the last backup that was kept; Home tells the admin when there is no key, or when no backup has been kept for three days. GitHub turns scheduled workflows off after 60 days without a commit to the repository; the Actions tab has the button to turn them back on.

**Restoring.** With the key file and a downloaded `.ffbk` file:

```bash
# What is in it (changes nothing anywhere):
node supabase/backup/restore.mjs open --key fishyfriends-backup-key-xxxxxxxx.txt --in fishyfriends-backup-2026-11-26.ffbk

# Into a new, empty project: replay the structure, then load the rows.
DATABASE_URL=postgresql://... node supabase/run-migrations.mjs
DATABASE_URL=postgresql://... node supabase/backup/restore.mjs load --key <key file> --in <backup.ffbk>
```

`load` replaces every account and every row with the backup's, and refuses a database that already has accounts unless `--overwrite` is given. To get back a few rows that were deleted, do not load over the live project (that discards everything since the backup): load into a scratch Postgres set up like the attack tests' and copy the rows across. Accounts come back with their passwords; photos do not come back.

`supabase/backup/drill.mjs` runs the whole path on two scratch databases (a key from the admin page's own code, a backup, a wrong key, a damaged file, a restore, every table compared) and should be run after changing anything under `supabase/backup/`.

### Profiles and Storage

To set up a brand-new Supabase project, run the migrations against it (`DATABASE_URL=… node supabase/run-migrations.mjs`); `supabase/schema.sql` used to be a hand-run bootstrap and now only explains that, and how to make the first account the admin.

Avatar upload behavior:

- Accepts image files only; the bucket itself takes JPEG, PNG and WebP up to 5 MB.
- The photo is redrawn smaller (or has its metadata cut out) before it leaves the device.
- Upload path is `{auth user id}/avatar.{extension}`.
- Upload uses `upsert: true`, so each user has one current avatar path per extension.
- The public URL is saved to `profiles.avatar_url` with a cache-busting query string.

### Automated database migrations

Schema changes are tracked as ordered SQL files in `supabase/migrations/` (`0001` onward: the app's tables, then from `0041` the security work — membership and closed tables, storage, names the database writes, members-only live channels, backups, daily limits). On every push to `deploy`, the GitHub Actions workflow (`.github/workflows/deploy-site.yml`) runs `supabase/run-migrations.mjs` before building the site. That script connects directly to Postgres, creates a `public._migrations_applied` tracking table if needed, and applies (in one transaction each) any migration file that isn't already recorded as applied — so a normal deploy with no new schema changes is a no-op, and a deploy that adds a new migration file applies just that file automatically.

This requires a repository secret named `SUPABASE_DB_URL`: a Postgres connection string (not the publishable/anon key the app uses in the browser). Get it from the Supabase dashboard: Project Settings -> Database -> Connection string -> URI, with the **Session pooler** mode selected, and the database password filled in. Add it in the GitHub repo under Settings -> Secrets and variables -> Actions -> New repository secret.

Use the session pooler, not Supabase's direct connection: GitHub Actions runners have no IPv6 egress, and the direct connection is IPv6-only, so it times out from CI. The session pooler is IPv4-reachable and, unlike the transaction pooler, keeps one session per connection, which this script's per-file transactions rely on.

If `SUPABASE_DB_URL` isn't set, the workflow logs a warning and skips the migration step rather than failing the deploy — useful for the first deploy after adding this feature, before the secret exists yet, but any schema change added afterward won't reach the database until the secret is added.

To make a future schema change:

1. Add a new file to `supabase/migrations/`, numbered one higher than the last (e.g. `0014_...sql`), containing the SQL to run.
2. Write it idempotently, following the existing files' style (`create table if not exists`, `drop policy if exists` before `create policy`, `alter table ... add column if not exists`, `on conflict do update/nothing`) — the migration should be safe to re-run even though the tracking table normally prevents that.
3. Push to `deploy`. The next build applies it automatically; no manual SQL editor step is needed.

`supabase/schema.sql` is not part of this automated path. It used to be a hand-run bootstrap; it now holds no SQL to run, only a note on replaying the migrations and making the first account the admin.

`supabase/reset-crew-data.sql` and `supabase/reset-storage.mjs` are separate, manual one-off scripts (not run by CI) for wiping crew content — accounts/passwords are left intact. See the comments at the top of each file before running either; `reset-storage.mjs` requires the Supabase service-role key and should only ever be exported in a shell for the one command, never committed.

### Auth URL configuration

In Supabase Authentication URL Configuration:

- Site URL: `https://www.fishyfriends.club`
- Redirect URL: `https://www.fishyfriends.club/`

Signup passes `emailRedirectTo: window.location.origin + '/'`. The root route then redirects into the application. The root is used instead of `/account` because this site is deployed as static GitHub Pages content and direct deep-link behavior can vary.

### Passkeys

Signing in with Face ID, Touch ID, a fingerprint or a screen lock is built into the site and stays hidden until the project has it switched on. To switch it on, in the Supabase dashboard go to Authentication -> Passkeys and:

- turn on **Enable Passkey authentication**
- Relying Party Display Name: `Fishy Friends`
- Relying Party ID: `fishyfriends.club` (the bare domain: no `https://`, no `www`)
- Relying Party Origins: `https://www.fishyfriends.club,https://fishyfriends.club`

**Do not change the Relying Party ID afterwards.** Every passkey is tied to it, and changing it makes all of them stop working for good.

Nothing needs deploying when the switch is turned on or off: the site reads the project's public settings and shows or hides the "Sign in with a passkey" button and Profile's Passkeys section accordingly. Supabase still labels its passkey support experimental, which is why the password remains a way in for every account. After switching it on, add a passkey to your own account (Profile -> Passkeys) and sign in with it once before telling the crew.

### Confirmation email

Paste `supabase/confirmation-email.html` into Authentication -> Email Templates -> Confirm signup.

The template uses Supabase's `{{ .ConfirmationURL }}` placeholder and matches the site's dark, inked fishing aesthetic. Updating the file does not automatically update Supabase; the HTML must be pasted into the Supabase dashboard or managed separately through Supabase tooling.

## Data Ownership

Everything the app displays is persisted in Supabase — there is no local-only or unpersisted feature left:

- Auth users and sessions
- Profile fields, avatar files and avatar URLs
- Personal bests, their comments, and their likes (`personal_bests`, `personal_best_comments`, `personal_best_likes`)
- Fish Year catches, their comments, and their likes (`fish_year_catches`, `fish_year_catch_comments`, `fish_year_catch_likes`)
- Tournaments, entries, their comments, and their likes (`tournaments`, `tournament_entries`, `tournament_entry_comments`, `tournament_entry_likes`)
- Custom species suggestions (`custom_species`)
- Notifications for likes/comments on your own posts (`notifications`)
- The club's list of river gauges (`river_gauges`) — which USGS stations the Gauges page watches. The readings themselves are USGS's: fetched live in the browser, never stored
- The club's list of fishing places (`fishing_places`) — which waters the Forecast page watches, what to call them and what kind of water each is, to about a hundred metres. The forecast itself is Open-Meteo's: fetched live in the browser, never stored
- Where a catch was landed, when its photo said and its poster left it on (`catch_spots`: one spot a catch, shared or private)
- The weather a catch was caught in, when its photo said where and its poster left it on (`catch_weather`: the air, wind, sky, the day's rain and the barometer, for an hour or a whole day; no place). The tides and the moon are never stored: tides are NOAA's, fetched live; the moon is worked out in the browser
- Bug reports (`bug_reports`) — private to the reporter; there's no in-app UI to view them, they're meant to be triaged directly in the Supabase dashboard

Intentionally not persisted, because it's ephemeral UI state rather than data: which catch-photo lightbox is open, which month/tournament-entry row is expanded, search box text, in-progress form drafts.

## Visual System

The product is dark-mode-only and intentionally avoids a generic light SaaS look.

Core visual decisions:

- Near-black deep-water base with a grid texture.
- Neon yellow-green (`--mint`) ink accent for active states and primary actions, sampled from the sticker art's keyline.
- Vivid orange (`--coral`) accent for warnings, likes, and energetic states, sampled from the art's fin/spot colors.
- Heavy border, offset shadow, and double-line treatments inspired by tattoo flash sheets.
- Responsive bottom navigation on mobile.
- High-contrast large touch targets for phone use.
- Bold black outline and saturated fish sticker illustrations (see below).
- Reduced-motion support through `@media (prefers-reduced-motion: reduce)`.

### Textures and motion

Backgrounds use **halftone dot** textures (`--tex-halftone`, `--tex-halftone-faint`) — a screenprint/sticker-sheet cue that matches the crisp vector art. These replaced earlier `feTurbulence` noise textures (`--tex-vermiculation`, `--tex-camo`, `--tex-scales`), which read as painterly/organic and clashed with the sticker style; don't reintroduce them. Cards use `--sticker-shadow` / `--sticker-shadow-lg`: hard, blur-free offsets that read as a die-cut sticker sitting on the page.

Motion is deliberately sparse. The fish are stickers, not swimming animals, so the old perpetual `chase-front`/`chase-back`/`auth-shark-chase` drift loops and the `ripple-pulse` water rings were removed — the art now sits at fixed jaunty angles and only responds to hover. The one remaining ambient animation is `shared-flash`, the neon outline pulse that marks a post you arrived at from a share link. If you add motion, prefer interaction-driven transitions over infinite loops.

### Fish illustrations

`src/components/FishIllustration.js` renders a raster PNG (`src/assets/fish/`) as a fallback wherever a personal best or Fish Year catch has no uploaded photo. The current art is bold neon-outline sticker illustrations the user generated directly and provided as finished PNGs (not sourced/adapted by an agent), replacing two earlier approaches that didn't land: a hand-drawn SVG shape recolored per species (read as a generic cartoon), and, briefly, color-graded adaptations of real 19th-century natural history engravings (closer, but still not the specific style wanted).

Coverage as of this writing: every species in `SPECIES_OPTIONS` (`src/utils/speciesOptions.js`) has its own dedicated art, except three deliberate reuses of a close relative's illustration — Steelhead and Snook look enough like a plain trout/largemouth bass to share that art, and Coho Salmon shares the Atlantic Salmon art. Anything else (a custom, non-canonical species someone typed in) falls back to `trout`. `FishIllustration`'s fallback is `fishDetails[species] || fishDetails.trout`, so adding a new species is just adding an entry there plus the matching PNG in `src/assets/fish/`; do not reintroduce the SVG or engraving-adaptation approaches.

The site's accent colors (`--mint`, `--coral`, `--glow` in `src/App.css`) were retuned to match this art's palette (neon yellow-green outline, vivid orange) — keep new fish art and the site's accent palette in sync if either changes. Keep source images reasonably sized (current PNGs run roughly 50–600KB depending on detail) so mobile page weight stays low.

### First-run feature tour

`src/components/AppTour.js` walks a new angler through the app once: the Fish Year board, logging a catch, the Anglers directory, tournaments, notifications, and their profile. It mounts in `App.js` beside the navbar so it can point at nav items from any route.

Steps target real elements by `data-tour="..."` attribute rather than by position, so moving an element around doesn't silently break the tour — just update that step's `route` if the target moves to a different page. A step whose target is missing (not on the current route, or hidden at that breakpoint) still shows, just centred with no spotlight. The spotlight itself is a transparent box with a 9999px spread shadow, which dims everything except the target without cloning or clipping any DOM.

"Once" means once per **person**, not per browser: `profiles.tour_completed_at` (migration `0011`) is the source of truth so signing in on a phone after seeing it on a laptop doesn't replay it. `localStorage` mirrors it purely to avoid a flash of the tour in the moment before the profile loads — don't make localStorage the source of truth.

## Responsive Behavior

Desktop gets a fixed top navigation bar and multi-column layouts (e.g. the profile card + settings panel, the Fish Year month grid, the anglers roster grid).

Mobile gets a fixed bottom navigation bar with safe-area padding, a hidden desktop brand wordmark, single-column layouts for the dashboard/profile/roster, a reduced-column Fish Year month grid, and full-width touch-friendly buttons and form fields.

Do not add wide tables or hover-only actions without a mobile equivalent. Catch photos, likes, modal controls, and profile uploads should remain usable with touch.

## Deployment

The repository deploys the committed `docs/` directory. Do not manually commit a locally generated `docs/` build with empty Supabase variables when the deploy workflow is available.

The normal flow is:

```text
push to deploy
  -> GitHub Actions deploy-site.yml
  -> npm ci
  -> verify Supabase URL/key
  -> run pending DB migrations (supabase/run-migrations.mjs, needs SUPABASE_DB_URL secret)
  -> npm run build:github
  -> replace docs/ from build/
  -> commit generated docs
  -> push generated commit
```

The workflow requires these GitHub Actions values:

- `REACT_APP_SUPABASE_URL`
- `REACT_APP_SUPABASE_PUBLISHABLE_DEFAULT_KEY`

They may be configured as GitHub Variables or Secrets. The workflow prioritizes Variables for the publishable key so an outdated Secret with the same name does not override it.

The workflow rejects a value beginning with `sb_secret_`. If Push Protection blocks a generated bundle, do not bypass it. Replace the value with the public publishable/anon key and rotate any exposed secret key.

The scheduled `keep-db-active.yml` workflow uses the same publishable key naming to make a REST request. It is separate from site deployment.

### Git workflow

The active deployment branch is `deploy`. Never force-push it.

The established flow for shipping a change is: branch off `deploy` for the change, commit and push the branch, `git merge --no-ff` it into `deploy` (keeping the merge commit), re-run the full test suite and a production build on the **merged `deploy` state** (not just the feature branch, to catch merge-induced regressions), then push `deploy` and confirm the resulting GitHub Actions run actually succeeds — its run-level status can report stale `in_progress` after the job has actually finished, so check job-level steps if it seems to be lagging.

If a local push is rejected as non-fast-forward (the deploy workflow's own `Build deploy site` commit is a common cause):

```bash
git fetch origin deploy
git rebase origin/deploy
git push origin deploy
```

## Local Development

Install dependencies:

```bash
npm ci
```

Start the development server:

```bash
npm start
```

Open `http://localhost:3000`.

If CRA reports a missing `node_modules/.cache/default-development/0.pack`, stop any running React process first, then reset the generated cache:

```bash
rm -rf node_modules/.cache
npm start
```

Do not delete `node_modules/.cache` while `npm start` is running. The active webpack watcher can crash when its pack file disappears.

Run tests:

```bash
CI=true npx react-scripts test --watchAll=false
```

Run a single test file or pattern:

```bash
CI=true npx react-scripts test --watchAll=false --testPathPattern=FishYear
```

Run a production build:

```bash
npm run build
```

Build the GitHub Pages directory locally only when Supabase environment variables are available:

```bash
npm run build:github
```

There is no separate lint script — ESLint (`react-app` config) runs as part of `npm start`/`npm run build`; check that output for warnings.

## Testing and Known Warnings

The suite covers the app's actual business logic and user-facing behavior, not just a single smoke test. Run it before every deploy.

### Test infrastructure

- `src/test-utils/supabaseMock.js` — a chainable fake for the Supabase query builder (`select/eq/order/insert/update/delete/upsert/maybeSingle`, all awaitable), plus fakes for `auth` and `storage`. Configure what a table resolves to with `setResponse(table, response)`.
- `src/lib/__mocks__/supabase.js` — the manual Jest mock for `src/lib/supabase.js`. Any test file that needs `isSupabaseConfigured` to be `true` and a controllable client calls `jest.mock('../lib/supabase')` (adjust the relative path to the importing file), then imports `{ supabase, isSupabaseConfigured, __mock }` — call `__mock.reset()` in `beforeEach` and `__mock.setResponse(...)` to script responses. Test files that do *not* call `jest.mock` get the real module, which reads (unset) env vars and behaves like a deployment missing its Supabase config — that's what covers every "fails closed" guard clause.
- `src/test-utils/renderWithProviders.js` — renders a component inside `MemoryRouter` + `AuthProvider`, for components that call `useAuth()`/router hooks directly.
- `setupTests.js` polyfills `Element.prototype.scrollIntoView`, which jsdom doesn't implement at all and which the deep-link highlight effects (`Participants.tsx`, `Anglers.js`, `TournamentEntries.js`) call on mount.

Most page-level components mock `useAuth()` wholesale (`jest.mock('./context/AuthContext', () => ({ useAuth: jest.fn() }))`) with a `makeBaseAuth()` helper supplying every function the component calls, rather than exercising the real provider — follow that pattern for new page tests.

### What's covered

- **Utilities**: `speciesOptions` (icon matching, case-insensitivity, canonical list integrity), `photoDate` (EXIF tag fallback order, graceful `null` on unsupported/missing metadata), `timeAgo` (relative-time formatting).
- **Spot caught**: `photoLocation` (the real metadata reader on real photo bytes: north and west, south and east, five decimal places, a photo with no position, the 0, 0 of a camera with no fix), `catchSpots` (what counts as a position, how it is written out, a spot landing on its own catch, a change reaching every catch from that place and no other), `LogCatchModal` (a real photo with a position: the block and its map, shared by default, private on every place the fish is logged, the box remembered on the device, left off and put back, a photo with none, a retry sending the same spot), `SpotCaught` and `SpotMap` (the label, the sheet, what only its poster is offered, a change that fails, one pin on the allowed tile hosts), each page that shows one (`FishYear`, `Anglers`, `TournamentDetail`, `TripCatches`, `Profile`), the provider (saved beside each kind of catch, never failing the catch, a personal best's old spot dropped with its old photo, read back in chunks, changed by place), and `supabase/security/attack-tests.mjs` for who can read or change a row. The scratchpad harness `spots/drive.mjs` puts a real photo through the built form in Chromium and holds the stored file to carrying no location.
- **AuthContext**: every "fails closed when unconfigured" guard clause (`AuthContext.test.js`), plus, with the mock, the full happy paths — session/profile loading, sign in/up/out, profile updates, avatar upload, personal-best insert-vs-update-by-species matching, species registration and its dedupe logic, Fish Year catch logging, and every delete path (`AuthContext.configured.test.js`).
- **Components**: `SpeciesSelect` (autocomplete filtering, keyboard nav, free text, merging in shared custom species, plus a dedicated custom-species suite), `SpeciesChecklist` (credits a species from either a personal best or a Fish Year catch, dedupes repeats), `PostMenu` (share via the native share sheet or clipboard fallback, delete only when an owner handler is passed, click-outside-to-close), `CommentThread` (delete only visible on the viewer's own comment), `LikeButton`, `NotificationBell`, `FishIllustration` (species fallback, unique SVG filter ids), `AppTour` (step targeting and progression).
- **Pages**: `FishYear` (month derived from date, EXIF autofill, form validation/error display, the crew-wide season recap stats, `?catch=` deep-link highlighting), `Anglers` (search filtering by name/water/species, ownership-gated delete, the species checklist crediting Fish Year catches too, `?best=` deep-link highlighting), `Tournaments` and `TournamentDetail` (create/delete, entry submission, `?entry=` deep-link highlighting), `Home` (the activity feed's empty/loaded states), `App` (protected-route redirects for every authenticated route, root and legacy-route redirect chains).
- **Year of Fish**: `yearReview` (when it is offered; rows folded into fish counted once; every slide's numbers and sentences for a full year, a thin one and an empty one; each angler type; no two slides in a row on one ground), `YearOfFish` (the season's year or the one an address names, moving by buttons, keys, taps and swipes, what each slide shows, the photo arriving, sharing by share sheet or clipboard, closing back to where it was opened from, a year that can't be read, its address going Home with nothing read outside December and January, and a story that is open as the season runs out staying open), `YearOfFishBanner` (December, January, the rest of the year, and once it has been opened), `reviewSeason` (who it is open to: the crew, or the admin's preview, and which of the two is shipped — `Home`, the banner and the page are each tested both ways through `test-utils/reviewAudience.js` — and when it can be opened: in its season only, with nothing on `Profile`), and the provider's `getYearReview` (what is asked and for whom, what is counted rather than fetched, that nothing is written). `YearOfFish` also holds the pictures: a short list (one personal best, one tournament, a lineup of three species or fewer) has its fish drawn over its rows and a long one doesn't, what a list leaves off is said under it, the card's fish, and that the arrow on Share is drawn rather than typed. The scratchpad harness `year/drive.mjs` runs the built story in Chromium (with a section at the owner's phone size that holds every fish whole and no slide half empty, and one out of its season: no banner, the address goes Home), and `year/pg-drive.mjs` runs it against a scratch Postgres with every migration replayed — the real columns, grants and row-level security — as the admin and as a plain member.
- **River gauges**: `riverGauges` (the fetchers against answers shaped like USGS's own, the measured record read from CSV, the five-line normals kept on the device, grouping by river), `riverRead` (the five levels and their two additions, the direction rule, the trout temperature bands, every sentence of advice, the headline), `gaugeChart` and `GaugeChart` (axes, date ticks, clipping, the band, the pointer and keyboard readout), `RiverGauges` (a row a river with a river's gauges as lines of its one row, each the way into its own page; lines that add up to the filter's counts, the flow bar on every line and on a river's page, a line opening its gauge's page at no request, All rivers and the browser's Back returning to where the list was left, what each longer view asks USGS for and what it never asks twice, the old chart held while a new one is read, add/remove, the Sources row, new readings by themselves after fifteen minutes, every way USGS can fail). The scratchpad harness `gauges/list-drive.mjs` runs the built pages against the live USGS services.
- **Forecast**: `fishingWeek` (every rule: wind afloat and on foot, gusts, waves by boat and from the beach, rain, thunder, cold, fog, a river's rain already down; the day as two halves; today only what is left of it; the week from the place's own today; the pick; every sentence of the answer), `fishingSeasons` (the calendar's shape, December and July as the sources have them, the region it is offered in, the crew's rows folded into fish and counted), `fishingForecast` (the two fetchers against answers shaped like Open-Meteo's own, one request for many places, the two answers merged by the hour, what happens when only the sea fails, the town search), `Forecast` (both pages under their one route: the answer, the rows, the filter, a place's week, adding with a map tap or a town, removing, how often it asks, the sources), `PlacePicker` (real Leaflet under jsdom), the provider's list functions and `listCrewCatches`, and `attack-tests.mjs` for the table
- **Tides and moon**: `tides` (which station a place reads: the rule on NOAA's real station table — Island Beach's surf reading the inlet and not the bay side of the island — and on coasts made to order; a pick remembered on the device; the fetcher against answers shaped like NOAA's own; a day's tides on the place's clock), `moonPhases` (seventeen new moons, quarters and full moons against the Naval Observatory's published times, the local day a phase falls on, the drawing), the week's moon in a sentence (`fishingWeek`), and `Forecast` (the moon line and the heading's moons, each day's tides and moon on a place's page, the station list and what it says, a failure and a retry, fresh water asking nothing)
- **Catch weather**: `catchWeather` (asking the forecast service or the archive by the catch's age, about a rounded position; the hour's weather or the whole day's; the same place and day asked about once; every way it comes to nothing; the record held to the table's limits; every sentence), `photoDate` (the hour on the camera's clock), `LogCatchModal` (a real photo with a position: the block under the date, the same weather to every place the fish is logged, independent of the spot, left off and put back, none found, a catch posted while it is still on its way), `CatchWeather` (the label, the sheet, that day's moon), each page that shows one, the provider (saved beside each kind of catch without failing it, a personal best's old weather dropped with its old photo, read back with the spots), and `attack-tests.mjs` for the table

Expected test output includes React Router v7 future-flag warnings and React "not wrapped in act(...)" warnings from a few fire-and-forget state updates (e.g. `registerSpecies` isn't awaited by its caller). Both are pre-existing noise, not failures — the tests that matter assert on flushed state via `waitFor`, not on immediate synchronous reads.

Build output may include the Browserslist database age warning. It does not currently block builds. Updating Browserslist should be a separate dependency-maintenance change.

When adding new behavior, add coverage for it using the existing mocks above rather than starting a new pattern — in particular, prioritize tests for anything touching delete/ownership checks, species registration, or EXIF date extraction, since those have been the source of real regressions in the past.

## Maintenance Guidance for Future Agents

1. Read this README (and `CLAUDE.md`) before changing auth or deployment.
2. Check `git status` before editing; user or workflow-generated changes may be present.
3. Keep Supabase browser configuration limited to public URL and publishable/anon key.
4. Treat `docs/` as generated output; source changes belong in `src/` and are rebuilt by Actions.
5. Preserve exact filename casing. Linux CI is case-sensitive even if macOS local development is not.
6. Keep the public route at `/` compatible with static hosting.
7. Every feature in the product is Supabase-backed and persisted (see Data Ownership) — there's no "local-only" carve-out left to preserve.
8. Preserve the mobile bottom navigation and large touch targets.
9. Keep fish illustrations original and readable; avoid emoji or ambiguous abstract glyphs as the primary fish visual.
10. Run both the production build and the test suite after shared CSS, auth, routing, or deployment changes.
11. When removing a feature or file, grep the whole `src` tree for anything it uniquely owned (CSS classes, `data-tour` targets, context functions) before deleting — dead code and dead styles should be cleaned up together, not left behind.

## Primary Files by Concern

| Concern | Files |
| --- | --- |
| Routing/protection | `src/App.js` |
| Auth/session/profile state and all data access | `src/context/AuthContext.js`, `src/lib/supabase.js` |
| Auth UI | `src/AuthPage.js` |
| Profile/avatar UI | `src/Profile.js`, `supabase/schema.sql` |
| Bug reports | `src/Profile.js`, `src/context/AuthContext.js` (`submitBugReport`), `supabase/migrations/0014_bug_reports.sql` |
| Dashboard / realtime activity feed | `src/Home.js`, `src/components/ActivityFeed.js`, `src/context/AuthContext.js` (`listRecentActivity`, `subscribeToActivity`), `supabase/migrations/0015_enable_activity_realtime.sql` |
| Fish Year | `src/FishYear.js`, `src/components/Participants.tsx` |
| Anglers / personal bests / species checklist | `src/Anglers.js`, `src/components/PersonalBestForm.js`, `src/components/SpeciesChecklist.js` |
| Year of Fish | `src/YearOfFish.js`, `src/utils/yearReview.js`, `src/utils/reviewSeason.js`, `src/components/YearOfFishBanner.js`, `src/context/AuthContext.js` (`getYearReview`), `src/App.js` (one route, `/year-of-fish/:year?`), `src/test-utils/yearFixture.js`, `src/test-utils/reviewAudience.js` |
| Spot caught | `src/components/LogCatchModal.js` (the choice), `src/components/SpotCaught.js`, `src/components/SpotMap.js`, `src/utils/photoLocation.js`, `src/utils/catchSpots.js`, `src/context/AuthContext.js` (`withSpots`, `saveSpot`, `setCatchSpotPrivate`, `removeCatchSpot`), `supabase/migrations/0050_catch_spots.sql`, `src/test-utils/photoBytes.js` |
| Catch weather | `src/components/LogCatchModal.js` (the block under the date), `src/components/CatchWeather.js`, `src/utils/catchWeather.js`, `src/utils/photoDate.js`, `src/context/AuthContext.js` (`withWeather`, `withSpotsAndWeather`, `saveWeather`), `supabase/migrations/0052_catch_weather.sql`, `public/index.html` (the Content-Security-Policy's `archive-api.open-meteo.com`) |
| River gauges | `src/RiverGauges.js`, `src/App.js` (one route, `/gauges/:siteNo?`, for the list and a river's page), `src/components/GaugeChart.js`, `src/utils/riverGauges.js`, `src/utils/riverRead.js`, `src/utils/gaugeChart.js`, `src/context/AuthContext.js` (`listRiverGauges`, `addRiverGauge`, `removeRiverGauge`), `supabase/migrations/0048_river_gauges.sql`, `public/index.html` (the CSP's `connect-src`) |
| Forecast (which day to fish this week) | `src/Forecast.js`, `src/App.js` (one route, `/forecast/:placeId?`, for the list and a place's page), `src/components/PlacePicker.js`, `src/utils/fishingForecast.js`, `src/utils/fishingWeek.js`, `src/utils/fishingSeasons.js`, `src/context/AuthContext.js` (`listFishingPlaces`, `addFishingPlace`, `removeFishingPlace`, `listCrewCatches`), `supabase/migrations/0051_fishing_places.sql`, `public/index.html` (the Content-Security-Policy's three Open-Meteo hosts) |
| Tides and moon (on the forecast page) | `src/Forecast.js` (`useTides`, `TideStation`, the moon line), `src/utils/tides.js`, `src/assets/tideStations.json` and `scripts/tideStations.mjs` (which rebuilds it from NOAA), `src/utils/moonPhases.js`, `src/utils/moonShape.js`, `src/components/MoonIcon.js`, `src/utils/fishingWeek.js` (`moonText`), `public/index.html` (the Content-Security-Policy's `api.tidesandcurrents.noaa.gov`) |
| Tournaments | `src/Tournaments.js`, `src/TournamentDetail.js`, `src/components/TournamentEntries.js`, `supabase/migrations/0012_tournaments.sql` |
| Onboarding tour | `src/components/AppTour.js` |
| Navigation | `src/components/Navbar.js` |
| Likes | `src/components/LikeButton.js`, `supabase/migrations/0007_personal_best_likes.sql`, `supabase/migrations/0008_fish_year_catch_likes.sql` |
| Comments | `src/components/CommentThread.js` and its per-target adapters (`FishYearCatchComments.js`, `PersonalBestComments.js`, `TournamentEntryComments.js`) |
| Notifications | `src/components/NotificationBell.js`, `supabase/migrations/0010_notifications.sql` |
| Fish illustrations | `src/components/FishIllustration.js`, `src/App.css`, `src/assets/fish/` |
| Global responsive theme | `src/App.css`, `src/index.css` |
| Email template | `supabase/confirmation-email.html` |
| Deployment | `.github/workflows/deploy-site.yml`, `scripts/moveBuildToDocs.js` |
