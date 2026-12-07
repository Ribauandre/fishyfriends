import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import FishIllustration from './components/FishIllustration';
import MoonIcon from './components/MoonIcon';
import TideCurve from './components/TideCurve';
import RainHours, { RainDrop } from './components/RainHours';
import PlacePicker from './components/PlacePicker';
import speciesIcon from './utils/speciesOptions';
import { FRESH_FOR_MINUTES, fetchForecast, isSalt, searchTowns } from './utils/fishingForecast';
import { KINDS, RULES, answerText, dateOf, dayName, dayPlus, dayText, kindOf, levelOf, listWords, moonText, readWeek, thenText, weekAnswer } from './utils/fishingWeek';
import { moonOfDay } from './utils/moonPhases';
import { LATE_MINUTES, NEAR_MILES, SAME_WATER_MINUTES, TURN_REACH_MILES, dayStart, fetchTides, laterText, loadStations, nearStations, recallStation, rememberStation, spanText, stationFor, tideHeightsText, tideSpan, tidesOfDay } from './utils/tides';
import { CREW_LOG_DAYS, SEASON_SOURCES, crewCatches, foldCrewRows, inCalendar, monthName, monthOf, speciesForPlace } from './utils/fishingSeasons';
import { OUT_ARROW } from './utils/glyphs';
import { markSaid, rainWhenText } from './utils/rainTimes';
import { METRICS as GAUGE_METRICS, formatReading } from './utils/riverGauges';
import { readTitle } from './utils/riverRead';
import { fetchGaugeRead } from './utils/gaugeNow';

// The forecast page (Water > Forecast): "what day would be best to go fishing this week?",
// asked of every water on the club's list at once. Two pages under one route, like the
// gauges: the list (the answer in a sentence, then a row a place with its week as seven
// bars) and a place's own page (its week a day to a line, and the fish usually around). The
// club's list is the provider's; the forecast is Open-Meteo's, read here when the page is
// opened (utils/fishingForecast.js); what it means is worked out in utils/fishingWeek.js.

const MINUTE = 60 * 1000;
const pad = (value) => String(value).padStart(2, '0');
const localDay = (ms) => { const date = new Date(ms); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; };
const clockTime = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const placePath = (id) => `/forecast/${id}`;

// The last answers, kept for the visit: going to another page and coming back inside the
// hour asks nothing.
const kept = { key: '', forecast: null };
const keyOf = (places) => places.map((place) => `${place.id}:${place.kind}:${place.lat}:${place.lng}`).join('|');
// The tides read this visit, by station and the day asked from: a station's table for a day
// never changes, so going to another place and coming back asks NOAA nothing.
const tideTables = new Map();
export const forgetForecast = () => { kept.key = ''; kept.forecast = null; tideTables.clear(); };

const moonSaid = (moon) => (/moon$/i.test(moon.name) ? moon.name : `${moon.name} moon`);
// The moon of each of a list of days at a place `offset` seconds from UTC.
const moonsOf = (days, offset) => days.map((day) => ({ day, moon: moonOfDay(dayStart(day, offset)) }));

// A day as a bar: tall for good, shorter for fair, a stub for poor, a cross for a day to
// stay home — a height and a shape as well as a colour. Hatched when it is four or more
// days off, which is as much as that far ahead deserves.
function DayMark({ day }) {
  if (!day || !day.level) return <span className="day-mark is-over" aria-hidden="true" />;
  if (day.level === 'no') return <span className={day.early ? 'day-mark is-no is-early' : 'day-mark is-no'} aria-hidden="true"><svg viewBox="0 0 12 12" width="12" height="12" focusable="false"><path d="M2 2l8 8M10 2l-8 8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" /></svg></span>;
  return <span className={`day-mark is-${day.level}${day.early ? ' is-early' : ''}`} aria-hidden="true"><i /></span>;
}

const whenWords = (day) => (day.when === 'all day' ? 'all day' : `in the ${day.when}`);
// A day in a few words, for a screen reader going along a row: "Saturday good all day".
const daySaid = (day, today) => (day.level ? `${dayName(day.day, today)} ${levelOf(day.level).label.toLowerCase()}${day.when === 'all day' ? '' : ` ${whenWords(day)}`}${day.rain?.mark ? `, ${markSaid(day.rain.mark, day.rain.snow)}` : ''}` : `${dayName(day.day, today)} over`);

// One place in the list: its name and kind of water, its week as seven bars, its best day.
function PlaceRow({ place, week, columns, today, waiting, onOpen }) {
  const kind = kindOf(place.kind);
  const byDay = new Map((week?.days || []).map((day) => [day.day, day]));
  const best = week?.best || null;
  const said = week
    ? `${place.name}, ${kind.label.toLowerCase()}. ${best ? `Best day ${dayName(best.day, today)}, ${levelOf(best.level).label.toLowerCase()} ${whenWords(best)}. ` : ''}${week.days.map((day) => daySaid(day, today)).join(', ')}.`
    : `${place.name}, ${kind.label.toLowerCase()}. ${waiting ? 'Reading the forecast.' : 'No forecast for this place.'}`;
  return <li className="forecast-item">
    <Link className="forecast-row" id={`forecast-row-${place.id}`} to={placePath(place.id)} state={{ fromList: true }} onClick={onOpen} aria-label={said}>
      <span className="forecast-row-name"><strong>{place.name}</strong><span>{kind.label}</span></span>
      <span className="forecast-row-best">{best ? <><span>Best</span> <strong>{dayName(best.day, today)}</strong></> : <span>{waiting ? '...' : 'No forecast'}</span>}</span>
      <span className="forecast-row-week" aria-hidden="true">
        {columns.map((day) => <span key={day} className={best && best.day === day ? 'forecast-cell is-best' : 'forecast-cell'}><span className="forecast-cell-rain"><RainDrop mark={byDay.get(day)?.level ? byDay.get(day).rain?.mark : null} snow={Boolean(byDay.get(day)?.rain?.snow)} /></span><DayMark day={byDay.get(day)} /><em>{dayName(day, today, { short: true }).slice(0, 1)}</em></span>)}
      </span>
      <span className="forecast-row-go" aria-hidden="true">›</span>
    </Link>
  </li>;
}

