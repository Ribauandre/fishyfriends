# User flows: what people come to do, and the way through it

Every goal a visitor, a member or the admin has on the site, written as a use case: who is doing it, where it starts, the steps, where it ends, and what else leads there. It describes the site as it is. Read it before moving a page, a button or a section, so a change to one flow doesn't quietly break the next one; and change it in the same commit when a flow changes.

It was written in December 2026 from the code and from walking the built site at phone size (393 px wide). "Screens down" is how far a control sits from the top of its page at that size, in screenfuls, measured with a stand-in club that has something in every section.

## The frame every flow runs in

- **Five tabs** (`utils/navSections.js`), each one question: Home; Compete, who is ahead (Fish Year, Tournaments, Crew); Plan, what we are doing together (Trips, Waypoints); Water, whether it is worth going (Forecast, Gauges); Game. A section with more than one page shows sub-tabs, and its tab reopens whichever of its pages was open last.
- **Three things on every page** (the header; on a phone the game hides it): **Log a catch**, the **bell**, and the **avatar**, which opens Profile. Profile is two pages with sub-tabs of its own: **You** (your card, licenses, personal bests, Fish Bingo) and **Account** (details, getting paid back, passkeys, password, report a bug).
- **Two inboxes.** The bell is *what happened to you* (a like, a comment, someone joined your trip, a trip expense, a map invitation; for the admin, somebody waiting to join), and each row opens the thing it is about. Home's "On your plate" is *what needs you* (this month's fish, an invitation, a trip coming up, an RSVP closing, a running tournament, an unfinished profile; for the admin, the club's chores), and each row opens where it gets done.
- **A page asked for while signed out is kept**: sign in and you land on it (`utils/returnTo.js`).
- **Links to one post** open its page with the post scrolled to and flashing: `/fish-year?catch=`, `/anglers?best=` (anyone's personal best), `/profile?best=` (your own, from a notification), `/tournaments/:id?entry=`, each with `&comment=` for one comment.

## Getting in

### 1. Join the club
- **Who:** someone the club invited. **Starts:** the sign-in page (`/account`), "New around here? Join up".
- **Steps:** display name, email, password (ten characters, checked against known breaches) → "Check your inbox" → the link in the email opens the site → the waiting room ("You're on the list") → the admin lets them in (use case 29) → the waiting room opens by itself (it asks again on a timer) → the first-run tour (use case 4) → Home.
- **Ends:** a member, on Home. Turned down, the waiting room says so and offers only Sign out.

### 2. Sign in
- **Starts:** `/account`. **Steps:** email and password → "Enter the club"; or, where the club has passkeys on, "Sign in with a passkey" (Face ID, Touch ID, screen lock).
- **Ends:** the page that was asked for, else Home.

### 3. Get back in after forgetting the password
- **Starts:** `/account` → "Forgot your password?"; or Profile → Account → Password & devices → "Email me a reset link" (signed in on that device).
- **Steps:** email → the link in the email → the site asks for a new password before showing anything else → Home.

### 4. Take the first-run tour
- **Who:** a member on their first visit (once per person, not per device). **Starts:** by itself.
- **Steps:** eleven cards, each spotlighting the real thing on its own page: welcome, Fish Year, Log a catch, Tournaments, Crew, Trips, Waypoints, the forecast (with a word on Gauges beside it), the game (its tab: on a phone the game is the whole screen), the bell (likes, comments, a trip joined or an expense added, a map invitation), Profile. Skippable at any card.
- **Kept true by a test:** a step in every section of the nav, and every element it points at still in the app (`AppTour.test.js`).

### 5. Install the app, and take an update
- **Steps:** Share → Add to Home Screen (iPhone), or Install app (Android, desktop): README, "Install it on your phone". Sign in once inside the installed app.
- **Updates:** a banner, "A new version of Fishy Friends is ready", with Refresh.

### 6. Sign out
- **Starts:** the avatar → Profile → Sign out (top card). Everywhere at once: Profile → Account → Password & devices → "Sign out everywhere" (a second tap confirms).

## Catches: the core loop

### 7. Log a fish
- **Starts:** "Log a catch" in the header, from any page; also Home's "No fish logged for December yet". Both open the one form (`components/LogCatchModal.js`) with Fish Year ticked; a personal best, a tournament or a trip is ticked in it. The pages themselves have no log button of their own (Andre, December 2026: one "Log a catch", the header's; Fish Year's, Profile's "Log a personal best", a tournament's "Log an entry" and a trip's "Log a fish" were removed).
- **Steps:** photo (optional; its date fills in the date, and if it says where it was taken the form shows that on a map as the "spot caught", exact or only the rough area (a circle a mile around), shared or private or left off; a photo with no location, as an iPhone sends them, offers "Use where I am now" (the phone's own location, after the browser asks permission, opened on the same map to be checked) or "Place the spot on a map" instead, and looks up the weather there) → date → species (a list, or typed) → length and weight (optional, except the unit a ticked tournament is measured in) → "Where it counts": Fish Year, Personal best, each tournament running on that date, each trip you are on over that date → "Make it official" → a list of where it went → Done, or **Undo**.
- **Ends:** on the page it was opened from, with the fish on each board ticked, and on that page at once if it is one that shows catches (Home's list, the board, a tournament, a trip, your row on Crew, Fish Bingo): no reload. A place that failed stays ticked for a retry.
- **Undo** takes back what was just written and returns to the form, still filled in and ticked, to be put right and made official again. A personal best that replaced an older one stays (the old one can't be brought back), and the form says so.
- **Note:** one fish becomes one row per place, tied together by one id (see use case 10).

### 8. See what the crew has been catching
- **Latest:** Home → "What's been happening" (1.5 screens down), newest first, live. A row opens the post.
- **This month, everyone:** Compete → Fish Year → "Who's actually fishing" (1.4 screens down) → the month it is, open and first: the board runs from this month back to January, with the months still to come after.
- **One angler's biggest:** Compete → Crew → tap the angler (use case 13).
- **A tournament or a trip:** its own page (use cases 14 and 20).

### 9. React to a catch
- **Like:** the heart on any post. **Comment:** "Comments" under it → type → Post; your own comment has a delete.
- **Share:** the ⋯ on a post → Share → the phone's share sheet, or the link is copied. The link opens that post (see "Links to one post").
- **Being told:** the bell → the row → the post, scrolled to, with the comment open.

### 10. Take a catch back
- **Starts:** the ⋯ on your own post → Delete. A trip catch and a license have a ×. Just logged it: Undo, on the screen that says where it went (use case 7).
- **A fish that counts in several places** (Fish Year, a personal best, a tournament, a trip): deleting it from any one asks "It counts in other places too", names them, and offers "Delete it everywhere" or "Only from" this one. Deleting a catch deletes its photo, its spot and its weather.
- **Not covered:** a fish logged before this was built (December 2026) is still deleted in each place separately; and a trip's organiser taking down someone else's catch takes down only that one.

### 11. See, hide or remove where a fish was caught
- **Starts:** the "Spot caught" label on a post (marked "Rough" when it is only the area) → a sheet with a map: a pin, or for a rough spot a circle a mile around.
- **Your own:** "Keep this spot private" (it changes every catch of yours from that place), or "Take the spot off". Somebody else's private spot never reaches you at all. The weather label beside it opens what was logged that day.

## Compete

### 12. Keep your Fish Year going
- **Starts:** Compete (Fish Year is its first page).
- **Steps:** the month grid shows which of the twelve you have; the line under it says months caught, catches, top species, with Share; the streak is the badge over the grid. A missing month is filled by logging a fish dated in it (use case 7).
- **Nudge:** Home's "No fish logged for … yet", with the days left.

### 13. Personal bests, Fish Bingo, and looking an angler up
- **Your own:** the avatar → Profile → "Personal bests", under the card and the licenses: one per species, each with likes, comments and a ⋯. A new one is logged with the header's Log a catch, ticking "Personal best".
- **Fish Bingo** (the species checklist, fed by personal bests and Fish Year catches): the last thing on Profile's "You" page, folded under its heading; Fish Year's "Species checklist" button opens it.
- **Everyone's:** Compete → Crew → search by name, water or species → tap an angler → their personal bests. Your own row is there too, and "Your personal bests" goes to Profile.
- **Two homes:** your bests are on Profile and on your row in Crew; a shared link opens the Crew copy, a notification the Profile one.

### 14. Run or enter a tournament
- **Start one:** Compete → Tournaments → "Start a tournament" → name, rules, inches or pounds, start and end → its page.
- **Enter:** the header's Log a catch, from any page, ticking the tournament (offered while the catch date is inside its dates). The size it is measured in is required.
- **Follow:** its page → "Current standings", biggest first; tap a row for the photo, likes and comments. Home lists every running tournament, entered or not, with the days left.
- **End:** it moves to Archive by itself. Its starter can delete it (a second tap confirms).

### 15. Watch your Year of Fish
- **When:** December (the year so far) and January (the year just ended); the rest of the year there is no way in and its address goes Home.
- **Starts:** Home's banner, under the to-do list. **Steps:** a slide at a time (tap, swipe or arrow keys) → the last is a card to share. Closing goes back to where it was opened.

## Plan

### 16. Plan a trip and get people on it
- **Starts:** Plan (Trips is its first page) → "Plan a trip" → name, where, dates, target species, where you're staying and its link, spots, RSVP-by, notes → the trip's page.
- **Tell the crew:** "Share with the crew" (the share sheet, with the details written out). Whoever joins shows up in your bell.
- **Change it:** "Edit trip", or "Delete this trip" at the bottom (the organiser only).

### 17. Say you're in, or out
- **Starts:** the trip's page (from Trips, a shared link, Home's "RSVP closes…" row, or the bell).
- **Steps:** "I'm in" (or "Join the waitlist" when it is full; the next in line moves up when someone drops) / "I can't make it".
- **After:** Home lists the trip as it comes up and while it is on.

### 18. Split the costs and settle up
- **Starts:** the trip's page → "Money" in the links under its title, which already says "You owe $244.00", "You're owed…" or "You're square" → "Expenses" (people on the trip only). The bell's "… added a trip expense" opens the trip here.
- **Steps:** what it was for, the amount → "I paid this" → the summary shows the total, each share and what you owe → "Settle up" (2.1 screens down) names who pays whom → a Pay button for Venmo, Zelle or Apple Cash where the person owed has set one up → "Mark paid". "Show the math" opens each person's sums.
- **Set-up it depends on:** Profile → Account → "Getting paid back". The trip page links there when you are owed and have nothing set.

### 19. Sort out who brings what
- **Starts:** the trip's page → "Packing" under its title ("1 unclaimed", "All covered") → "Packing list". **Steps:** type an item → Add; "I'll bring it" / "Never mind".

### 20. Log and look back at a trip's fish
- **Starts:** the trip's page → "Catches" under its title ("2 logged") → "Trip catches"; a fish is logged with the header's Log a catch, ticking the trip (offered to those on it, for a catch date inside its dates).
- **Ends:** a card per fish; from four fish on, "Most fish" and "Biggest of each" over them.

### 21. Keep a private map of spots
- **Starts:** Plan → Waypoints → "Create a map" → name, description → the map.
- **Add pins:** "Add a waypoint" → tap the map → name it; "Import file" (GPX or KML, from Navionics or C-MAP); "Google My Maps" (paste a shared map's link).
- **Nobody else sees it** until invited and accepted.

### 22. Share a map, or accept one
- **Owner:** the map → "Collaborators" (1.8 screens down) → choose an angler → Invite; × removes someone.
- **Invited:** the bell, or Home's "… shared a waypoint map" → Plan → Waypoints → "Map invitations" → Accept (which opens the map) or Decline.
- **Leaving:** × on your own row. Deleting the map is the owner's.

### 23. Decide whether a river is worth the drive
- **Starts:** Water → Gauges: a sentence on how the rivers are running, then a row per river (level against normal, direction, flow, temperature).
- **Steps:** filter by level → tap a river → the read in a few words, how to fish it, and a chart (3 days; 7, 30, a year or a custom range against last year and normal). A river that is also on the forecast list has a line over the read with the week's best day there, which opens its forecast (use case 24).
- **The club's list:** "Add a gauge" → state, search → add; whoever added one, or the admin, can remove it.

### 24. Pick a day to fish this week
- **Starts:** Water (Forecast is its first page): the week in a sentence, the fish usually around, what the crew logged lately, the moon, then a row per place with seven bars. Also Home's line about your home water: the weather right now, opening this list; or, when your home water is one of the club's places, today's verdict there ("Good all day: light wind and dry"), opening that place.
- **Steps:** filter salt or fresh → tap a place → its best day, each day's wind, waves, rain and air, and for salt water the tides at a station near it (which one can be changed): their times and heights, and the day drawn as a curve to touch for the water at any moment.
- **The club's list:** "Add a place" → name, kind of water, a tap on the map or a town search; whoever added one, or the admin, can remove it.
- **Two lists of waters, tied where they meet:** a river can be on this list and on the gauges' list. Paired (when it is added, or afterwards by whoever added it or the admin: "The gauge on this river"), its forecast page says what its gauge reads now and opens that gauge, and the gauge's page says which day to go and opens the forecast. An unpaired river's page still points at the gauges list.

## You

### 25. Set up your profile
- **Starts:** the avatar → Profile. **Steps:** "Change photo" on the card; then Account → "How should we know you?": display name, home water, favorite species, about → Save.
- **What it feeds:** your name and photo beside everything you post; home water, typed freely (the field offers the club's fishing places), feeds Home's line: one of the club's places gets its verdict for today, anywhere else the weather right now. Home asks until there is a photo (its row opens the card) and a home water (its row opens Account).

### 26. Carry your license
- **Starts:** the avatar → Profile → "Fishing licenses", the first thing under the card → "Add a license": state, number, issued, expires, a photo or PDF.
- **At the dock:** the avatar → "Show to warden" (about a screen down on a phone; it was three and a half) → a full-screen card. "Renew" / "Update"; × deletes.
- **Reminder:** a bar across the top of Home from a month before it lapses, which opens this section.

### 27. Look after the account
All of it is Profile → Account.
- **Passkeys** (where the club has them on): Passkeys → type the password once → "Add a passkey"; rename or remove.
- **Password:** "Password & devices" (folded). A password found in a breach puts "Change your password" first on Home and opens the section.
- **Report a bug:** "Report a bug" (folded; the last thing on the page) → what happened → "Reel it in".

## The game

### 28. Play Cast & Catch
- **Starts:** the Game tab. One screen: the dock, the water, and the deck's controls.
- **A cast:** Cast → stop the meter → wait, twitch, mend or crank, by the lure tied on → set the hook → reel without snapping the line → the fish, its size and its points.
- **Around it,** each a panel over the game: Travel (the grounds; some cost points, some are earned), Shop (upgrades, the fly rod, Sal's quests, and "Real catches": your Fish Year fish cashed in for points), Outfit (colours, a pet, the dock), Almanac (every species by ground), Trophies (the weekly derby, club records, your biggest of each), Lures, Crew (who is on the water now; tap a friend to join their ground), Quests (Ray's weekly bounties and his quests).
- **Ties to the rest:** real Fish Year catches pay points here; your real personal bests hang in its trophy case; the game's numbers are a slide of the Year of Fish.

## The admin

All of it starts the same way: Profile → "Club admin" (shown to the admin only), or one of the admin's rows on Home's to-do list.

### 29. Let people in, and put people out
- **Steps:** "At the door" → "Let … in" or "Turn down". "The crew" → Remove (a second tap confirms) → "Let back in".
- **Told by:** the bell, "… is waiting to join", the moment a new sign-up has confirmed their email and opened the site (it opens the admin page, and leaves the bell once anybody decides); and Home's "… waiting to join" row, which stays until the door is empty.

### 30. Close the club's doors, once each
- **Steps:** "Make photos private"; turn off open live channels (a switch in Supabase, which the page checks for); "Check stored photos" for location data. Each is one line once it is done.

### 31. Keep backups
- **Steps:** "Make the backup key" → save it → "Start the backups". The page says when the last nightly copy was kept, and Home says when one hasn't been for three days. Restoring is a command-line job (README, "Backups").

### 32. Read bug reports
- **Steps:** the list at the bottom of the admin page.

## Where a thing can be found: a summary

| Looking for | It is on | Reached from |
|---|---|---|
| Log a fish | one form | the header (every page), and Home's to-do line for a missing month |
| Your personal bests | Profile (You); your row in Crew | the avatar; Compete → Crew |
| Fish Bingo | Profile (You) only | the avatar; Fish Year's button |
| Licenses | Profile (You) only, under the card | the avatar; Home's bar when one is lapsing |
| Payment details | Profile (Account) only | the avatar → Account; a trip, when you are owed |
| Your name, home water, password | Profile (Account) | the avatar → Account; Home's rows |
| A trip's money, packing and catches | the trip's one page | Plan → Trips → the trip, then the three links under its title (`#expenses`, `#packing`, `#catches`) |
| A river | Gauges; and Forecast, if also added there (each links the other once paired) | Water |
| The week's weather | Forecast | Water; Home's line |
| The admin page | `/admin` | Profile; Home's rows |
| Year of Fish | its own screen | Home, December and January |
