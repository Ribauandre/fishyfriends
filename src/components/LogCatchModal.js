import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import SpeciesSelect from './SpeciesSelect';
import SpotMap from './SpotMap';
import SpotPicker from './SpotPicker';
import { extractPhotoMoment } from '../utils/photoDate';
import extractPhotoLocation from '../utils/photoLocation';
import { formatSpot, recallSpotPrivate, recallSpotRough, rememberSpotPrivate, rememberSpotRough, roughSpot } from '../utils/catchSpots';
import { placeForHomeWater } from '../utils/homeWater';
import findCurrentSpot, { canFindCurrentSpot, currentSpotProblem } from '../utils/currentSpot';
import { fetchCatchWeather, weatherLine, weatherWhen } from '../utils/catchWeather';
import { localToday } from './TripFormModal';
import { FISH_YEAR } from '../constants';
import { checkCatch, eligibleDestinations, monthFromDate, newFishId, sizeLabel } from '../utils/catchDestinations';
import { announceCatches } from '../utils/catchEvents';

// The one form for logging a fish. It asks where the catch counts — Fish Year, a personal
// best, a tournament running that day, a trip you're on — and writes it to each, so one fish
// is entered once. It opens from the header's Log a catch (and Home's to-do line for a
// missing month) with Fish Year ticked; once saved, what was written is announced
// (utils/catchEvents.js), so whatever page is under the form can show it without a refetch.
//
// A photo that says where it was taken (a phone's photos mostly do) offers that as the
// catch's "spot caught": read here, in the browser, and shown on a map before anything is
// posted, because a photo taken back on the driveway says the driveway. The crew sees it on
// the catch unless the box to keep it private is ticked — which starts where it was last left
// on this device — and it can be left off altogether. Or it can go up rough (migration 0056):
// a circle a mile around, snapped to a grid before it is sent, so the crew knows the water
// without the rock; that box starts where it was last left too. A photo that doesn't say
// where — an iPhone keeps a picked photo's date but takes its location off unless Location
// is switched on under its picker's Options — offers where the phone is now
// (utils/currentSpot.js; the browser asks permission) or placing the spot by hand
// (components/SpotPicker.js), either way on the same map to check, and then it is the same
// block, the same boxes. The photo itself is stored without any of it either way.
//
// A photo that says where also gets the weather: what it was doing there on the catch's date
// (at the hour on the photo's own clock, while the date is still the photo's), looked up
// from Open-Meteo by utils/catchWeather.js and shown under the date before anything is
// posted. It goes on the catch for the crew — whatever was decided about the spot, since it
// holds no place — unless it is left off here.
//
// Every row one press of "Make it official" writes carries the same `fish_id`, so the fish can
// be taken off every board at once later (components/FishRemoval.js). And straight away: the
// screen that says where it went has an Undo, which deletes what was just written and comes
// back to the form as it was filled in (and announces what it took back, the same way). One
// thing can't be undone — a personal best that replaced an older one, whose photo is already
// gone — and Undo says so and leaves it.
export default function LogCatchModal({ onClose }) {
  const { user, profile, personalBests, listFishingPlaces, listTournaments, listTrips, logFishYearCatch, uploadPersonalBest, submitTournamentEntry, logTripCatch, deleteFishYearCatch, deletePersonalBest, deleteTournamentEntry, deleteTripCatch } = useAuth();
  const [form, setForm] = useState(() => ({ species: '', date: localToday(), length: '', weight: '', photoFile: null, dateFromPhoto: false, photoDate: '', photoHour: null, spot: null, spotRead: false, spotPlaced: false, spotOff: false, spotPrivate: recallSpotPrivate(), spotRough: recallSpotRough(), weatherOff: false }));
  const [weather, setWeather] = useState({ key: '', status: 'none', value: null });
  const [tournaments, setTournaments] = useState([]);
  const [trips, setTrips] = useState([]);
  const [picks, setPicks] = useState(() => ({
    fishYear: true,
    personalBest: false,
    tournamentIds: [],
    tripIds: [],
  }));
  // The map for placing a spot by hand, while it is open: where it starts.
  const [placing, setPlacing] = useState(null);
  // Asking the phone where it is ('asking'), or what went wrong when it wouldn't say.
  const [locating, setLocating] = useState({ status: 'idle', problem: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [failures, setFailures] = useState([]);
  const [done, setDone] = useState([]);
  const [undoing, setUndoing] = useState(false);
  const [undoNote, setUndoNote] = useState('');
  // The id of the fish being logged: the same through a retry of the places that failed.
  const fishId = useRef(null);
  // A second tap can land before `saving` re-renders the button disabled, so the guard that
  // actually stops a double submit is synchronous.
  const savingRef = useRef(false);
  // The weather being asked about, so a catch posted the moment its photo was picked can wait for it.
  const weatherAsk = useRef(null);

  useEffect(() => {
    let active = true;
    listTournaments().then((rows) => { if (active) setTournaments(rows || []); });
    listTrips().then((rows) => { if (active) setTrips(rows || []); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The weather where the photo was taken, on the catch's date: at the photo's hour while the
  // date is still the photo's, and for the whole day once it has been changed. Asked again
  // when the photo or the date changes (the same place and day is only ever asked about once).
  const weatherHour = form.photoDate && form.date === form.photoDate ? form.photoHour : null;
  const weatherKey = form.photoFile && form.spot ? `${form.spot.lat},${form.spot.lng}|${form.date}|${weatherHour ?? ''}` : '';
  useEffect(() => {
    if (!weatherKey) { weatherAsk.current = null; setWeather({ key: '', status: 'none', value: null }); return undefined; }
    let live = true;
    setWeather({ key: weatherKey, status: 'asking', value: null });
    const asked = Promise.resolve(fetchCatchWeather({ lat: form.spot.lat, lng: form.spot.lng, date: form.date, hour: weatherHour })).catch(() => null);
    weatherAsk.current = { key: weatherKey, asked };
    asked.then((value) => { if (live) setWeather({ key: weatherKey, status: value ? 'ready' : 'none', value: value || null }); });
    return () => { live = false; };
    // (Everything it reads is in the key.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weatherKey]);

  const eligible = useMemo(() => eligibleDestinations({ date: form.date, fishYear: FISH_YEAR, tournaments, trips, userId: user?.id }), [form.date, tournaments, trips, user?.id]);
  // Only what the date allows is sent, whatever was ticked before the date changed.
  const activePicks = {
    fishYear: picks.fishYear && eligible.fishYear,
    personalBest: picks.personalBest,
    tournamentIds: picks.tournamentIds.filter((id) => eligible.tournaments.some((tournament) => tournament.id === id)),
    tripIds: picks.tripIds.filter((id) => eligible.trips.some((trip) => trip.id === id)),
  };
  const currentBest = form.species.trim() && personalBests.find((best) => best.species.toLowerCase() === form.species.trim().toLowerCase());

  async function handlePhoto(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    // (The last photo's spot, and its weather, go with the last photo.)
    setLocating({ status: 'idle', problem: '' });
    setForm((previous) => ({ ...previous, photoFile: file, dateFromPhoto: false, photoDate: '', photoHour: null, spot: null, spotRead: false, spotPlaced: false, spotOff: false, weatherOff: false }));
    const [takenAt, spot] = await Promise.all([extractPhotoMoment(file), extractPhotoLocation(file)]);
    // Another photo may have been picked while this one was being read.
    setForm((previous) => (previous.photoFile !== file ? previous : { ...previous, ...(takenAt ? { date: takenAt.date, dateFromPhoto: true, photoDate: takenAt.date, photoHour: takenAt.hour } : {}), spot, spotRead: true }));
  }

  // Where the map for placing a spot opens: the spot already placed; else the member's home
  // water, when it is one of the club's fishing places; else the club's first place; else the
  // whole country.
  async function openPlacing() {
    if (form.spot) { setPlacing({ lat: form.spot.lat, lng: form.spot.lng, zoom: 14 }); return; }
    let places = [];
    try { places = (await listFishingPlaces?.()) || []; } catch (placesError) { places = []; }
    const place = placeForHomeWater(profile?.home_water, places) || places[0];
    setPlacing(place ? { lat: Number(place.lat), lng: Number(place.lng), zoom: 12 } : {});
  }

  // The phone's own position, for a photo that doesn't say where (utils/currentSpot.js): the
  // browser asks the member's permission the first time. It opens the same map as placing by
  // hand, centred there, so a fish logged back home isn't pinned to the driveway unseen.
  async function placeHere() {
    if (locating.status === 'asking') return;
    setLocating({ status: 'asking', problem: '' });
    const found = await findCurrentSpot();
    if (!found.spot) { setLocating({ status: 'idle', problem: currentSpotProblem(found.error) }); return; }
    setLocating({ status: 'idle', problem: '' });
    const earlier = form.photoDate && form.photoDate !== localToday();
    setPlacing({ ...found.spot, zoom: 16, note: earlier
      ? "This is where you are now, and your photo is from an earlier day. Move the map to where you caught it."
      : 'This is where you are now. Move the map if you caught it somewhere else.' });
  }

  const toggle = (key, id) => setPicks((previous) => (id === undefined
    ? { ...previous, [key]: !previous[key] }
    : { ...previous, [key]: previous[key].includes(id) ? previous[key].filter((value) => value !== id) : [...previous[key], id] }));

  async function handleSubmit(event) {
    event.preventDefault();
    const checked = checkCatch({ species: form.species, picks: activePicks, tournaments: eligible.tournaments, length: form.length, weight: form.weight });
    if (checked.error) { setError(checked.error); return; }
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true); setError(''); setFailures([]);
    // The spot goes to every place the fish is logged, with the one choice made here.
    const spot = form.photoFile && form.spot && !form.spotOff ? { lat: form.spot.lat, lng: form.spot.lng, isPrivate: form.spotPrivate, isRough: form.spotRough } : null;
    if (spot) { rememberSpotPrivate(form.spotPrivate); rememberSpotRough(form.spotRough); }
    // The weather goes with it too, unless it was left off. If it is still on its way (a catch
    // posted the moment its photo was picked) it is waited for, but not for long.
    let logWeather = null;
    if (weatherKey && !form.weatherOff && weatherAsk.current?.key === weatherKey) {
      logWeather = await Promise.race([weatherAsk.current.asked, new Promise((resolve) => { setTimeout(() => resolve(null), 6000); })]);
    }
    if (!fishId.current) fishId.current = newFishId();
    setUndoNote('');
    const base = { species: form.species, caughtAt: form.date, file: form.photoFile, spot, weather: logWeather || null, fishId: fishId.current };
    const jobs = [];
    if (activePicks.fishYear) jobs.push({ key: 'fishYear', label: `Fish Year ${FISH_YEAR}`, run: () => logFishYearCatch({ ...base, year: FISH_YEAR, month: monthFromDate(form.date) }), link: (result) => `/fish-year?catch=${result.catchEntry?.id || ''}` });
    if (activePicks.personalBest) jobs.push({ key: 'personalBest', label: 'Personal best', run: () => uploadPersonalBest({ ...base, sizeLabel: sizeLabel(checked.lengthIn, checked.weightLb) }), link: (result) => `/profile?best=${result.bestEntry?.id || ''}` });
    for (const tournament of checked.tournaments) jobs.push({ key: `tournament:${tournament.id}`, label: tournament.name, run: () => submitTournamentEntry({ ...base, tournamentId: tournament.id, size: tournament.unit === 'lb' ? checked.weightLb : checked.lengthIn }), link: (result) => `/tournaments/${tournament.id}?entry=${result.entry?.id || ''}` });
    for (const tripId of activePicks.tripIds) {
      const trip = eligible.trips.find((candidate) => candidate.id === tripId);
      jobs.push({ key: `trip:${tripId}`, label: trip.name, run: () => logTripCatch({ ...base, tripId, lengthIn: checked.lengthIn ?? '' }), link: () => `/trips/${tripId}` });
    }

    const logged = [];
    const failed = [];
    for (const job of jobs) {
      // One at a time: each writer uploads the photo to its own bucket, and a phone on a
      // dock's signal copes better with one upload than four at once.
      // eslint-disable-next-line no-await-in-loop
      const result = await job.run();
      if (result?.error) failed.push({ ...job, message: result.error.message });
      else logged.push({ ...job, result });
    }
    savingRef.current = false;
    setSaving(false);
    if (logged.length) {
      announceCatches('logged', logged.map(({ key, label, result }) => ({ key, label, result })));
      setDone((previous) => [...previous, ...logged]);
      // What went through is unticked, so trying again only retries what failed.
      setPicks((previous) => ({
        fishYear: previous.fishYear && !logged.some((job) => job.key === 'fishYear'),
        personalBest: previous.personalBest && !logged.some((job) => job.key === 'personalBest'),
        tournamentIds: previous.tournamentIds.filter((id) => !logged.some((job) => job.key === `tournament:${id}`)),
        tripIds: previous.tripIds.filter((id) => !logged.some((job) => job.key === `trip:${id}`)),
      }));
    }
    setFailures(failed);
  }

  // Take back what was just logged: each row by its own board's delete, then the form again,
  // filled in as it was and ticked as it was, for whatever was wrong to be put right.
  async function handleUndo() {
    setUndoing(true);
    const back = []; const stuck = []; let bestStays = false;
    for (const job of done) {
      if (job.key === 'personalBest' && job.result?.replaced) { bestStays = true; continue; }
      const remove = job.key === 'fishYear' ? () => deleteFishYearCatch(job.result.catchEntry?.id)
        : job.key === 'personalBest' ? () => deletePersonalBest(job.result.bestEntry?.id)
          : job.key.startsWith('tournament:') ? () => deleteTournamentEntry(job.result.entry?.id)
            : () => deleteTripCatch(job.result.tripCatch?.id);
      // eslint-disable-next-line no-await-in-loop
      const result = await remove();
      if (result?.error) stuck.push(job); else back.push(job);
    }
    setUndoing(false);
    announceCatches('undone', back.map(({ key, label, result }) => ({ key, label, result })));
    setPicks((previous) => ({
      fishYear: previous.fishYear || back.some((job) => job.key === 'fishYear'),
      personalBest: previous.personalBest || back.some((job) => job.key === 'personalBest'),
      tournamentIds: [...previous.tournamentIds, ...back.filter((job) => job.key.startsWith('tournament:')).map((job) => job.key.slice('tournament:'.length))],
      tripIds: [...previous.tripIds, ...back.filter((job) => job.key.startsWith('trip:')).map((job) => job.key.slice('trip:'.length))],
    }));
    setDone([]);
    fishId.current = null;
    setUndoNote([
      back.length ? `Taken back from ${back.map((job) => job.label).join(', ')}. Fix what was wrong and make it official again, or close.` : '',
      bestStays ? 'Your personal best stays as it is: it replaced your old one, which can\'t be brought back. Change or delete it on your profile.' : '',
      stuck.length ? `Couldn't take it back from ${stuck.map((job) => job.label).join(', ')}: delete it there.` : '',
    ].filter(Boolean).join(' '));
  }
  // (Nothing to undo when all that was written was a best over an older one.)
  const canUndo = done.some((job) => !(job.key === 'personalBest' && job.result?.replaced));
  // What the crew would be shown: the spot, or the rough area it is snapped to.
  const shownSpot = form.spot && form.spotRough ? { ...roughSpot(form.spot), isRough: true } : form.spot;

  if (done.length && !failures.length && !saving) {
    return <div className="catch-modal-backdrop" role="presentation" onClick={onClose}>
      <div className="catch-modal log-catch-done" role="dialog" aria-modal="true" aria-label="Catch logged" onClick={(event) => event.stopPropagation()}>
        <div className="section-heading">
          <div><span className="eyebrow">MADE IT OFFICIAL</span><h2>{form.species} logged</h2></div>
          <button className="modal-close" type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <ul className="log-catch-results">
          {done.map((job) => <li key={job.key}><span aria-hidden="true">✓</span> <Link className="text-link" to={job.link(job.result)} onClick={onClose}>{job.label} →</Link></li>)}
        </ul>
        {done.some((job) => job.result?.spotFailed) && <p className="form-error">The catch is in, but its spot couldn't be saved with it.</p>}
        {done.some((job) => job.result?.weatherFailed) && <p className="form-error">The catch is in, but the weather couldn't be saved with it.</p>}
        <div className="form-actions">
          <button className="button button-primary" type="button" onClick={onClose} disabled={undoing}>Done <span>→</span></button>
          {canUndo && <button className="button button-quiet log-catch-undo" type="button" onClick={handleUndo} disabled={undoing}>{undoing ? 'Taking it back...' : 'Undo'}</button>}
        </div>
      </div>
    </div>;
  }

  const trackedTournaments = eligible.tournaments.filter((tournament) => activePicks.tournamentIds.includes(tournament.id));
  const needsWeight = trackedTournaments.some((tournament) => tournament.unit === 'lb');
  const needsLength = trackedTournaments.some((tournament) => tournament.unit !== 'lb');

  return <div className="catch-modal-backdrop" role="presentation" onClick={onClose}>
    <form className="catch-modal log-catch-modal" role="dialog" aria-modal="true" aria-label="Log a catch" onSubmit={handleSubmit} onClick={(event) => event.stopPropagation()}>
      <div className="section-heading">
        <div><span className="eyebrow">NEW CATCH</span><h2>Log your fish</h2></div>
        <button className="modal-close" type="button" onClick={onClose} aria-label="Close log catch form">×</button>
      </div>
      {undoNote && <p className="spot-note log-catch-undone" role="status">{undoNote}</p>}
      <label>Photo<input type="file" accept="image/*" onChange={handlePhoto} /></label>
      {form.photoFile && form.spotRead && !form.spot && <fieldset className="log-catch-spot">
        <legend>Spot caught</legend>
        <p className="spot-note">Your photo doesn't say where it was taken. You can use where you are now, put the spot on a map yourself, or leave it off.</p>
        <p className="log-catch-spot-links">
          {canFindCurrentSpot() && <button type="button" className="text-link log-catch-spot-leave" onClick={placeHere} disabled={locating.status === 'asking'}>{locating.status === 'asking' ? 'Finding where you are...' : 'Use where I am now'}</button>}
          <button type="button" className="text-link log-catch-spot-leave" onClick={openPlacing}>Place the spot on a map</button>
        </p>
        {locating.problem && <p className="spot-note log-catch-locate-problem" role="status">{locating.problem}</p>}
      </fieldset>}
      {form.spot && <fieldset className="log-catch-spot">
        <legend>Spot caught</legend>
        {form.spotOff
          ? <p className="log-catch-spot-off">Left off: this catch goes up with no spot. <button type="button" className="text-link" onClick={() => setForm({ ...form, spotOff: false })}>Put it back</button></p>
          : <>
            <SpotMap spot={shownSpot} label={form.spotRough ? 'Map of the area this photo was taken in' : 'Map of where this photo was taken'} />
            <p className="spot-place">{formatSpot(shownSpot)}</p>
            <p className="spot-note" aria-live="polite">{form.spotPlaced ? 'You placed this pin.' : 'Your photo says where it was taken.'} {form.spotPrivate
              ? `Only you will see ${form.spotRough ? 'this area' : 'this spot'} on your catch.`
              : (form.spotRough ? 'The crew will see this circle on your catch, not the spot.' : 'The crew will see this spot on your catch.')}</p>
            <label className="log-catch-option">
              <input type="checkbox" checked={form.spotRough} onChange={(event) => setForm({ ...form, spotRough: event.target.checked })} />
              <span><strong>Only show the rough area</strong><em>A circle a mile around. The exact spot isn't saved.</em></span>
            </label>
            <label className="log-catch-option">
              <input type="checkbox" checked={form.spotPrivate} onChange={(event) => setForm({ ...form, spotPrivate: event.target.checked })} />
              <span><strong>Keep this spot private</strong><em>Only you will see it.</em></span>
            </label>
            <p className="log-catch-spot-links">
              <button type="button" className="text-link log-catch-spot-leave" onClick={openPlacing}>{form.spotPlaced ? 'Move the pin' : 'Not right? Move the pin'}</button>
              <button type="button" className="text-link log-catch-spot-leave" onClick={() => setForm({ ...form, spotOff: true })}>Leave the spot off this catch</button>
            </p>
          </>}
      </fieldset>}
      {placing && <SpotPicker start={placing} note={placing.note} onClose={() => setPlacing(null)} onPick={(spot) => { setPlacing(null); setForm((previous) => ({ ...previous, spot, spotPlaced: true, spotOff: false })); }} />}
      <label>Date<input required type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value, dateFromPhoto: false })} />{form.dateFromPhoto && <span className="field-hint">✓ Grabbed from the photo</span>}</label>
      {weatherKey && <fieldset className="log-catch-weather">
        <legend>Weather {weather.value ? weatherWhen(weather.value) : 'that day'}</legend>
        {form.weatherOff && <p className="log-catch-spot-off">Left off: this catch goes up with no weather. <button type="button" className="text-link" onClick={() => setForm({ ...form, weatherOff: false })}>Put it back</button></p>}
        {!form.weatherOff && weather.status === 'asking' && <p className="spot-note" role="status">Looking up the weather where the photo was taken...</p>}
        {!form.weatherOff && weather.status === 'none' && <p className="spot-note" role="status">No weather could be found for that day, so none goes on this catch.</p>}
        {!form.weatherOff && weather.value && <>
          <p className="catch-weather-line">{weatherLine(weather.value)}</p>
          <p className="spot-note" aria-live="polite">Looked up for {form.spotPlaced ? 'the spot you placed' : 'where the photo was taken'}. The crew will see it on your catch{form.spotOff || form.spotPrivate ? ': the weather, not the spot' : ''}.</p>
          <p className="log-catch-weather-foot">
            <button type="button" className="text-link log-catch-spot-leave" onClick={() => setForm({ ...form, weatherOff: true })}>Leave the weather off this catch</button>
            <a className="forecast-credit" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather data by Open-Meteo.com</a>
          </p>
        </>}
      </fieldset>}
      <label>Species<SpeciesSelect value={form.species} onChange={(species) => setForm({ ...form, species })} /></label>
      <div className="log-catch-sizes">
        <label>Length (in){needsLength ? '' : ' — optional'}<input type="number" inputMode="decimal" step="0.1" min="0" value={form.length} onChange={(event) => setForm({ ...form, length: event.target.value })} /></label>
        <label>Weight (lb){needsWeight ? '' : ' — optional'}<input type="number" inputMode="decimal" step="0.1" min="0" value={form.weight} onChange={(event) => setForm({ ...form, weight: event.target.value })} /></label>
      </div>

      <fieldset className="log-catch-destinations">
        <legend>Where it counts</legend>
        <label className="log-catch-option">
          <input type="checkbox" checked={activePicks.fishYear} disabled={!eligible.fishYear} onChange={() => toggle('fishYear')} />
          <span><strong>Fish Year {FISH_YEAR}</strong><em>{eligible.fishYear ? `Counts for ${monthFromDate(form.date)}` : `Only ${FISH_YEAR} catches count`}</em></span>
        </label>
        <label className="log-catch-option">
          <input type="checkbox" checked={activePicks.personalBest} onChange={() => toggle('personalBest')} />
          <span><strong>Personal best</strong><em>{currentBest ? `Replaces your ${currentBest.species} best${currentBest.size_label ? ` (${currentBest.size_label})` : ''}` : 'Your biggest of this species'}</em></span>
        </label>
        {eligible.tournaments.map((tournament) => <label className="log-catch-option" key={tournament.id}>
          <input type="checkbox" checked={activePicks.tournamentIds.includes(tournament.id)} onChange={() => toggle('tournamentIds', tournament.id)} />
          <span><strong>{tournament.name}</strong><em>Tournament · measured in {tournament.unit === 'lb' ? 'pounds' : 'inches'}</em></span>
        </label>)}
        {eligible.trips.map((trip) => <label className="log-catch-option" key={trip.id}>
          <input type="checkbox" checked={activePicks.tripIds.includes(trip.id)} onChange={() => toggle('tripIds', trip.id)} />
          <span><strong>{trip.name}</strong><em>Trip catches</em></span>
        </label>)}
        <p className="field-hint">Tournaments and trips show up here when they're running on the catch date.</p>
      </fieldset>

      {done.length > 0 && <p className="field-hint">Already logged: {done.map((job) => job.label).join(', ')}.</p>}
      {failures.map((job) => <p className="form-error" key={job.key}>{job.label}: {job.message}</p>)}
      {error && <p className="form-error">{error}</p>}
      <div className="form-actions"><button className="button button-primary" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Make it official'} <span>→</span></button></div>
    </form>
  </div>;
}
