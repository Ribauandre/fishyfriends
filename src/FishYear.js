import React, { useEffect, useState } from 'react';
import Participants from './components/Participants.tsx';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import LogCatchModal from './components/LogCatchModal';
import { useFishRemoval } from './components/FishRemoval';
import { catchAt, useCatchEvents } from './utils/catchEvents';
import { FISH_YEAR } from './constants';
import { MONTHS } from './utils/catchDestinations';
import { bestStreak, currentStreak } from './utils/fishYearStreak';
import { OUT_ARROW } from './utils/glyphs';
import { applySpotChange } from './utils/catchSpots';
import { localToday } from './components/TripFormModal';

const yearMonths = MONTHS;

// The rest of the angler's own season, said once under their month grid beside the months
// they've caught: how many fish, which species most, and a way to share it. Not shown until
// they've logged something, so a brand-new angler doesn't see a line of dashes. (The streak
// is the badge over the grid, and goes into what is shared.)
function SeasonLine({ catches, userId, monthsCaught, longestStreak }) {
  const [shared, setShared] = useState(false);
  const myCatches = catches.filter((entry) => entry.user_id === userId);
  const totalCatches = myCatches.length;
  const topSpecies = (() => {
    if (!myCatches.length) return '';
    const counts = {};
    myCatches.forEach((entry) => { counts[entry.species] = (counts[entry.species] || 0) + 1; });
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  })();

  async function handleShare() {
    const text = `My ${FISH_YEAR} Fish Year recap: ${monthsCaught}/12 months, ${totalCatches} catch${totalCatches === 1 ? '' : 'es'}${topSpecies ? `, mostly ${topSpecies}` : ''}${longestStreak >= 2 ? `, ${longestStreak}-month streak` : ''}.`;
    const shareData = { title: `${FISH_YEAR} Fish Year recap`, text, url: `${window.location.origin}/fish-year` };
    if (navigator.share) {
      try { await navigator.share(shareData); } catch { /* share sheet cancelled */ }
      return;
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(`${text} ${shareData.url}`);
      setShared(true);
      setTimeout(() => setShared(false), 1800);
    }
  }

  if (!totalCatches) return null;

  return <div className="year-board-season">
    <span><strong>{totalCatches}</strong> {totalCatches === 1 ? 'catch' : 'catches'}{topSpecies && <> · top species <strong>{topSpecies}</strong></>}</span>
    <button className="button button-quiet" type="button" onClick={handleShare}>{shared ? 'Copied!' : 'Share'} <span>{OUT_ARROW}</span></button>
  </div>;
}

