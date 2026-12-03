import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import FishIllustration from './FishIllustration';
import Photo from './Photo';
import LogCatchModal from './LogCatchModal';
import { useFishRemoval } from './FishRemoval';
import { catchAt, useCatchEvents } from '../utils/catchEvents';
import SpotCaught from './SpotCaught';
import CatchWeather from './CatchWeather';
import speciesIcon from '../utils/speciesOptions';
import { catchRecap } from '../utils/tripMath';
import { localToday } from './TripFormModal';
import { dateWithin } from '../utils/catchDestinations';
import { applySpotChange } from '../utils/catchSpots';

// The two boards over the catches ("Most fish", "Biggest of each") are a summary, and a
// summary of two or three fish is those fish again: they wait until there are this many.
const RECAP_FROM = 4;

export default function TripCatches({ trip, canLog, isCreator, onTally }) {
  const { user, listTripCatches, deleteTripCatch } = useAuth();
  const [catches, setCatches] = useState(null);
  const [logging, setLogging] = useState(false);

  useEffect(() => {
    let active = true;
    listTripCatches(trip.id).then((rows) => { if (active) setCatches(rows); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);

  // A fish logged to this trip while its page is open, by its own button or the header's, goes
  // straight on the list; one taken back with Undo comes straight off.
  useCatchEvents({
    onLogged: (results) => {
      const fish = catchAt(results, `trip:${trip.id}`)?.result.tripCatch;
      if (fish) setCatches((previous) => ((previous || []).some((c) => c.id === fish.id) ? previous : [...(previous || []), fish]));
    },
    onUndone: (results) => {
      const fish = catchAt(results, `trip:${trip.id}`)?.result.tripCatch;
      if (fish) setCatches((previous) => (previous || []).filter((c) => c.id !== fish.id));
    },
  });

  // Your own catch that also counts somewhere else (Fish Year, a personal best, a tournament)
  // asks about those first. The organiser taking down somebody else's catch takes down only this one.
  const removal = useFishRemoval();
  function handleDelete(id) {
    return removal.remove({
      row: catches.find((c) => c.id === id), here: { kind: 'trip', label: trip.name },
      removeHere: async () => {
        const result = await deleteTripCatch(id);
        if (!result.error) setCatches((previous) => previous.filter((c) => c.id !== id));
        return result;
      },
    });
  }

  const count = catches ? catches.length : null;
  useEffect(() => { if (count !== null) onTally?.(count); }, [count, onTally]);

  const started = localToday() >= trip.starts_on;
  const recap = catchRecap(catches || []);

  return <section className="table-card trip-catches" id="catches">
    <div className="section-heading">
      <div><span className="eyebrow">THE RECAP</span><h2>Trip catches</h2></div>
      {canLog && started && <button className="button button-primary" type="button" onClick={() => setLogging(true)}>Log a fish <span>＋</span></button>}
    </div>
    {catches === null && <p className="muted-label">Loading...</p>}
    {catches?.length === 0 && <p className="muted-label">{started ? 'Nothing logged yet.' : `Catches can be logged once the trip starts on ${trip.starts_on}.`}</p>}
    {recap.total >= RECAP_FROM && <div className="trip-recap">
      <div>
        <h3 className="trip-subheading">Most fish ({recap.total} total)</h3>
        <ol className="trip-recap-board">
          {recap.leaderboard.map((row) => <li key={row.userId}><strong>{row.name}</strong><span>{row.count} fish</span></li>)}
        </ol>
      </div>
      {recap.biggest.length > 0 && <div>
        <h3 className="trip-subheading">Biggest of each</h3>
        <ul className="trip-recap-board">
          {recap.biggest.map((c) => <li key={c.id}><strong>{c.species}</strong><span>{Number(c.length_in)}" · {c.angler_name}</span></li>)}
        </ul>
      </div>}
    </div>}
    {catches?.length > 0 && <ul className="trip-catch-grid">
      {[...catches].reverse().map((c) => <li key={c.id}>
        {c.photo_url ? <Photo src={c.photo_url} alt={`${c.angler_name}'s ${c.species}`} fallback={<FishIllustration species={speciesIcon(c.species)} />} /> : <FishIllustration species={speciesIcon(c.species)} />}
        <strong>{c.species}{c.length_in ? ` · ${Number(c.length_in)}"` : ''}</strong>
        <span className="muted-label">{c.angler_name}{c.caught_at ? ` · ${c.caught_at}` : ''}</span>
        {(c.spot || c.weather) && <div className="catch-extras">
          {c.spot && <SpotCaught spot={c.spot} title={`${c.angler_name}'s ${c.species}`} onChange={(change) => setCatches((previous) => applySpotChange(previous, change))} />}
          {c.weather && <CatchWeather weather={c.weather} title={`${c.angler_name}'s ${c.species}`} />}
        </div>}
        {(c.user_id === user?.id || isCreator) && <button className="license-remove" type="button" onClick={() => handleDelete(c.id)} aria-label={`Delete ${c.angler_name}'s ${c.species}`}>×</button>}
      </li>)}
    </ul>}
    {logging && <LogCatchModal preset={{ tripId: trip.id, date: dateWithin(localToday(), trip.starts_on, trip.ends_on) }} onClose={() => setLogging(false)} />}
    {removal.dialog}
  </section>;
}
