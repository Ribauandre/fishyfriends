// Rebuilds src/assets/tideStations.json: every station NOAA publishes tide predictions for,
// as [id, name, latitude, longitude, turn], so the forecast page can find the right one for a
// salt-water place without asking anybody (utils/tides.js). NOAA's own list is two and a
// half megabytes of things the page has no use for; this is the five it needs, a few
// thousand rows.
//
// `turn` is WHEN a station's tide turns, against one clock for every station: the average
// time of its high water and its low water (the low brought back half a tide), in minutes
// counted round the moon's half day (745 of them). It is only ever compared between stations
// a few miles apart, and what it tells them apart by is the thing nearness can't see — the
// station on the ocean side of a barrier island turns three hours before the one a mile
// away on the bay side. A beach wants the first, and the page picks it (utils/tides.js,
// `stationFor`).
//
// Where it comes from: a reference station's own predictions for a fortnight from T0 (one
// request a station, about 1,260 of them), averaged round the circle so a spring-neap cycle
// cancels out; a subordinate station is its reference plus NOAA's own offsets for it, which
// are in the list (the high's and the low's, averaged: one of the two is now and then given
// with the wrong sign, and the average is half as wrong). A station whose high waters don't
// keep the moon's time (a once-a-day tide, as on parts of the Gulf) has no `turn` (null),
// and the page falls back to the nearest.
//
// Stations come and go a few a year. Run it when a place's tides stop answering; it takes a
// few minutes:
//
//   node scripts/tideStations.mjs
//
// (Behind a proxy: NODE_USE_ENV_PROXY=1 node scripts/tideStations.mjs)
import { writeFile } from 'node:fs/promises';

const LIST = 'https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions&expand=tidepredoffsets';
const TABLES = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
const target = new URL('../src/assets/tideStations.json', import.meta.url);
// The moon's half day (the M2 tide), in minutes; the fortnight the averages are taken over.
export const HALF_DAY = 745.236;
const T0 = Date.UTC(2026, 0, 1);
const FORTNIGHT_HOURS = 15 * 24;
// How tightly a station's high waters have to keep the moon's time for `turn` to mean
// anything (1 is to the minute; a twice-a-day coast is over 0.9, a once-a-day one well under).
const STEADY = 0.75;
const AT_ONCE = 5;

async function answer(url, tries = 4) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(40000) });
      // (A station with nothing to predict answers 400 with a reason: that is an answer.)
      if (response.ok || response.status === 400) return await response.json();
      throw new Error(`HTTP ${response.status}`);
    } catch (problem) {
      if (attempt >= tries) throw problem;
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
  }
}

// Times round the half day as one average: { at, steady } — minutes in [0, HALF_DAY), and how
// tightly they keep to it (1 is to the minute).
function roundTheClock(times, shift = 0) {
  let x = 0; let y = 0;
  for (const minutes of times) { const angle = (2 * Math.PI * (((minutes - shift) % HALF_DAY) + HALF_DAY)) / HALF_DAY; x += Math.cos(angle); y += Math.sin(angle); }
  return { at: ((Math.atan2(y, x) / (2 * Math.PI)) * HALF_DAY + HALF_DAY) % HALF_DAY, steady: times.length ? Math.hypot(x, y) / times.length : 0 };
}

// When a station's tide turns, from its own predictions: the average time of its highs, and
// of its lows brought back half a tide, round the half day. Null where they don't keep that time.
async function turnOf(id) {
  const body = await answer(`${TABLES}?product=predictions&begin_date=20260101&range=${FORTNIGHT_HOURS}&datum=MLLW&station=${id}&time_zone=gmt&units=english&interval=hilo&format=json`);
  // (No table at all is a busy moment at NOAA more often than a station with none: have it asked again.)
  if (!Array.isArray(body.predictions)) throw new Error('no predictions');
  const times = (type) => body.predictions.filter((row) => row.type === type).map((row) => (Date.parse(`${row.t.replace(' ', 'T')}:00Z`) - T0) / 60000).filter(Number.isFinite);
  const highs = times('H'); const lows = times('L');
  if (highs.length < 10) return null;
  const high = roundTheClock(highs);
  if (high.steady < STEADY) return null;
  const low = lows.length >= 10 ? roundTheClock(lows, HALF_DAY / 2) : null;
  if (!low || low.steady < STEADY) return high.at;
  // The two as one: halfway between them, the short way round.
  const apart = ((((low.at - high.at) + HALF_DAY / 2) % HALF_DAY) + HALF_DAY) % HALF_DAY - HALF_DAY / 2;
  return (((high.at + apart / 2) % HALF_DAY) + HALF_DAY) % HALF_DAY;
}

const { stations = [] } = await answer(LIST);
const usable = stations.filter((station) => /^[A-Za-z0-9]{4,12}$/.test(String(station.id)) && Number.isFinite(Number(station.lat)) && Number.isFinite(Number(station.lng)) && String(station.name || '').trim());
if (usable.length < 2000) { console.error(`Only ${usable.length} stations came back: not written.`); process.exit(1); }

// Reference stations first, a few at a time.
const turns = new Map();
const references = usable.filter((station) => station.type !== 'S');
let next = 0;
const unread = [];
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (next < references.length) {
    const station = references[next]; next += 1;
    // eslint-disable-next-line no-await-in-loop
    try { turns.set(String(station.id), await turnOf(station.id)); } catch (problem) { unread.push(station); }
    if (next % 100 === 0) console.log(`${next} of ${references.length} reference stations read...`);
  }
}));
// A second go, one at a time, at whatever a busy moment dropped.
let failed = 0;
for (const station of unread) {
  // eslint-disable-next-line no-await-in-loop
  try { turns.set(String(station.id), await turnOf(station.id)); } catch (problem) { failed += 1; turns.set(String(station.id), null); }
}
// More than a few that couldn't be read is a bad connection, not NOAA: don't write half a table.
if (failed > references.length * 0.02) { console.error(`${failed} reference stations couldn't be read: not written. Try again.`); process.exit(1); }

const round = (value) => Math.round(Number(value) * 1000) / 1000;
const rows = usable.map((station) => {
  let turn = null;
  if (station.type === 'S') {
    const offsets = station.tidepredoffsets || {};
    const reference = turns.get(String(offsets.refStationId));
    const behind = [offsets.timeOffsetHighTide, offsets.timeOffsetLowTide].filter((value) => value !== null && value !== '' && Number.isFinite(Number(value))).map(Number);
    if (typeof reference === 'number' && behind.length) turn = (((reference + behind.reduce((sum, value) => sum + value, 0) / behind.length) % HALF_DAY) + HALF_DAY) % HALF_DAY;
  } else {
    turn = turns.get(String(station.id)) ?? null;
  }
  return [String(station.id), String(station.name).trim().replace(/\s+/g, ' ').slice(0, 80), round(station.lat), round(station.lng), turn === null ? null : Math.round(turn) % 745];
}).sort((a, b) => (a[0] < b[0] ? -1 : 1));

// One station a line: a new one, or one that has gone, is one line of the next diff.
await writeFile(target, `[\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n]\n`);
console.log(`${rows.length} tide stations written; ${rows.filter((row) => row[4] === null).length} with no time of turning (${failed} couldn't be read).`);