// All, salt or fresh: offered only where the club has both, because a trout angler's best
// day and a surfcaster's are not the same question.
function WaterFilter({ counts, only, onPick }) {
  const options = [[null, 'All', counts.all], ['salt', 'Salt water', counts.salt], ['fresh', 'Fresh water', counts.fresh]];
  return <div className="level-filter" role="group" aria-label="Which water">
    {options.map(([key, label, count]) => <button key={label} type="button" className={only === key ? 'level-chip is-active' : 'level-chip'} aria-pressed={only === key} onClick={() => onPick(key)}>{label} <span>{count}</span></button>)}
  </div>;
}

const Key = () => <p className="forecast-key" aria-hidden="true">
  <span><span className="day-mark is-good"><i /></span>Good</span>
  <span><span className="day-mark is-fair"><i /></span>Fair</span>
  <span><span className="day-mark is-poor"><i /></span>Poor</span>
  <span><DayMark day={{ level: 'no' }} />Stay home</span>
  <span><span className="day-mark is-good is-early"><i /></span>Four or more days off</span>
  <span><RainDrop mark="rain" />Rain</span>
  <span><RainDrop mark="shower" />A shower</span>
  <span><RainDrop mark="rain" snow />Snow</span>
</p>;

// Open-Meteo asks that its name and a link stand beside its numbers wherever they are shown
// (its data is free to use, with that credit): on both pages, not only inside the sources.
const Credit = () => <a className="forecast-credit" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather data by Open-Meteo.com</a>;

// Where the numbers and the words come from. The rules' own numbers are read out of the
// module that applies them, so this can't say 13 mph while the arithmetic says 15.
const [[windNo], [windPoor], [windFair]] = RULES.windAfloat;
const [[footNo], [footPoor], [footFair]] = RULES.windAshore;
const [[gustNo], [gustPoor], [gustFair]] = RULES.gustAfloat;
const [[seasNo], [seasPoor], [seasFair]] = RULES.seasOcean;
const [[surfNo], [surfPoor], [surfFair]] = RULES.seasSurf;
const [[riseNo], [risePoor], [riseFair]] = RULES.rise;
const FROM_OPEN_METEO = [
  { name: 'Weather, hour by hour', what: 'Wind, gusts, rain, the sky, the air, sunrise and sunset for each place, a week ahead: a blend of the national weather models, for the few miles of ground or water round the pin.', service: 'Weather Forecast API', link: 'https://open-meteo.com/en/docs' },
  { name: 'Waves and water temperature', what: 'Wave height and period and sea surface temperature for the open water nearest a salt-water place. A bay gets the ocean outside it, which is why a bay is read for its water temperature and not for its waves.', service: 'Marine Weather API', link: 'https://open-meteo.com/en/docs/marine-weather-api' },
];
const FROM_NOAA = [
  { name: 'Tides', what: `The time and height of each day's high and low water at a tide station, on a salt-water place's own page: NOAA's predictions, worked out from that station's record, in feet above its mean lower low water. The curve between them is drawn the way the tide tables' own instructions work out a height between the turns, and the bright stretch is the middle third of each tide, when about two thirds of the water moves. Wind and weather push the real tide ahead of the tables or behind them, and higher or lower.`, service: 'Tide Predictions', link: 'https://tidesandcurrents.noaa.gov/tide_predictions.html' },
];
const WORKED_OUT = [
  { name: 'The fishing day', what: 'Half an hour before sunrise to half an hour after sunset, read as a morning and an afternoon. A day is as good as its better half, and says which half that is.' },
  { name: 'Wind, in a small boat or a kayak (ocean, bay, lake)', what: `The Beaufort scale's steps: an average of ${windFair} mph is fair (whitecaps fairly frequent), ${windPoor} poor (many of them), ${windNo} stay home. Gusts count where they are a wind in their own right: ${gustFair} mph fair, ${gustPoor} poor (the Weather Service's small craft advisory is 25 knots), ${gustNo} stay home.`, service: 'National Weather Service: marine criteria', link: 'https://www.weather.gov/phi/criteria-marine' },
  { name: 'Wind, on foot (surf, river)', what: `A step more of it at each level: ${footFair} mph fair, ${footPoor} poor, ${footNo} or a gust of gale force stay home.`, service: 'National Weather Service: Beaufort scale', link: 'https://www.weather.gov/mfl/beaufort' },
  { name: 'Waves', what: `By boat: ${seasFair} ft fair, ${seasPoor} poor, ${seasNo} stay home (the same small craft advisory). From the beach: ${surfFair} ft fair, ${surfPoor} poor (about where surf anglers say it gets hard to hold bottom), ${surfNo} stay home (the Weather Service's high surf advisory). They are the forecast's waves for open water off the beach, not the breakers themselves.` },
  { name: 'Rain, thunder and cold', what: 'Thunderstorms in the forecast are a day at home on any water. Half an inch in a morning or an afternoon is poor; rain in most of the hours, snow, or a day that never gets above freezing is fair; fog is fair for a boat.', service: 'National Weather Service: lightning safety', link: 'https://www.weather.gov/safety/lightning-outdoors' },
  { name: 'Rivers', what: `The page can't see a river, so it counts the rain already down: ${riseFair} in in a day is taken as enough to bring a stream up and colour it, ${risePoor} in as enough to put it out for the day, ${riseNo} in as flood water, and ${RULES.riseTwoDays} in over two days as a river still on its way down. That is the page's own rule of thumb. The Gauges page has what each river is really doing.` },
  { name: 'The best day', what: 'For one place: the best level, then a day that good all day, then the calmer, then the sooner. For the club: the day that is good at the most places. Four or more days off is an early look and is drawn hatched.' },
  { name: 'Which tide station', what: `A bay reads the station nearest its pin. So does a beach or an ocean place, unless that station turns more than ${LATE_MINUTES} minutes after the first one within ${TURN_REACH_MILES} miles: that is taken for a bay behind the beach, where the tide can run three or four hours late, and the place reads the nearest station that turns within ${SAME_WATER_MINUTES} minutes of the first. When each station's tide turns is worked out from NOAA's own tables. It is a rule of thumb, and where two seas meet it can pick the wrong one, so the page names the station it is reading and offers the others near it; none is within ${NEAR_MILES} miles of some places.` },
  { name: 'The moon', what: 'The new moon, the quarters and the full moon are worked out on the page (Jean Meeus\'s method, which lands within a couple of minutes of the Naval Observatory\'s published times) and put on the place\'s own calendar day. Tides run biggest in the days around a new or a full moon. Neither the moon nor the tide changes how a day is rated.', service: 'U.S. Naval Observatory: phases of the moon', link: 'https://aa.usno.navy.mil/data/MoonPhases' },
  { name: 'Fish usually around', what: 'A calendar for New Jersey and the waters beside it, by month and kind of water: when fish are around, never when they may be kept. Seasons, sizes and limits are the state\'s.', links: SEASON_SOURCES },
  { name: 'What the crew has been catching', what: `The club's own log for the last ${CREW_LOG_DAYS} days, a fish counted once however many boards it was logged to.` },
];

