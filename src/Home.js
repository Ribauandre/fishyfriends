import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import ActivityFeed from './components/ActivityFeed';
import FishingConditions from './components/FishingConditions';
import FishIllustration, { HERO_SPECIES } from './components/FishIllustration';
import { FISH_YEAR } from './constants';
import { licenseStatus } from './utils/licenseStatus';
import { homeAgenda } from './utils/homeAgenda';
import { backupConcern, backupDay } from './utils/backupStatus';
import { localToday } from './components/TripFormModal';
import LogCatchModal from './components/LogCatchModal';
import { catchAt, useCatchEvents } from './utils/catchEvents';
import YearOfFishBanner from './components/YearOfFishBanner';

function randomHeroSpecies() {
  return HERO_SPECIES[Math.floor(Math.random() * HERO_SPECIES.length)];
}

// The feed scrolls now instead of being cut down to a handful of rows, so it can hold a
// much longer scrollback than it needs to show at once.
const ACTIVITY_LIMIT = 30;

// Combines the initial fetch with anything that's arrived live since, deduping by
// kind+id (a Map naturally overwrites on a repeat key) so it doesn't matter which of the
// two resolves first — re-sorting and re-trimming after every merge keeps the feed at its
// usual newest-ACTIVITY_LIMIT length even as live items land on top.
function mergeActivity(existing, incoming) {
  const byKey = new Map(existing.map((item) => [`${item.kind}-${item.id}`, item]));
  for (const item of incoming) byKey.set(`${item.kind}-${item.id}`, item);
  return [...byKey.values()].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, ACTIVITY_LIMIT);
}

// Splits the headline into per-letter spans so the impact shake can stagger across them left
// to right instead of moving the whole line as one block. Words stay glued together (via
// .shake-word) so lines still wrap at spaces, not mid-word. The visible spans are decorative
// (aria-hidden); the real h1 text comes from aria-label so screen readers hear one sentence.
function ShakyHeadline({ text }) {
  let letterIndex = 0;
  // eslint-disable-next-line jsx-a11y/heading-has-content
  return <h1 aria-label={text}><span aria-hidden="true">{text.split(' ').map((word, wordIndex) => <React.Fragment key={wordIndex}>{wordIndex > 0 ? ' ' : ''}<span className="shake-word">{word.split('').map((letter) => {
    const delay = (0.27 + letterIndex * 0.012).toFixed(3);
    letterIndex += 1;
    return <span className="shake-letter" key={letterIndex} style={{ animationDelay: `${delay}s` }}>{letter}</span>;
  })}</span></React.Fragment>)}</span></h1>;
}

