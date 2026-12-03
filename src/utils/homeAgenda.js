import { MONTHS } from './catchDestinations';

// Home's "On your plate": what needs you right now, worked out from what the page already
// loads (for the admin, that includes sign-ups waiting to be let in). Each item is { key, title, detail, to } — or `action: 'log'` for the one that opens
// the Log a catch form instead of going somewhere. Pure, so the rules are tested without the
// page; `today` is a local YYYY-MM-DD.
const DAY_MS = 86400000;

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

function inDays(days) {
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

function daysLeftInMonth(today) {
  const [year, month] = today.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return last - Number(today.slice(8, 10));
}

export function homeAgenda({ today, userId, profile = {}, fishYear, myFishYearCatches = [], invites = [], trips = [], tournaments = [], myTournamentIds = [], waitingToJoin = 0, passwordWarning = false, photosOpen = false, liveChannelsOpen = false, backups = '', backupsSince = '' }) {
  const items = [];

  // The password that just signed them in is in breach dumps: ahead of everything else.
  if (passwordWarning) {
    items.push({ key: 'password', title: 'Change your password', detail: 'The one you signed in with has turned up in data breaches, so it\'s on the lists people try first.', to: '/profile/account#password' });
  }

  // Admin only (the count is 0 for everyone else): a sign-up sees nothing until it's approved.
  if (waitingToJoin > 0) {
    items.push({ key: 'members-waiting', title: waitingToJoin === 1 ? '1 person is waiting to join' : `${waitingToJoin} people are waiting to join`, detail: 'They can\'t see anything until you let them in.', to: '/admin' });
  }

  // Admin only: until the switch on the admin page is flipped, a stored photo opens for
  // anyone holding its address, and the addresses from before the storage fix are out there.
  if (photosOpen) {
    items.push({ key: 'photos-open', title: 'Photos still open by address', detail: 'Make them private on the admin page once the crew has had a day or two on this version.', to: '/admin' });
  }

  // Admin only: the app joins its live channels members-only, but the project accepts open
  // ones (which anyone with the site's public key can join) until that is turned off in
  // Supabase. Shown only when a check on this device found exactly that.
  // Admin only: nothing keeps a copy of the club's records until a backup key is made, and
  // a nightly job that stops says nothing by itself. `backups` is backupConcern()'s word.
  if (backups === 'no-key') {
    items.push({ key: 'backups-off', title: 'Nothing is backing up the club\'s records', detail: 'One key, made on the admin page, starts a nightly backup. It takes a minute.', to: '/admin#backups' });
  } else if (backups === 'stale' || backups === 'never') {
    items.push({ key: 'backups-stopped', title: backupsSince ? `No backup since ${backupsSince}` : 'The nightly backup isn\'t running', detail: 'The admin page says where to look.', to: '/admin#backups' });
  }

  if (liveChannelsOpen) {
    items.push({ key: 'live-channels-open', title: 'Live channels still open to outsiders', detail: 'One setting in Supabase closes them. The admin page has the steps, once the crew has had a day or two on this version.', to: '/admin#live-channels' });
  }

  const month = MONTHS[Number(today.slice(5, 7)) - 1];
  if (today.startsWith(`${fishYear}-`) && !myFishYearCatches.some((row) => row.month === month)) {
    const left = daysLeftInMonth(today);
    items.push({ key: 'fish-year', title: `No fish logged for ${month} yet`, detail: left === 0 ? 'Last day of the month for Fish Year.' : `${left} day${left === 1 ? '' : 's'} left to keep your Fish Year going.`, action: 'log' });
  }

  for (const invite of invites) {
    items.push({ key: `invite-${invite.id}`, title: `${invite.inviterName || 'Someone'} shared a waypoint map`, detail: `${invite.map_name || 'A map'} is waiting on your yes.`, to: '/waypoints' });
  }

  const mine = (trip) => (trip.attendees || []).some((attendee) => attendee.user_id === userId);
  for (const trip of trips.filter((candidate) => mine(candidate) && candidate.ends_on >= today).slice(0, 2)) {
    const started = trip.starts_on <= today;
    items.push({ key: `trip-${trip.id}`, title: started ? `${trip.name} is on` : `${trip.name} ${inDays(daysBetween(today, trip.starts_on))}`, detail: started ? 'Log what you catch so it makes the recap.' : [trip.location, 'check the packing list and who\'s in'].filter(Boolean).join(' · '), to: `/trips/${trip.id}` });
  }
  // Trips you haven't joined whose RSVP closes within the week.
  for (const trip of trips.filter((candidate) => !mine(candidate) && candidate.created_by !== userId && candidate.rsvp_by && candidate.rsvp_by >= today && daysBetween(today, candidate.rsvp_by) <= 7)) {
    const closes = daysBetween(today, trip.rsvp_by);
    items.push({ key: `rsvp-${trip.id}`, title: `RSVP for ${trip.name} ${closes === 0 ? 'closes today' : `closes ${inDays(closes)}`}`, detail: trip.location || 'Decide if you\'re in.', to: `/trips/${trip.id}` });
  }

  for (const tournament of tournaments.filter((candidate) => candidate.starts_on <= today && today <= candidate.ends_on)) {
    const entered = myTournamentIds.includes(tournament.id);
    const ends = daysBetween(today, tournament.ends_on);
    items.push({ key: `tournament-${tournament.id}`, title: `${tournament.name} ends ${inDays(ends)}`, detail: entered ? 'You\'re on the board. Beat your own entry.' : 'You haven\'t entered yet.', to: `/tournaments/${tournament.id}` });
  }

  // The photo is on the card and the home water with the account's details: one row, pointing
  // at whichever is missing (the photo first, when both are).
  if (!profile.avatar_url) {
    items.push({ key: 'profile', title: 'Finish your profile', detail: profile.home_water ? 'Add a photo so the crew knows who they\'re up against.' : 'Add a photo and your home water so the crew knows who they\'re up against.', to: '/profile' });
  } else if (!profile.home_water) {
    items.push({ key: 'profile', title: 'Finish your profile', detail: 'Add your home water, and Home will say what it is doing there.', to: '/profile/account' });
  }

  return items;
}