function Sources() {
  const [open, setOpen] = useState(false);
  const body = useId();
  return <section className={open ? 'gauge-sources is-open' : 'gauge-sources'} aria-label="How this is worked out">
    <h2 className="gauge-sources-heading">
      <button type="button" className="gauge-sources-head" aria-expanded={open} aria-controls={open ? body : undefined} onClick={() => setOpen((value) => !value)}>
        <span className="gauge-sources-name">How this is worked out</span>
        <span className="gauge-sources-line">Tides by NOAA · a new forecast after an hour</span>
        <span className="expand-icon" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
    </h2>
    {open && <div className="gauge-sources-body reveal-in" id={body}>
      <div>
        <h3>From Open-Meteo</h3>
        <ul>{FROM_OPEN_METEO.map((source) => <li key={source.name}><strong>{source.name}</strong><span>{source.what}</span><a href={source.link} target="_blank" rel="noopener noreferrer">Open-Meteo: {source.service}</a></li>)}</ul>
      </div>
      <div>
        <h3>From NOAA</h3>
        <ul>{FROM_NOAA.map((source) => <li key={source.name}><strong>{source.name}</strong><span>{source.what}</span><a href={source.link} target="_blank" rel="noopener noreferrer">NOAA: {source.service}</a></li>)}</ul>
      </div>
      <div>
        <h3>Worked out on this page</h3>
        <ul>{WORKED_OUT.map((step) => <li key={step.name}><strong>{step.name}</strong><span>{step.what}</span>
          {step.link && <a href={step.link} target="_blank" rel="noopener noreferrer">{step.service}</a>}
          {(step.links || []).map((source) => <a key={source.href} href={source.href} target="_blank" rel="noopener noreferrer">{source.label}</a>)}
        </li>)}</ul>
      </div>
      <p className="month-empty">A forecast, not a promise. Nothing here knows the boat, the ramp or the colour of the water, a tide table is a prediction too, and nothing Open-Meteo or NOAA says is kept by the club. Check the marine forecast before you leave the dock.</p>
    </div>}
  </section>;
}