// (`today` is the viewer's own date, YYYY-MM-DD: a test, or a screenshot, says which day it is.)
export default function FishYear({ today = localToday() }) {
  const { user, listFishYearCatches, deleteFishYearCatch } = useAuth();
  const [searchParams] = useSearchParams();
  const highlightCatchId = searchParams.get('catch');
  const highlightCommentId = searchParams.get('comment');
  const [showForm, setShowForm] = useState(false);
  const [catches, setCatches] = useState([]);
  const [loading, setLoading] = useState(true);
  // The month a catch was just logged to from this page: the board opens it, so the fish is seen to have landed.
  const [loggedMonth, setLoggedMonth] = useState(-1);
  useEffect(() => {
    let active = true;
    listFishYearCatches(FISH_YEAR, { spots: true }).then((data) => { if (active) { setCatches(data); setLoading(false); } });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const caughtMonths = Array.from(new Set(catches.filter((c) => c.user_id === user?.id).map((c) => c.month)));
  const caughtMonthIndexes = caughtMonths.map((month) => yearMonths.indexOf(month));
  const referenceMonthIndex = Number(today.slice(0, 4)) === FISH_YEAR ? Number(today.slice(5, 7)) - 1 : 11;
  const streak = currentStreak(caughtMonthIndexes, referenceMonthIndex);
  const longestStreak = bestStreak(caughtMonthIndexes);
  const anglers = new Set(catches.map((entry) => entry.user_id)).size;

  // A fish logged while this page is open, by its own button or the header's, goes straight on
  // the board, with its month open and its angler's fold open on it; one taken back with Undo
  // comes straight off.
  const [loggedId, setLoggedId] = useState(null);
  useCatchEvents({
    onLogged: (results) => {
      const fish = catchAt(results, 'fishYear')?.result.catchEntry;
      if (!fish) return;
      setCatches((previous) => (previous.some((entry) => entry.id === fish.id) ? previous : [...previous, fish]));
      setLoggedMonth(yearMonths.indexOf(fish.month));
      setLoggedId(fish.id);
    },
    onUndone: (results) => {
      const fish = catchAt(results, 'fishYear')?.result.catchEntry;
      if (fish) setCatches((previous) => previous.filter((entry) => entry.id !== fish.id));
    },
  });

  // A catch that also counts somewhere else (a personal best, a tournament, a trip) asks about those first.
  const removal = useFishRemoval();
  function handleDeleteCatch(id) {
    return removal.remove({
      row: catches.find((entry) => entry.id === id), here: { kind: 'fishYear', label: 'Fish Year' },
      removeHere: async () => {
        const result = await deleteFishYearCatch(id);
        if (!result.error) setCatches((previous) => previous.filter((entry) => entry.id !== id));
        return result;
      },
    });
  }

  return <main className="content-shell challenge-page"><div className="page-intro challenge-intro"><div><span className="eyebrow">2026 · MONTHLY CHALLENGE</span><h1>Fish Year</h1><p>At least one fish, every month, or the crew never lets you forget it. No photo, it didn't happen.</p></div><div className="challenge-actions"><button className="button button-primary" type="button" onClick={() => setShowForm(true)}>Log a catch <span>＋</span></button><Link className="button button-quiet" to="/profile#fish-bingo">Species checklist <span>→</span></Link></div></div><section className="personal-year-board" data-tour="fish-year-card"><div className="section-heading"><div><span className="eyebrow">YOUR 2026</span><h2>Catch the whole year (or don't, we'll notice)</h2></div>{longestStreak >= 2 && <span className={streak === longestStreak ? 'status-badge' : 'status-badge status-badge-muted'}>{streak === longestStreak ? `${streak}-MONTH STREAK` : `BEST STREAK: ${longestStreak}`}</span>}</div><div className="year-month-grid">{yearMonths.map((month) => { const caught = caughtMonths.includes(month); return <div className={`year-month ${caught ? 'is-caught' : 'is-missing'}`} key={month}><span className="year-month-number">{String(yearMonths.indexOf(month) + 1).padStart(2, '0')}</span><strong>{month.slice(0, 3)}</strong><span className="year-month-status">{caught ? '✓ Caught' : '— Not caught'}</span></div>; })}</div><div className="year-board-footer"><div className="year-board-count"><strong>{caughtMonths.length} of 12 months caught</strong><span>{12 - caughtMonths.length} months left to redeem yourself</span></div><SeasonLine catches={catches} userId={user?.id} monthsCaught={caughtMonths.length} longestStreak={longestStreak} /></div></section><section className="table-card"><div className="section-heading"><div><span className="eyebrow">THE BOARD</span><h2>Who's actually fishing</h2></div>{anglers > 0 && <span className="status-badge status-badge-muted">{anglers} {anglers === 1 ? 'ANGLER' : 'ANGLERS'} IN</span>}</div>{loading ? <p className="month-empty">Loading the board...</p> : <Participants catches={catches} currentMonth={referenceMonthIndex} openMonths={[referenceMonthIndex, loggedMonth]} currentUserId={user?.id} onDelete={handleDeleteCatch} highlightId={highlightCatchId} highlightCommentId={highlightCommentId} openId={loggedId} onSpotChange={(change) => setCatches((previous) => applySpotChange(previous, change))} />}</section>{showForm && <LogCatchModal preset={{ fishYear: true }} onClose={() => setShowForm(false)} />}{removal.dialog}</main>;
}
