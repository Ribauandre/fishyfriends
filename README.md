# Fishy Friends

Fishy Friends is a private fishing club's clubhouse, built for a phone: a Fish Year monthly catch challenge, tournaments with leaderboards, personal bests and a species checklist, trips with shared costs and packing lists, waypoint maps, river gauges, a week's fishing forecast with tides and the moon, a fishing game, and the crew's likes, comments and notifications.

**Live site:** https://www.fishyfriends.club

This README is for people: how to install the app, what it does, who can see what, and what the club's owner sets up in Supabase and GitHub. If you are changing the code, start with `CLAUDE.md` (architecture, commands, testing, how a change is shipped), then the write-up in `guides/` for the feature you are touching.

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

## What is in the app

Everything but the sign-in page is for approved members. The nav has five sections:

| Section | Pages |
| --- | --- |
| **Home** (`/home`) | What is on your plate: this month's Fish Year fish, invitations, upcoming trips, running tournaments. Then the crew's recent catches, live. In December and January, the way into your Year of Fish (`/year-of-fish`). |
| **Compete** | **Fish Year** (`/fish-year`): a fish a month, the crew's board from this month back. **Tournaments** (`/tournaments`): anyone can start one; a leaderboard each. **Crew** (`/anglers`): the roster, with each angler's personal bests. |
| **Plan** | **Trips** (`/trips`): who is coming, costs and who owes whom, a packing list, the trip's catches. **Waypoints** (`/waypoints`): maps of spots, seen only by their owner and the anglers invited to them. |
| **Water** | **Forecast** (`/forecast`): which day to fish this week at each of the club's waters, with tides and the moon. **Gauges** (`/gauges`): how the club's trout rivers are running, from USGS. |
| **Game** (`/fishing-game`) | Cast & Catch, a fishing game with its own dock, shops and records. |

Your avatar opens **Profile**, which is two pages: **You** (`/profile`), with your card, your fishing licenses, your personal bests and the Fish Bingo species checklist; and **Account** (`/profile/account`), with your details, how to pay you back, passkeys, the password and bug reports. The header's **Log a catch** button is the one form for logging a fish, wherever it counts. The club's admin also has `/admin`: sign-ups waiting, photo privacy, live channels, backups and bug reports.

## How it is built

- React 19 on Create React App (`react-scripts` 5), React Router 6
- Supabase for sign-in, the database (Postgres) and photo storage, called straight from the browser with the project's public key: there is no server of our own
- Public services, asked from the browser: USGS (river gauges), Open-Meteo (forecast, and the weather on a catch), NOAA (tides)
- Hosted on GitHub Pages from the committed `docs/` directory, which a GitHub Actions workflow rebuilds on every push to the `deploy` branch

```text
src/                 The app: pages at the top, components/, utils/, context/AuthContext.js (every read and write)
supabase/migrations/ The database, as ordered SQL files the deploy applies
supabase/security/   The access rules played against on a scratch Postgres (attack-tests.mjs)
supabase/backup/     The nightly backup: export, encryption, restore, and a drill that proves the way back
guides/              One write-up per larger feature, and the security model
scripts/             Build helpers and the game's art pipeline
art/                 Source art the pipeline reads (what the app draws is in src/assets/)
docs/                Generated by the deploy. Never edit by hand
.github/workflows/   deploy-site.yml (build and publish), backup.yml (nightly), keep-db-active.yml (weekly)
```

## Who can see what

Fishy Friends is a private club, and the database is what makes it one (migrations `0041` to `0047`, after the security audit of November 2026):