// A new place for the club's list: a name, the kind of water, and a pin put on the map by
// hand (a search only knows towns, so it is there to move the map, not to choose the place).
function AddPlace({ places, gauges = [], onAdd }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('');
  const [gauge, setGauge] = useState('');
  const [pin, setPin] = useState(null);
  const [term, setTerm] = useState('');
  const [towns, setTowns] = useState(null);
  const [goTo, setGoTo] = useState(null);
  const [phase, setPhase] = useState('idle');
  const [problem, setProblem] = useState('');

  function reset() { setName(''); setKind(''); setGauge(''); setPin(null); setTerm(''); setTowns(null); setGoTo(null); setProblem(''); setPhase('idle'); }

  async function search(event) {
    event.preventDefault();
    if (term.trim().length < 2) return;
    setPhase('searching'); setProblem('');
    try { setTowns(await searchTowns(term)); } catch (failure) { setTowns(null); setProblem(failure.message || 'The search didn\'t answer. Try again.'); }
    setPhase('idle');
  }

  async function save(event) {
    event.preventDefault();
    if (!name.trim()) { setProblem('Give the place a name.'); return; }
    if (!kind) { setProblem('Say what kind of water it is.'); return; }
    if (!pin) { setProblem('Put the pin on the map where the place is.'); return; }
    setPhase('saving'); setProblem('');
    const result = await onAdd({ name, kind, lat: pin.lat, lng: pin.lng, ...(kind === 'river' && gauge ? { gaugeSiteNo: gauge } : {}) });
    if (result?.error) { setPhase('idle'); setProblem(result.error.message || 'That didn\'t go through. Try again.'); return; }
    reset(); setOpen(false);
  }

  if (!open) return <div className="gauge-add-closed"><button className="button button-quiet" type="button" onClick={() => setOpen(true)}>Add a place <span>＋</span></button></div>;

  return <section className="table-card gauge-add forecast-add" aria-label="Add a place">
    <div className="section-heading"><div><span className="eyebrow">FOR THE WHOLE CLUB</span><h2>Add a place</h2></div><button className="modal-close" type="button" onClick={() => { reset(); setOpen(false); }} aria-label="Close add a place">×</button></div>
    <p className="month-empty">Anywhere you fish. Everybody in the club sees this list, and a place is kept to about a hundred yards: it says which water, not which rock.</p>
    <form className="forecast-add-form" onSubmit={save}>
      <label className="forecast-add-name">What to call it<input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Manasquan Inlet" /></label>
      <fieldset className="forecast-kinds">
        <legend>What kind of water</legend>
        {KINDS.map((option) => <label key={option.key} className={kind === option.key ? 'forecast-kind is-picked' : 'forecast-kind'}>
          <input type="radio" name="forecast-kind" value={option.key} checked={kind === option.key} onChange={() => setKind(option.key)} />
          <span><strong>{option.label}</strong><em>{option.blurb}</em></span>
        </label>)}
      </fieldset>
      {kind === 'river' && gauges.length > 0 && <label className="forecast-add-name">The gauge on it, if the club keeps one
        <select value={gauge} onChange={(event) => setGauge(event.target.value)}>
          <option value="">None</option>
          {gauges.map((one) => <option key={one.site_no} value={one.site_no}>{`${one.river} ${one.place || ''}`.trim()}</option>)}
        </select>
        <span className="field-hint">Its page will say what the river is doing now, and the gauge's page which day to go.</span>
      </label>}
      <div className="forecast-where">
        <span className="forecast-where-label">Where it is</span>
        <p className="month-empty">Tap the map on the water. To get the map there first, look up a town or a ZIP code.</p>
        <div className="forecast-town">
          <label>Town or ZIP<input value={term} maxLength={80} onChange={(event) => setTerm(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') search(event); }} placeholder="Keyport, or 07735" /></label>
          <button className="button button-quiet" type="button" disabled={phase !== 'idle' || term.trim().length < 2} onClick={search}>{phase === 'searching' ? 'Looking...' : 'Find'}</button>
        </div>
        {towns && towns.length === 0 && <p className="month-empty" role="status">Nothing by that name. Try the nearest town.</p>}
        {towns && towns.length > 0 && <ul className="forecast-towns" aria-label="Towns found">
          {towns.map((town) => <li key={town.id}><button type="button" className="text-link" onClick={() => { setGoTo({ lat: town.lat, lng: town.lng }); setPin({ lat: town.lat, lng: town.lng }); setTowns(null); }}>{town.name}{town.region ? `, ${town.region}` : ''}</button></li>)}
        </ul>}
        <PlacePicker value={pin} onPick={setPin} around={places} goTo={goTo} />
        <p className="forecast-pin" role="status">{pin ? `Pin at ${Math.abs(pin.lat).toFixed(3)}° ${pin.lat < 0 ? 'S' : 'N'}, ${Math.abs(pin.lng).toFixed(3)}° ${pin.lng < 0 ? 'W' : 'E'}. Tap again to move it.` : 'No pin yet.'}</p>
      </div>
      {problem && <p className="form-error" role="alert">{problem}</p>}
      <div className="form-actions gauge-add-actions">
        <button className="button button-primary" type="submit" disabled={phase !== 'idle'}>{phase === 'saving' ? 'Adding...' : 'Add to the club\'s list'} <span>＋</span></button>
        <button className="button button-quiet" type="button" disabled={phase !== 'idle'} onClick={() => { reset(); setOpen(false); }}>Never mind</button>
      </div>
    </form>
  </section>;
}

// The fish usually around at a place this month, with what the crew has logged of each.
function Around({ place, month, logged }) {
  if (!inCalendar(place)) return <section className="gauge-read forecast-around" aria-label="Fish usually around"><h2>Fish usually around</h2><p className="month-empty">The calendar is for New Jersey and the waters beside it. There isn't one for this part of the world yet.</p></section>;
  const around = speciesForPlace(place, month);
  return <section className="gauge-read forecast-around" aria-label="Fish usually around">
    <h2>Usually around in {monthName(month)}</h2>
    {around.length === 0 && <p className="month-empty">Nothing on the calendar for {kindOf(place.kind).label.toLowerCase()} water in {monthName(month)}: a quiet month.</p>}
    {around.length > 0 && <ul>{around.map((entry) => {
      const count = logged.get(entry.label);
      return <li key={entry.label}>
        <FishIllustration species={speciesIcon(entry.label)} className="forecast-fish" />
        <div><strong>{entry.label}</strong><span>{entry.note}.</span>{count ? <em>The crew logged {count} in the last {CREW_LOG_DAYS} days.</em> : null}</div>
      </li>;
    })}</ul>}
    <p className="gauge-notes-caveat">When they are around, not when they may be kept: check the state's seasons and limits.</p>
  </section>;
}

// The tides for a salt-water place's week: which of NOAA's stations are near it, the one
// being read (the one utils/tides.js picks for that kind of water — `usual` — unless this
// device was told another), and that station's highs and lows from the first day on show.
// One request when the page opens, and none on the list.
function useTides(place, week, fetchImpl) {
  const { id, lat, lng, kind } = place;
  const salt = Boolean(kindOf(kind)?.salt);
  const [stations, setStations] = useState(null);
  const [usual, setUsual] = useState('');
  const [picked, setPicked] = useState('');
  const [read, setRead] = useState({ key: '', tides: null, problem: '' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!salt) return undefined;
    let live = true;
    loadStations()
      .then((all) => {
        if (!live) return;
        const near = nearStations({ lat, lng, kind }, all);
        const own = stationFor({ lat, lng, kind }, all)?.id || '';
        const before = recallStation(id);
        setStations(near);
        setUsual(own);
        setPicked(near.some((station) => station.id === before) ? before : own);
      })
      .catch(() => { if (live) setStations(false); });
    return () => { live = false; };
  }, [salt, id, lat, lng, kind, attempt]);

  const first = week?.days?.[0]?.day || '';
  const offset = week?.offset || 0;
  const key = salt && picked && first ? `${picked}:${first}:${offset}` : '';
  useEffect(() => {
    if (!key) return undefined;
    if (tideTables.has(key)) { setRead({ key, tides: tideTables.get(key), problem: '' }); return undefined; }
    let live = true;
    setRead({ key, tides: null, problem: '' });
    fetchTides(picked, dayStart(first, offset), { fetchImpl })
      .then((tides) => {
        if (!tides.length) throw new Error('The tide tables have nothing for this station just now.');
        tideTables.set(key, tides);
        if (live) setRead({ key, tides, problem: '' });
      })
      .catch((failure) => { if (live) setRead({ key, tides: null, problem: failure.message || 'The tide tables couldn\'t be read just now.' }); });
    return () => { live = false; };
  }, [key, picked, first, offset, fetchImpl, attempt]);

  const mine = read.key === key ? read : { tides: null, problem: '' };
  return {
    salt, stations, picked, usual, offset,
    tides: mine.tides,
    problem: stations === false ? 'The list of tide stations couldn\'t be loaded.' : mine.problem,
    waiting: salt && (stations === null || (Boolean(key) && !mine.tides && !mine.problem)),
    pick: (stationId) => { rememberStation(id, stationId); setPicked(stationId); },
    retry: () => setAttempt((count) => count + 1),
  };
}

const milesOff = (miles) => (miles < 0.1 ? 'at the pin' : `${miles} mi`);

// What is said under the station: how far off it is, why this one, and whose numbers they
// are. The nearest is not always the reader's water — a mile across a barrier island the tide
// turns hours later — so where the page has passed over the nearest it says so, and which
// way to look. (How far off is said here as well as in the list: a phone cuts the list's
// line short.)
function stationNote(tide, station, bay) {
  const nearest = tide.stations[0];
  const off = station.miles < 0.1 ? 'At the pin' : `${station.miles} mi from the pin`;
  const timed = tide.stations.some((one) => one.later !== null);
  if (tide.stations.length < 2) return `${off}. NOAA's predictions.`;
  if (station.id !== tide.usual) return `${off}: the station you picked. NOAA's predictions.`;
  if (station.id !== nearest.id && station.later !== null && nearest.later !== null) return `${off}. Not the nearest: ${nearest.name} turns ${spanText(nearest.later - station.later)} after it, the mark of a bay behind the beach. Pick it if that is your water. NOAA's predictions.`;
  if (bay) return `${off}, the nearest station. A bay runs hours behind the ocean outside it${timed ? ': the list says by how much, so pick the one on your water' : ', so pick the one on your water'}. NOAA's predictions.`;
  return `${off}, the nearest station. NOAA's predictions${timed ? '; the list says how long after the first nearby each one\'s tide turns' : ''}.`;
}

// Which tide station a place is reading, with the others near enough to be the right one.
function TideStation({ tide, bay }) {
  if (!tide.salt) return null;
  if (tide.stations === null) return <p className="forecast-tide" role="status">Finding the nearest tide station...</p>;
  if (tide.stations === false) return <p className="forecast-tide" role="alert">{tide.problem} <button type="button" className="text-link" onClick={tide.retry}>Try again</button></p>;
  if (tide.stations.length === 0) return <p className="forecast-tide">No tides for this place: NOAA has no tide station within {NEAR_MILES} miles of its pin.</p>;
  const station = tide.stations.find((one) => one.id === tide.picked) || tide.stations[0];
  return <div className="forecast-tide">
    {tide.stations.length > 1
      ? <label className="forecast-tide-pick"><span>Tides at</span><select value={station.id} onChange={(event) => tide.pick(event.target.value)}>{tide.stations.map((one) => <option key={one.id} value={one.id}>{one.name} · {milesOff(one.miles)}{one.later === null ? '' : ` · ${laterText(one.later)}`}</option>)}</select></label>
      : <p className="forecast-tide-pick"><span>Tides at</span><strong>{station.name}</strong></p>}
    <p className="forecast-tide-note">
      {stationNote(tide, station, bay)}{' '}
      <a href={`https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=${station.id}`} target="_blank" rel="noopener noreferrer">The full table {OUT_ARROW}</a>
    </p>
    {tide.problem && <p className="forecast-tide-problem" role="alert">{tide.problem} <button type="button" className="text-link" onClick={tide.retry}>Try again</button></p>}
  </div>;
}

// What a river is doing now, on its forecast page: the forecast only knows the rain, and the
// gauge the place is paired with knows the river. Read the way the gauges page reads it, in
// the same few words, and a tap opens that gauge. While it is on its way, or if USGS doesn't
// answer, the link is still there.
function GaugeNow({ gauge }) {
  const [read, setRead] = useState(undefined);
  useEffect(() => {
    let live = true;
    setRead(undefined);
    fetchGaugeRead(gauge.site_no).then((found) => { if (live) setRead(found || null); }, () => { if (live) setRead(null); });
    return () => { live = false; };
  }, [gauge.site_no]);
  return <p className="gauge-story forecast-gauge">
    Rated on the rain, which is all a forecast knows of a river. Its gauge{gauge.place ? ` ${gauge.place}` : ''} has what it is doing now
    {read?.flow ? <>: <strong>{readTitle(read)}</strong>, {formatReading(read.flow.v, GAUGE_METRICS.flow)} cfs{read.temp ? `, water ${formatReading(read.temp.v, GAUGE_METRICS.temp)}°F` : ''}. </> : '. '}
    <Link to={`/gauges/${gauge.site_no}`}>Open the gauge <span aria-hidden="true">→</span></Link>
  </p>;
}

// A place's own page: the best day, the week a day to a line, and the fish.
function PlaceView({ place, week, waiting, lost, seaFailed, at, logged, busy, canRemove, gauges = [], headingRef, fetchImpl, onBack, onRefresh, onRemove, onPair }) {
  const tide = useTides(place, week, fetchImpl);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [refused, setRefused] = useState('');
  const kind = kindOf(place.kind);
  const best = week?.best || null;
  const today = week?.today || '';
  // A river's gauge: the one the place is paired with, if the club still keeps it.
  const gauge = place.gauge_site_no ? gauges.find((one) => one.site_no === place.gauge_site_no) || null : null;
  const [pairing, setPairing] = useState(false);
  async function choose(siteNo) {
    setPairing(true); setRefused('');
    const result = await onPair(place, siteNo);
    setPairing(false);
    if (result?.error) setRefused(result.error.message);
  }
  const inUs = place.lat > 24 && place.lat < 50 && place.lng > -125 && place.lng < -66;
  const moons = useMemo(() => (week ? moonsOf(week.days.map((day) => day.day), week.offset) : []), [week]);
  const moonLine = moonText(moons, today, { salt: kind.salt });
  const lead = moons.find((entry) => entry.moon?.key) || moons[0];
  // The week's tides on one scale, so a big tide stands taller than a small one.
  const tideWeek = useMemo(() => {
    if (!tide.tides || !week?.days?.length) return null;
    const from = dayStart(week.days[0].day, tide.offset);
    const to = dayStart(week.days[week.days.length - 1].day, tide.offset) + 24 * 60 * 60 * 1000;
    return tideSpan(tide.tides.filter((one) => one.t >= from - 12 * 60 * 60 * 1000 && one.t < to + 12 * 60 * 60 * 1000));
  }, [tide.tides, tide.offset, week]);

  async function remove() {
    setRemoving(true); setRefused('');
    const result = await onRemove(place);
    // (Removed, the page is gone with it and there is nothing left here to set.)
    if (result?.error) { setRemoving(false); setConfirming(false); setRefused(result.error.message); }
  }

  const back = <Link className="text-link gauge-back" to="/forecast" onClick={onBack}>← All places</Link>;

  return <>
    {back}
    <div className="page-intro gauge-intro forecast-intro">
      <div>
        <span className="eyebrow">{kind.label.toUpperCase()} · THE WEEK AHEAD</span>
        <h1 ref={headingRef} tabIndex={-1}>{place.name}</h1>
        <p>{kind.blurb}.{week && week.sea !== null ? ` Water ${week.sea}°F.` : ''}{at ? ` Read at ${clockTime(at)}.` : ''}</p>
      </div>
    </div>

    <div className="gauge-view forecast-view">
      <section className="gauge-read forecast-read" aria-label="The best day">
        {!week && <h2 className="gauge-verdict is-quiet">{lost ? 'No forecast for this place' : (waiting ? 'Reading the forecast...' : 'No forecast for this place')}</h2>}
        {week && !best && <h2 className="gauge-verdict is-quiet">Nothing left to rate</h2>}
        {week && best && <>
          <h2 className="gauge-verdict">{best.level === 'no' || best.level === 'poor' ? 'No good day this week' : `Best day: ${dayName(best.day, today)}`}</h2>
          <p className="gauge-story">{dayText(best)}{best.early ? ' That is four or more days off: look again nearer the day.' : ''}</p>
        </>}
        {week && seaFailed && kind.waves && <p className="gauge-story">The wave forecast couldn't be read just now, so this is the wind and the rain alone.</p>}
        {week && kind.afloat && <p className="gauge-story">Rated for a small boat or a kayak. From the bank you can fish through more wind than this allows.</p>}
        {week && kind.rises && !gauge && <p className="gauge-story">Rated on the rain, which is all a forecast knows of a river. <Link to="/gauges">The gauges</Link> have what it is doing now.</p>}
        {kind.rises && gauge && <GaugeNow gauge={gauge} />}
      </section>

      <section className="gauge-chart-card forecast-days" aria-label="The week, day by day">
        {!week && <p className="month-empty gauge-note is-waiting" role="status">{lost ? 'The forecast couldn\'t be read.' : (waiting ? 'Reading the forecast...' : 'The forecast has nothing for this place.')}</p>}
        {week && <div className="forecast-sky">
          <TideStation tide={tide} bay={place.kind === 'bay'} />
          {tide.tides && <p className="forecast-tide-key"><span className="tide-key-running" aria-hidden="true" />Each day's curve is bright where the water runs hardest, between the turns, and shaded outside the fishing day. Touch it to read the water.</p>}
          {moonLine && <p className="forecast-moon"><MoonIcon moon={lead?.moon} size={16} /><span>{moonLine}</span></p>}
        </div>}
        {week && <ol>
          {week.days.map((day, index) => {
            const moon = moons[index]?.moon; const start = dayStart(day.day, tide.offset); const dayTides = tide.tides ? tidesOfDay(tide.tides, start) : null;
            const rainLine = day.level ? rainWhenText(day.rain, week.offset) : '';
            // (Rain most of the time is a reason no fact says; the rain line says it, so it isn't said twice.)
            const rainSaid = Boolean(rainLine && day.rain.mark);
            const unsaid = rainSaid && day.unsaidDry ? day.unsaidDry : day.unsaid;
            const facts = rainSaid ? day.marked.filter((fact) => !fact.rain) : day.marked;
            return <li key={day.day} className={best && best.day === day.day ? 'forecast-day is-best' : 'forecast-day'}>
            <span className="forecast-day-name"><strong>{dayName(day.day, today)}</strong><span>{dayName(day.day, today, { short: true })} {dateOf(day.day)}</span>
              {moon && (moon.key
                ? <span className="forecast-day-moon is-phase"><MoonIcon moon={moon} size={13} />{moon.name}</span>
                : <span className="forecast-day-moon" role="img" aria-label={moonSaid(moon)} title={moonSaid(moon)}><MoonIcon moon={moon} size={13} /></span>)}
            </span>
            <DayMark day={day} />
            <span className="forecast-day-read">
              <strong>{day.level ? `${levelOf(day.level).label} ${whenWords(day)}` : 'Over for today'}{day.early && <em> · early look</em>}</strong>
              {/* What holds the day at its level is marked in its facts, not said over again; a reason no fact says (fog, a river still up) keeps its own line. */}
              {day.level && day.level !== 'good' && unsaid.length > 0 && <span className="forecast-day-why">{listWords(unsaid).replace(/^./, (letter) => letter.toUpperCase())}.</span>}
              {facts.length > 0 && <span className="forecast-day-facts">{facts.map((fact, position) => <React.Fragment key={fact.text}>{position > 0 && ' · '}{fact.held ? <strong>{fact.text}</strong> : fact.text}</React.Fragment>)}</span>}
              {/* When it rains, said once: on a day with rain this line takes the place of the half's rain total among the facts. */}
              {rainLine && <span className={`forecast-day-rain${day.rain.mark ? '' : ' is-dry'}${(day.rain.mark ? day.rain.snow : day.rain.nightSnow) ? ' is-snow' : ''}`}><RainDrop mark={day.rain.mark || 'shower'} snow={day.rain.mark ? day.rain.snow : day.rain.nightSnow} size={12} />{rainLine}{day.rain.mark && day.rain.chance !== null ? <em> · {day.rain.chance}% chance</em> : null}</span>}
              {day.rain?.mark && <RainHours rain={day.rain} start={dayStart(day.day, week.offset)} light={day.light} />}
              {day.then && <span className="forecast-day-then">{thenText(day)}.</span>}
              {dayTides && dayTides.length > 0 && <span className="forecast-day-tides"><b>Tides</b> {tideHeightsText(dayTides, tide.offset)}</span>}
              {dayTides && dayTides.length > 0 && <TideCurve tides={tide.tides} start={start} offset={tide.offset} span={tideWeek} light={day.light} />}
              {!dayTides && tide.waiting && <span className="forecast-day-tides is-waiting"><b>Tides</b> ...</span>}
            </span>
          </li>; })}
        </ol>}
        {week && <Key />}
        {week && inUs && kind.salt && <p className="forecast-out"><a href={`https://forecast.weather.gov/MapClick.php?lat=${place.lat}&lon=${place.lng}`} target="_blank" rel="noopener noreferrer">The Weather Service's forecast for this spot {OUT_ARROW}</a></p>}
      </section>

      <Around place={place} month={monthOf(today || localDay(at || Date.now()))} logged={logged} />
    </div>

    {/* Which gauge is on this river: whoever added the place, or the admin, says. */}
    {kind.rises && canRemove && gauges.length > 0 && <label className="forecast-pair">The gauge on this river
      <select value={gauge ? gauge.site_no : ''} disabled={pairing} onChange={(event) => choose(event.target.value)}>
        <option value="">None</option>
        {gauges.map((one) => <option key={one.site_no} value={one.site_no}>{`${one.river} ${one.place || ''}`.trim()}</option>)}
      </select>
    </label>}

    <footer className="gauge-view-foot">
      {back}
      <span className="gauge-view-foot-note">
        <span><Credit /></span>
        {place.added_by_name && <span>Added by {place.added_by_name}</span>}
        {canRemove && !confirming && <button type="button" className="text-link" onClick={() => setConfirming(true)}>Remove</button>}
        {canRemove && confirming && <span className="gauge-remove-confirm">Remove it for the whole club? <button type="button" className="text-link" disabled={removing} onClick={remove}>{removing ? 'Removing...' : 'Yes, remove'}</button> <button type="button" className="text-link" disabled={removing} onClick={() => setConfirming(false)}>Keep it</button></span>}
        <button type="button" className="text-link gauge-refresh" disabled={busy} onClick={onRefresh}>{busy ? 'Reading...' : 'Refresh'}</button>
      </span>
      {refused && <p className="form-error gauge-refused" role="alert">{refused}</p>}
    </footer>
  </>;
}

export default function Forecast({ clock = Date.now, fetchImpl }) {
  const { user, isAdmin, listFishingPlaces, addFishingPlace, removeFishingPlace, listCrewCatches, listRiverGauges, setFishingPlaceGauge } = useAuth();
  const { placeId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [places, setPlaces] = useState(null);
  const [forecast, setForecast] = useState(null);
  const [problem, setProblem] = useState('');
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [only, setOnly] = useState(null);
  const [fish, setFish] = useState([]);
  // The provider hands out new functions on every render: read through a ref, so asking for
  // the list once doesn't turn into asking for it every time anything changes.
  const provider = useRef({});
  provider.current = { listFishingPlaces, addFishingPlace, removeFishingPlace, listCrewCatches, listRiverGauges, setFishingPlaceGauge };
  // The club's river gauges: a river on this list can be paired with the gauge on it.
  const [gauges, setGauges] = useState([]);
  const heading = useRef(null);
  const listScroll = useRef(0);
  const opened = useRef(null);

  useEffect(() => {
    let live = true;
    provider.current.listFishingPlaces().then((rows) => { if (live) setPlaces(rows || []); });
    // What the crew has been catching: a nicety, and never the reason the page fails.
    Promise.resolve(provider.current.listCrewCatches(dayPlus(localDay(clock()), -CREW_LOG_DAYS))).then((rows) => { if (live) setFish(foldCrewRows(rows)); }).catch(() => {});
    Promise.resolve(provider.current.listRiverGauges ? provider.current.listRiverGauges() : []).then((rows) => { if (live) setGauges(rows || []); }).catch(() => {});
    return () => { live = false; };
  }, [clock]);

  const load = useCallback(async (list, { force = false } = {}) => {
    const now = clock();
    if (!list.length) { setForecast({ byPlace: new Map(), at: now, seaFailed: false }); return; }
    const key = keyOf(list);
    if (!force && kept.key === key && kept.forecast && now - kept.forecast.at < FRESH_FOR_MINUTES * MINUTE) { setForecast(kept.forecast); return; }
    setBusy(true);
    try {
      const got = await fetchForecast(list, { now, fetchImpl });
      kept.key = key; kept.forecast = got;
      setForecast(got); setLost(false);
      setProblem(got.seaFailed && list.some((place) => kindOf(place.kind)?.waves) ? 'The wave forecast couldn\'t be read just now: the surf and ocean places are rated on wind and rain alone.' : '');
    } catch (failure) {
      setLost(true);
      setProblem(failure.message || 'The forecast couldn\'t be read. Try again in a little while.');
    } finally {
      setBusy(false);
    }
  }, [clock, fetchImpl]);

  useEffect(() => { if (places) load(places); }, [places, load]);

  // A forecast is good for an hour. A page left open reads it again by itself once it is
  // that old — a tab nobody is looking at waits, and catches up when it is looked at.
  useEffect(() => {
    if (!places || places.length === 0) return undefined;
    const check = () => { if (document.visibilityState !== 'hidden' && kept.forecast && clock() - kept.forecast.at >= FRESH_FOR_MINUTES * MINUTE) load(places, { force: true }); };
    const timer = setInterval(check, MINUTE);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, [places, load, clock]);

  // Going into a place starts at its top, with its name focused; coming back, the list is
  // where it was left, with the row that was opened focused. (Nothing else in the app does
  // anything about scroll on navigation, so this page does its own, as the gauges do.)
  useLayoutEffect(() => {
    if (placeId) { window.scrollTo(0, 0); heading.current?.focus({ preventScroll: true }); opened.current = placeId; return; }
    if (opened.current) {
      window.scrollTo(0, listScroll.current);
      document.getElementById(`forecast-row-${opened.current}`)?.focus({ preventScroll: true });
      opened.current = null;
    }
  }, [placeId]);

  // (A place keeps its row while the forecast is on its way, and if it never comes.)
  const reads = useMemo(() => (places || []).map((place) => ({ place, week: forecast ? readWeek(place, forecast.byPlace.get(place.id), { now: forecast.at }) : null })), [places, forecast]);
  const logged = useMemo(() => new Map(crewCatches(fish, { today: localDay(clock()) }).map((entry) => [entry.species, entry.count])), [fish, clock]);

  // On a page opened from the list, "All places" steps back to it: the phone's own Back then
  // leaves the forecast rather than going round again. Opened by its address, it is a link.
  function back(event) {
    if (location.state?.fromList) { event.preventDefault(); navigate(-1); }
  }

  async function add(fields) {
    const result = await provider.current.addFishingPlace(fields);
    if (!result.error && result.place) setPlaces((list) => [...(list || []), result.place]);
    return result;
  }

  async function pair(place, siteNo) {
    const result = await provider.current.setFishingPlaceGauge(place.id, siteNo || null);
    if (!result.error && result.place) setPlaces((list) => (list || []).map((one) => (one.id === place.id ? result.place : one)));
    return result;
  }

  async function remove(place) {
    const result = await provider.current.removeFishingPlace(place.id);
    if (result.error) return result;
    setPlaces((list) => (list || []).filter((one) => one.id !== place.id));
    if (location.state?.fromList) navigate(-1); else navigate('/forecast', { replace: true });
    return result;
  }

  if (placeId) {
    const selected = (places || []).find((place) => place.id === placeId);
    if (places === null) return <main className="content-shell gauges-page forecast-page is-river"><p className="month-empty" role="status">Pulling the club's places...</p></main>;
    if (!selected) return <main className="content-shell gauges-page forecast-page is-river">
      <Link className="text-link gauge-back" to="/forecast">← All places</Link>
      <div className="page-intro gauge-intro"><div><span className="eyebrow">THE WEEK AHEAD</span><h1 ref={heading} tabIndex={-1}>Not on the list</h1><p>That place isn't on the club's list. It may have been removed.</p></div></div>
    </main>;
    const read = reads.find((one) => one.place.id === placeId);
    return <main className="content-shell gauges-page forecast-page is-river">
      {problem && <p className="form-error gauge-problem" role="alert">{problem}</p>}
      <PlaceView key={selected.id} place={selected} week={read?.week || null} waiting={busy || (!forecast && !lost)} lost={lost} seaFailed={Boolean(forecast?.seaFailed)} at={forecast?.at || 0} logged={logged}
        busy={busy} canRemove={Boolean(isAdmin || (selected.added_by && selected.added_by === user?.id))} headingRef={heading} fetchImpl={fetchImpl}
        gauges={gauges} onPair={pair}
        onBack={back} onRefresh={() => load(places, { force: true })} onRemove={remove} />
    </main>;
  }

  const salty = (places || []).filter((place) => isSalt(place.kind)).length;
  const counts = { all: (places || []).length, salt: salty, fresh: (places || []).length - salty };
  const filter = counts.salt > 0 && counts.fresh > 0 ? only : null;
  const shown = reads.filter(({ place }) => !filter || (filter === 'salt') === isSalt(place.kind));
  const rated = shown.filter((read) => read.week);
  const today = rated[0]?.week.today || localDay(forecast?.at || clock());
  const columns = rated[0]?.week.days.map((day) => day.day) || [];
  const answer = weekAnswer(rated, { today });

  let summary = 'Reading the forecast...';
  if (places === null) summary = 'Pulling the club\'s places...';
  else if (places.length === 0) summary = 'No places on the club\'s list yet. Add the first one below.';
  else if (forecast && rated.length > 0) summary = answerText(answer, { one: rated.length === 1 ? rated[0].place.name : '' });
  else if (lost) summary = 'The forecast isn\'t answering right now.';
  else if (forecast && !busy) summary = 'The forecast has nothing for these places.';

  // What is usually around this month, across the places on show, and what the crew has logged.
  const month = monthOf(today);
  const aroundIn = (salt) => { const seen = []; for (const { place } of shown) if (isSalt(place.kind) === salt) for (const entry of speciesForPlace(place, month)) if (!seen.includes(entry.label)) seen.push(entry.label); return seen; };
  const saltFish = aroundIn(true); const freshFish = aroundIn(false);
  const crewLine = crewCatches(fish, { today: localDay(clock()) }).slice(0, 4);
  // The week's moon, on the first place's own days (the club's waters share a clock, near enough).
  const moons = moonsOf(columns, rated[0]?.week.offset || 0);
  const moonByDay = new Map(moons.map((entry) => [entry.day, entry.moon]));
  const moonLine = moonText(moons, today, { salt: shown.some(({ place }) => isSalt(place.kind)) });
  const leadMoon = (moons.find((entry) => entry.moon?.key) || moons[0])?.moon;

  return <main className="content-shell gauges-page forecast-page">
    <div className="page-intro" data-tour="forecast-intro">
      <div>
        <span className="eyebrow">THE WEEK AHEAD</span>
        <h1>When to fish</h1>
        <div role="status">
          <p className="gauge-summary">{summary}</p>
          {rated.length > 0 && (saltFish.length > 0 || freshFish.length > 0) && <p className="gauge-water forecast-season">
            Usually around in {monthName(month)}: {[saltFish.length > 0 && `${listWords(saltFish.slice(0, 4))} in the salt`, freshFish.length > 0 && `${listWords(freshFish.slice(0, 4))} in fresh water`].filter(Boolean).join('; ')}.
          </p>}
          {rated.length > 0 && crewLine.length > 0 && <p className="gauge-water forecast-crew">The crew's last {CREW_LOG_DAYS} days: {crewLine.map((entry) => `${entry.species} ×${entry.count}`).join(', ')}.</p>}
          {rated.length > 0 && moonLine && <p className="gauge-water forecast-moon"><MoonIcon moon={leadMoon} size={15} /><span>{moonLine}</span></p>}
        </div>
      </div>
      <FishIllustration species="stripedbass" className="intro-sticker" />
    </div>

    {problem && <p className="form-error gauge-problem" role="alert">{problem}</p>}

    {places && places.length > 0 && <>
      {counts.salt > 0 && counts.fresh > 0 && <div className="gauge-tools"><WaterFilter counts={counts} only={filter} onPick={setOnly} /></div>}

      <div className="river-list forecast-list">
        {columns.length > 0 && <div className="forecast-list-head" aria-hidden="true"><span>Place</span><span className="forecast-row-week">{columns.map((day) => <span key={day} className="forecast-cell"><em>{dayName(day, today, { short: true })}</em><b>{dateOf(day)}</b>{moonByDay.get(day)?.key && <MoonIcon moon={moonByDay.get(day)} size={11} />}</span>)}</span><span>Best day</span><span /></div>}
        <ul aria-label="Places">
          {shown.map(({ place, week }) => <PlaceRow key={place.id} place={place} week={week} columns={columns} today={today} waiting={busy || (!forecast && !lost)} onOpen={() => { listScroll.current = window.scrollY; }} />)}
        </ul>
      </div>
      {columns.length > 0 && <Key />}
      <p className="gauge-read-at"><span className="forecast-read-at"><span>{forecast?.at && rated.length > 0 ? `Read at ${clockTime(forecast.at)}` : 'Not read yet'}</span><Credit /></span> <button type="button" className="text-link gauge-refresh" disabled={busy} onClick={() => load(places, { force: true })}>{busy ? 'Reading...' : 'Refresh'}</button></p>
      <Sources />
    </>}

    {places !== null && <AddPlace places={places} gauges={gauges} onAdd={add} />}
  </main>;
}