// (`today` is the viewer's own date: a test, or a screenshot, says which day it is.)
export default function Home({ today = localToday() }) {
  const { user, profile, listRecentActivity, subscribeToActivity, listFishYearCatches, listFishingLicenses, listMyWaypointInvites, listTrips, listTournaments, listTournamentEntries, isAdmin, listClubAccounts, getPhotoPrivacy, checkLiveChannels, getBackupStatus, passwordWarning } = useAuth();
  const name = profile.display_name?.split(' ')[0] || 'angler';
  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [fishYearCatches, setFishYearCatches] = useState([]);
  const [licenseAlerts, setLicenseAlerts] = useState([]);
  const [invites, setInvites] = useState([]);
  const [trips, setTrips] = useState([]);
  const [tournaments, setTournaments] = useState([]);
  const [myTournamentIds, setMyTournamentIds] = useState([]);
  const [waitingToJoin, setWaitingToJoin] = useState(0);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [liveChannelsOpen, setLiveChannelsOpen] = useState(false);
  const [backupStatus, setBackupStatus] = useState(null);
  const [logging, setLogging] = useState(false);
  // Picked once per visit (not per render) so it doesn't reshuffle on every state update —
  // just varies from one trip to the dashboard to the next.
  const [heroSpecies] = useState(randomHeroSpecies);

  useEffect(() => {
    let active = true;
    listRecentActivity(ACTIVITY_LIMIT).then((data) => { if (active) { setActivity((previous) => mergeActivity(previous, data)); setActivityLoading(false); } });
    listFishYearCatches(FISH_YEAR).then((data) => { if (active) setFishYearCatches(data); });
    // A license reminder needs to reach the crew's landing page, not just wait for someone to
    // open Profile — this is the one place everyone signs in to first.
    listFishingLicenses().then((data) => {
      if (!active) return;
      setLicenseAlerts(data.map((license) => ({ license, ...licenseStatus(license.expires_at) })).filter((entry) => entry.status !== 'valid'));
    });
    listMyWaypointInvites().then((data) => { if (active) setInvites(data || []); });
    listTrips().then((data) => { if (active) setTrips(data || []); });
    // The admin lets each new sign-up in, so someone waiting is on the admin's plate.
    if (isAdmin && listClubAccounts) listClubAccounts().then((accounts) => { if (active) setWaitingToJoin((accounts || []).filter((account) => account.status === 'pending').length); });
    // Only a definite "still open" is worth a line on the admin's list; "couldn't tell" is not.
    if (isAdmin && getPhotoPrivacy) getPhotoPrivacy().then((isPrivate) => { if (active) setPhotosOpen(isPrivate === false); });
    // Likewise the live channels: a line only when members-only joins work AND open ones are
    // still accepted, which is the one state the admin can do something about. An answer from
    // the last day on this device will do; asking afresh means joining two channels.
    if (isAdmin && checkLiveChannels) checkLiveChannels({ fresh: false }).then((answer) => { if (active) setLiveChannelsOpen(answer?.verdict === 'open'); });
    // And the backups: no key yet, or a nightly job that has stopped, is the admin's to fix.
    if (isAdmin && getBackupStatus) getBackupStatus().then((answer) => { if (active) setBackupStatus(answer); });
    listTournaments().then(async (data) => {
      if (!active) return;
      setTournaments(data || []);
      // Only the running ones matter here, and there are rarely more than a couple.
      const running = (data || []).filter((tournament) => tournament.starts_on <= today && today <= tournament.ends_on);
      const boards = await Promise.all(running.map((tournament) => listTournamentEntries(tournament.id)));
      if (active) setMyTournamentIds(running.filter((tournament, index) => (boards[index] || []).some((entry) => entry.user_id === user?.id)).map((tournament) => tournament.id));
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A fish logged while Home is open (the header's button is on every page) ticks its rows off
  // the list at once: this month's Fish Year fish, a tournament not yet entered. One taken back
  // with Undo puts them back: the tournament's board is read again, since an earlier entry may stand.
  useCatchEvents({
    onLogged: (results) => {
      const fish = catchAt(results, 'fishYear')?.result.catchEntry;
      if (fish) setFishYearCatches((previous) => (previous.some((row) => row.id === fish.id) ? previous : [...previous, fish]));
      const entered = results.filter((entry) => entry.key.startsWith('tournament:')).map((entry) => entry.key.slice('tournament:'.length));
      if (entered.length) setMyTournamentIds((previous) => [...new Set([...previous, ...entered])]);
    },
    onUndone: (results) => {
      const fish = catchAt(results, 'fishYear')?.result.catchEntry;
      if (fish) setFishYearCatches((previous) => previous.filter((row) => row.id !== fish.id));
      for (const id of results.filter((entry) => entry.key.startsWith('tournament:')).map((entry) => entry.key.slice('tournament:'.length))) {
        Promise.resolve(listTournamentEntries(id)).then((board) => {
          const stillIn = (board || []).some((entry) => entry.user_id === user?.id);
          setMyTournamentIds((previous) => (stillIn ? [...new Set([...previous, id])] : previous.filter((one) => one !== id)));
        }).catch(() => {});
      }
    },
  });

  const agenda = homeAgenda({ today, userId: user?.id, profile, fishYear: FISH_YEAR, myFishYearCatches: fishYearCatches.filter((row) => row.user_id === user?.id), invites, trips, tournaments, myTournamentIds, waitingToJoin, passwordWarning, photosOpen, liveChannelsOpen, backups: backupStatus ? backupConcern(backupStatus) : '', backupsSince: backupDay(backupStatus?.lastRun?.finishedAt) });
  const dateLabel = new Date(`${today}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();

  // Live-updates the feed the moment someone posts, via the same merge the initial fetch
  // above uses — so a catch that streams in before that fetch resolves isn't lost when it
  // finally does.
  useEffect(() => {
    const unsubscribe = subscribeToActivity((item) => setActivity((previous) => mergeActivity(previous, [item])));
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <main className="content-shell home-page">{licenseAlerts.length > 0 && <Link to="/profile#licenses" className="license-reminder-banner">
    <span className="license-reminder-icon" aria-hidden="true">⚠</span>
    <p>{licenseAlerts.map((entry, index) => <React.Fragment key={entry.license.id}>{index > 0 ? ', ' : ''}<strong>{entry.license.state}</strong> license {entry.status === 'expired' ? 'has expired' : entry.label.toLowerCase()}</React.Fragment>)}</p>
    <span className="license-reminder-go">Manage licenses →</span>
  </Link>}<section className="welcome-banner"><div><span className="eyebrow">DOCK REPORT · {dateLabel}</span><ShakyHeadline text={`Look who dragged themselves in, ${name}.`} /><Link className="text-link" to="/fish-year">See the board →</Link></div><div className="fishing-scene" aria-hidden="true"><FishIllustration species={heroSpecies} className="hero-sticker" /></div></section><section className="table-card home-agenda"><div className="section-heading"><div><span className="eyebrow">ON YOUR PLATE</span><h2>What needs you</h2></div></div>{agenda.length === 0 ? <p className="month-empty">You're all caught up. Go fishing.</p> : <ul className="home-agenda-list">{agenda.map((item) => <li key={item.key}>{item.action === 'log' ? <button type="button" className="home-agenda-item" onClick={() => setLogging(true)}><strong>{item.title}</strong><span>{item.detail}</span><em aria-hidden="true">＋</em></button> : <Link className="home-agenda-item" to={item.to}><strong>{item.title}</strong><span>{item.detail}</span><em aria-hidden="true">→</em></Link>}</li>)}</ul>}</section><YearOfFishBanner today={today} userId={user?.id} isAdmin={isAdmin} /><FishingConditions /><ActivityFeed activity={activity} loading={activityLoading} />{logging && <LogCatchModal onClose={() => setLogging(false)} />}</main>;
}
