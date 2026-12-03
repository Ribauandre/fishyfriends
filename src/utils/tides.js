// The tides at a salt-water place on the forecast page (Water > Forecast): each day's highs
// and lows, from the U.S. tide tables. They are NOAA's predictions (the Center for
// Operational Oceanographic Products and Services), read in the browser when a place's page
// is opened — no key, nothing stored, and like the forecast not the club's data: the request
// names a tide station and a date and says nothing of the member.
//
// A prediction belongs to a station, not to a point on a map, so a place reads one near it:
// found here, from a table of NOAA's stations carried with the app
// (src/assets/tideStations.json, rebuilt by scripts/tideStations.mjs), loaded only when a
// salt-water place is opened.
//
// WHICH one is the hard part, and the first cut got it wrong. It took the nearest, and the
// station nearest Island Beach State Park's surf is a mile away on the bay side of the
// island, where the tide turns three hours after it does on the beach. Distance can't see
// that; time can. The table carries, for each station, when its tide turns on one clock for
// all of them (`turn`), and near a place the stations sort themselves by it: the open coast
// turns first, the bays behind it an hour or five later. So:
//
//   - a bay reads the nearest station (its pin is on the water it is asking about);
//   - a beach or an ocean place reads the nearest too, UNLESS that one turns more than
//     LATE_MINUTES after the first station within TURN_REACH_MILES — the mark of a bay behind
//     the beach — and then it reads the nearest that turns within SAME_WATER_MINUTES of the
//     first.
//
// It is a rule of thumb and has a known blind spot: where two seas with different clocks
// come within a few miles of each other (the two ends of the Cape Cod Canal), "first" is the
// other sea. Where the stations in reach are spread over more than half a tide the rule
// takes that for two seas and stands down, but it can't always tell. So the page always says
// which station it is reading, how far off it is and how long after the first its tide
// turns, says so when it has passed over the nearest, and lets the reader pick another:
// nobody knows their water worse than a rule does.
//
// The tables cover the United States and its territories. A place with no station within
// NEAR_MILES has no tides to show, and says so.

export const TIDES_API = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
export const NEAR_MILES = 20;
// The moon's half day in minutes (the twice-a-day tide's period), which `turn` is counted round.
export const HALF_DAY = 745.236;
export const TURN_REACH_MILES = 15;
export const LATE_MINUTES = 45;
export const SAME_WATER_MINUTES = 30;
const HOUR = 60 * 60 * 1000;
const EARTH_MILES = 3958.8;

export class TideError extends Error {
  constructor(message, status) { super(message); this.name = 'TideError'; this.status = status || 0; }
}

// NOAA's stations as { id, name, lat, lng }, once a visit. (A chunk of its own: a member who
// never opens a salt-water place never downloads it.)
let table = null;
export function loadStations() {
  if (!table) {
    table = import('../assets/tideStations.json')
      .then((module) => (module.default || module).map(([id, name, lat, lng, turn = null]) => ({ id, name, lat, lng, turn })))
      .catch((problem) => { table = null; throw problem; });
  }
  return table;
}