- **Signed out, nothing.** The public key that ships in the bundle can read no table, list no bucket and call one function: `club_stats()`, the three counts on the sign-in page.
- **An account is not a membership.** Anyone can sign up, but a new account sees only its own profile and a waiting screen until the admin approves it on the admin page (`/admin`, linked from the admin's Profile). `public.club_members` holds who is in; every policy asks `public.is_member()`.
- **Members** see the crew's catches, bests, tournaments, trips and roster. Money and packing lists are for people on that trip; Zelle / Apple Cash details for people you share a trip with; waypoint maps for their owner and anglers who accepted an invitation; licenses and their files for their owner alone.
- **Photos** are uploaded into the member's own folder and can only be replaced or deleted by them. The app shows every photo through a signed link that only a member can ask for and that runs out after a week, not through the address stored in the database. While the photo buckets are public in Supabase's sense, that stored address still opens for anyone holding it; the admin page has the switch that makes the buckets private, after which only the signed links work. Deleting a catch deletes its photo. The license bucket has always been private.
- **Photo metadata** (where a photo was taken, on what, when) is removed in the browser before upload. The admin page can strip it from photos stored before that.
- **Spot caught.** If a catch's photo says where it was taken, the Log a catch form shows that place on a map before anything is posted and offers it as the catch's "spot caught": shared with the crew unless the poster ticks "Keep this spot private", or left off altogether. A photo with no location (an iPhone takes it off) offers to use where the phone is now (the browser asks permission first, and the map opens there to be checked) or to place the spot on a map by hand instead, and a spot read off a photo can be moved the same way. Ticking "Only show the rough area" instead posts a circle a mile around, snapped to a grid on the phone before it is sent, so the exact spot is never saved at all. A private spot is sent to its poster's account and to no other, the admin's included, and that is the database's rule (`catch_spots`, migration `0050`), not the app's. (Like every row the club keeps, it is still in the database for whoever owns the Supabase project, and in the sealed nightly backup.) The poster can make it private, share it or take it off later from the catch. The stored photo itself still carries no location.
- **The weather on a catch.** A photo that says where it was taken also gets the weather there on the catch's date (at the photo's hour, or for the whole day if the date was changed), shown in the form before anything is posted and kept beside the catch unless the poster leaves it off. It is looked up from Open-Meteo, which is told a position rounded to about a kilometre and a date, and nothing about the member. What is kept (`catch_weather`, migration `0052`) is the weather alone, with nothing that says where, so the whole club sees it even when the spot is private.
- **Names can't be borrowed.** The name and photo shown beside a catch, a comment, an expense or a notification are written by the database from the poster's own profile, whatever the request claimed.
- **Passwords** have to be ten characters, not built from your name or email, and not one that appears in known data breaches (checked without the password leaving the browser: five characters of its hash go to Have I Been Pwned's range lookup). A forgotten one is reset by an emailed link; changing one signs the account out everywhere else, and Profile has a "sign out everywhere".
- **Passkeys** (optional, off until the owner switches them on: see "Passkeys" under Setting up Supabase) let a member sign in with Face ID, Touch ID, a fingerprint or a screen lock instead of the password. The passkey stays on the member's device or in their password manager; Supabase keeps its public half and the club never sees a face or a fingerprint. One is added from Profile, after the current password has been typed once, and the password always goes on working. A passkey is not ended by changing the password or by "sign out everywhere", so Profile lists them with when each was added and last used, and says to remove any that isn't recognised.
- **Live updates are for members.** The two live channels (who is on the dock in the game, and "just posted" on Home) are joined as members-only channels, and the database decides who may join. One step is the owner's and can't be done from code: until **"Allow public access to channels"** is turned off in the Supabase dashboard (Realtime, then Settings), the project also accepts open channels, which anyone holding the public key can join. The admin page ("Who can listen in live") tries both kinds from your device and says when it is safe to turn that off.
- **One account can only add so much in a day.** The database counts what each account adds to each table and how many files it stores, and refuses past limits set far above normal use, so a runaway script or a stolen session can't fill the free plan.
- **Nothing on a page calls a third party** to draw it: fonts are served from the site. The outside hosts the app can reach at all are listed in the Content-Security-Policy in `public/index.html`.

`supabase/security/attack-tests.mjs` plays each of those people against the real policies on a scratch Postgres; run it after touching a policy or a grant (see its header). The deploy itself re-checks the live database after every migration run and stops if it is more open than this.

## Running it locally

```bash
npm ci
cp .env.example .env.local    # then fill in the project URL and the publishable key
npm start                     # http://localhost:3000
```

The tests need no credentials (everything is tested against mocks):

```bash
CI=true npx react-scripts test --watchAll=false
```

`.env.local` takes two values, the same two the live site is built with:

```bash
REACT_APP_SUPABASE_URL=https://your-project.supabase.co
REACT_APP_SUPABASE_PUBLISHABLE_DEFAULT_KEY=your-publishable-key
```

Only the publishable (anon) key ever goes here. A key beginning `sb_secret_`, a service-role key, or any other private key must never be in a browser variable: Create React App compiles these values into JavaScript every visitor downloads. Signed in locally, you are using the **live** database, the same as the site.

## Deploying

Pushing to the `deploy` branch is the deploy: `.github/workflows/deploy-site.yml` installs, checks the key is a public one (`scripts/checkSupabaseKey.mjs`), applies any new database migration, builds, replaces `docs/` and commits it. The steps a contributor follows before that push (branch, test, ask, merge, verify) are in `CLAUDE.md`, "Deployment and the `deploy` branch workflow".

The workflow needs these in the repository's Actions settings (Settings -> Secrets and variables -> Actions):

- `REACT_APP_SUPABASE_URL` and `REACT_APP_SUPABASE_PUBLISHABLE_DEFAULT_KEY`, as Variables or Secrets. For the key a Variable wins over a Secret of the same name, so an outdated Secret can't override it.
- `SUPABASE_DB_URL`, a Secret: the Postgres connection string the migrations and the nightly backup connect with. Get it from the Supabase dashboard (Project Settings -> Database -> Connection string -> URI) with **Session pooler** selected and the database password filled in. Use the session pooler, not the direct connection: GitHub's runners have no IPv6, and the direct connection is IPv6-only, so it times out; and unlike the transaction pooler it keeps one session per connection, which the per-file transactions rely on. Without this secret the deploy warns and skips the migrations.

If GitHub's Push Protection ever blocks a generated bundle, do not bypass it: replace the value with the publishable key and rotate the secret that was exposed.

Two more workflows run on a schedule: `keep-db-active.yml` (a small weekly query, so the free Supabase project isn't paused for inactivity; it fails visibly if the query is refused) and `backup.yml` (below). GitHub turns scheduled workflows off after 60 days without a commit to the repository; the Actions tab has the button to turn them back on.

## Setting up Supabase

### A new project

Run the migrations against it (`DATABASE_URL=postgresql://... node supabase/run-migrations.mjs`): they are the whole schema, and the runner checks the result is no more open than the app expects. A new project has no admin to approve the first sign-up; the note in `supabase/schema.sql` has the one statement that makes the first account the admin.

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

## Backups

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