const rad = (degrees) => (degrees * Math.PI) / 180;
export function milesBetween(a, b) {
  const lat = rad(b.lat - a.lat);
  const lng = rad(b.lng - a.lng);
  const h = Math.sin(lat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(lng / 2) ** 2;
  return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

const roundTheClock = (minutes) => ((minutes % HALF_DAY) + HALF_DAY) % HALF_DAY;

// Every station within reach of a place, nearest first, each with how far off it is
// (`miles`, to the tenth) and how long after the first of them its tide turns (`later`, in
// minutes; null for a station with no time of turning — a once-a-day tide, as on the Gulf —
// and for all of them where there is no saying which is first).
//
// "First" is found on the circle the tide goes round: the stations within TURN_REACH_MILES
// bunch along an arc of it, the longest empty stretch is the gap between one tide and the
// next, and the first station after that gap is the first to turn. If the bunch covers more
// than half the circle there is no telling a late bay from an early one, or these are two
// seas: nobody is first.
function withinReach(place, stations, within) {
  const here = { lat: Number(place?.lat), lng: Number(place?.lng) };
  if (!Number.isFinite(here.lat) || !Number.isFinite(here.lng)) return [];
  const near = [];
  for (const station of stations || []) {
    // (A quick box first: most of three and a half thousand stations are oceans away.)
    if (Math.abs(station.lat - here.lat) > 1 || Math.abs(station.lng - here.lng) > 2) continue;
    const miles = milesBetween(here, station);
    if (miles <= within) near.push({ ...station, turn: Number.isFinite(station.turn) ? station.turn : null, miles: Math.round(miles * 10) / 10 });
  }
  near.sort((a, b) => a.miles - b.miles || (a.id < b.id ? -1 : 1));
  const turns = near.filter((station) => station.turn !== null && station.miles <= TURN_REACH_MILES).map((station) => station.turn).sort((a, b) => a - b);
  let first = null;
  if (turns.length) {
    let widest = -1;
    turns.forEach((turn, index) => {
      // (Sorted, so the stretch before the earliest runs back round the circle to the latest.)
      const gap = index === 0 ? turn + HALF_DAY - turns[turns.length - 1] : turn - turns[index - 1];
      if (gap > widest) { widest = gap; first = turn; }
    });
    if (HALF_DAY - widest > HALF_DAY / 2) first = null;
  }
  return near.map((station) => ({ ...station, later: first === null || station.turn === null ? null : Math.round(roundTheClock(station.turn - first)) }));
}

// The station a place reads unless told another (the rule at the top of this file).
function chosen(place, reach) {
  if (!reach.length) return null;
  const nearest = reach[0];
  const openWater = place?.kind === 'surf' || place?.kind === 'ocean';
  if (!openWater || nearest.later === null || nearest.later <= LATE_MINUTES) return nearest;
  return reach.find((station) => station.later !== null && station.later <= SAME_WATER_MINUTES && station.miles <= TURN_REACH_MILES) || nearest;
}

// The stations a place might read, nearest first: the nearest `count` within `within` miles,
// and the one the place reads by default if that is farther off than those. More than one
// because no rule knows the reader's water: the page reads `stationFor`'s and offers the rest.
export function nearStations(place, stations, { within = NEAR_MILES, count = 5 } = {}) {
  const reach = withinReach(place, stations, within);
  const listed = reach.slice(0, count);
  const pick = chosen(place, reach);
  if (pick && count > 1 && !listed.some((station) => station.id === pick.id)) listed.push(pick);
  return listed;
}
export const stationFor = (place, stations, { within = NEAR_MILES } = {}) => chosen(place, withinReach(place, stations, within));

// How long after the first station near a place a station's tide turns, in words: "first to
// turn", "25 min later", "3 h later". To the quarter hour past an hour — the figure is an
// average over a fortnight, and a tide doesn't keep it to the minute.
export function laterText(minutes) {
  if (!Number.isFinite(minutes)) return '';
  return minutes < 8 ? 'first to turn' : `${spanText(minutes)} later`;
}
// A stretch of time between two tides turning: "25 min", "1 h 15", "3 h".
export function spanText(minutes) {
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 53) return `${Math.max(5, Math.round(minutes / 5) * 5)} min`;
  const quarters = Math.round(minutes / 15);
  const hours = Math.floor(quarters / 4);
  return `${hours} h${quarters % 4 ? ` ${(quarters % 4) * 15}` : ''}`;
}

// Which station a reader picked for a place, on this device: a way of looking at the page,
// like the gauges' chart settings, not something the club keeps.
const PICKED_KEY = 'fishyfriends:tide-stations';
export function recallStation(placeId) {
  try { const picked = JSON.parse(window.localStorage.getItem(PICKED_KEY) || '{}'); return typeof picked[placeId] === 'string' ? picked[placeId] : ''; } catch (storageError) { return ''; }
}
export function rememberStation(placeId, stationId) {
  try {
    const picked = JSON.parse(window.localStorage.getItem(PICKED_KEY) || '{}');
    const entries = Object.entries({ ...picked, [placeId]: String(stationId) }).slice(-60);
    window.localStorage.setItem(PICKED_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch (storageError) { /* nothing to keep */ }
}

const pad = (value) => String(value).padStart(2, '0');
const gmtDay = (ms) => { const date = new Date(ms); return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`; };

// A station's highs and lows from `startMs` for `days` days: [{ t, high, feet }], in order.
// `t` is an instant (the tables are asked for in GMT and the page puts them on the place's
// own clock); `feet` is above the station's mean lower low water. The answer starts a GMT
// day early and runs a day over, so the first and last days' curves have the tide either
// side of them to run from (`tideAt` draws between two turns, and a day's first water
// comes from the last turn before midnight).
export async function fetchTides(stationId, startMs, { days = 9, fetchImpl, timeout = 25000 } = {}) {
  const station = String(stationId || '');
  if (!/^[A-Za-z0-9]{4,12}$/.test(station) || !Number.isFinite(startMs)) return [];
  const url = `${TIDES_API}?product=predictions&begin_date=${gmtDay(startMs - 24 * HOUR)}&range=${(days + 2) * 24}&datum=MLLW&station=${station}&time_zone=gmt&units=english&interval=hilo&format=json`;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;
  let response;
  try {
    const request = fetchImpl || window.fetch.bind(window);
    response = await request(url, controller ? { signal: controller.signal } : {});
  } catch (problem) {
    throw new TideError('Couldn\'t reach the tide tables. Check your connection and try again.', 0);
  } finally {
    if (timer) clearTimeout(timer);
  }
  let body = null;
  try { body = await response.json(); } catch (problem) { body = null; }
  if (!response.ok || !body || body.error) throw new TideError('The tide tables have nothing for this station just now.', response.status);
  return (body.predictions || [])
    .map((row) => ({ t: Date.parse(`${String(row.t).replace(' ', 'T')}:00Z`), high: row.type === 'H', feet: Number(row.v) }))
    .filter((tide) => Number.isFinite(tide.t) && Number.isFinite(tide.feet))
    .sort((a, b) => a.t - b.t);
}

// The tides of one day at a place: `startMs` is the first instant of that day there.
export const tidesOfDay = (tides, startMs) => (tides || []).filter((tide) => tide.t >= startMs && tide.t < startMs + 24 * HOUR);

// "6:42 AM", on the place's own clock (`offsetSeconds` is its distance from UTC).
export function clockAt(ms, offsetSeconds = 0) {
  const date = new Date(ms + offsetSeconds * 1000);
  const hour = date.getUTCHours();
  return `${hour % 12 === 0 ? 12 : hour % 12}:${pad(date.getUTCMinutes())} ${hour < 12 ? 'AM' : 'PM'}`;
}
// "High 6:42 AM", and a day's worth strung together.
export const tideText = (tide, offsetSeconds = 0) => `${tide.high ? 'High' : 'Low'} ${clockAt(tide.t, offsetSeconds)}`;
export const tidesText = (tides, offsetSeconds = 0) => (tides || []).map((tide) => tideText(tide, offsetSeconds)).join(' · ');

// The first instant of a calendar day ('YYYY-MM-DD') at a place.
export const dayStart = (day, offsetSeconds = 0) => { const [year, month, date] = String(day).split('-').map(Number); return Date.UTC(year, month - 1, date) - offsetSeconds * 1000; };

// --- The curve between the turns ----------------------------------------------------------
// NOAA's tables give the turns: each high and low, when and how high. Between two of them the
// water is drawn the way the tide tables' own instructions work out a height between the
// turns (NOAA's "Table 3"): a half cosine from one to the next, slack at each turn and
// running hardest halfway. It is a drawing between the published turns, not a second
// prediction, and it is the shape the rule of twelfths counts out by hand.

// The height of the water at instant `t`, in feet, or null outside the turns in hand.
export function tideAt(tides, t) {
  const list = tides || [];
  for (let index = 1; index < list.length; index += 1) {
    const from = list[index - 1];
    const to = list[index];
    if (t < from.t || t > to.t) continue;
    const share = to.t === from.t ? 0 : (t - from.t) / (to.t - from.t);
    return from.feet + (to.feet - from.feet) * (1 - Math.cos(Math.PI * share)) / 2;
  }
  return null;
}
// Is the water rising or falling at `t`: 'rising', 'falling', or '' outside the turns.
export function tideHeading(tides, t) {
  const list = tides || [];
  const next = list.find((tide) => tide.t > t);
  const index = next ? list.indexOf(next) : -1;
  if (index < 1) return '';
  return next.high ? 'rising' : 'falling';
}
// The lowest and highest water of a stretch of turns, for drawing a week of days on one scale
// (so a big tide at the full moon looks bigger than a small one at the quarter).
export function tideSpan(tides) {
  const heights = (tides || []).map((tide) => tide.feet).filter(Number.isFinite);
  if (!heights.length) return null;
  return { low: Math.min(...heights), high: Math.max(...heights) };
}
// "4.6 ft", "-0.3 ft": to the tenth, as NOAA's own tables print them.
export const feetText = (feet) => `${(Math.round(feet * 10) / 10).toFixed(1).replace(/^-0\.0$/, '0.0')} ft`;
// "High 6:42 AM 4.6 ft", and a day's worth strung together.
export const tideHeightText = (tide, offsetSeconds = 0) => `${tideText(tide, offsetSeconds)} ${feetText(tide.feet)}`;
export const tideHeightsText = (tides, offsetSeconds = 0) => (tides || []).map((tide) => tideHeightText(tide, offsetSeconds)).join(' · ');
