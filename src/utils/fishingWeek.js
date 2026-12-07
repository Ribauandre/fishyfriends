// What a week's forecast means to somebody deciding which day to go fishing, and where.
// Everything here is plain arithmetic on what utils/fishingForecast.js reads from Open-Meteo,
// hour by hour — the wind and its gusts, the rain, the sky, the air and, off the coast, the
// waves — and every rule is written down where it is applied, so the page can say where its
// words come from.
//
// None of it knows a boat, a beach or a river. It can't see the tide, a sandbar, a boat ramp
// or the colour of the water, and a forecast five days out is a guess. It is a read of the
// forecast, said plainly, for somebody who will still look out of the window and at the
// marine forecast before they leave the dock.

import { KINDS, kindOf } from './fishingKinds';
import { rainOfDay } from './rainTimes';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// --- The kinds of water ---------------------------------------------------------------------
// Five of them, each saying what it is judged on (utils/fishingKinds.js, where the list lives
// so that the provider can check a new place's kind without carrying this whole file).
export { KINDS, kindOf };

// --- The verdict ----------------------------------------------------------------------------
// Four words, best to worst. "Stay home" is kept for what is dangerous rather than merely
// unpleasant: thunderstorms, small-craft wind and seas, surf at the Weather Service's own
// high-surf line, flood water.
export const LEVELS = [
  { key: 'good', label: 'Good', rank: 3 },
  { key: 'fair', label: 'Fair', rank: 2 },
  { key: 'poor', label: 'Poor', rank: 1 },
  { key: 'no', label: 'Stay home', rank: 0 },
];
const LEVEL = Object.fromEntries(LEVELS.map((level) => [level.key, level]));
export const levelOf = (key) => LEVEL[key] || null;
const rank = (key) => (LEVEL[key] ? LEVEL[key].rank : -1);
const worse = (a, b) => (rank(a) <= rank(b) ? a : b);

// Each table is read top down: the first line a number reaches is its level.
//
// Wind, for somebody afloat in a small boat or a kayak (ocean, bay, lake). The steps are the
// Beaufort scale's, as the Weather Service describes them: up to 12 mph (force 3) crests only
// begin to break; 13 to 18 (force 4) brings "fairly frequent white horses"; 19 to 24 (force
// 5) "many white horses" and "crested wavelets on inland waters"; from 25 (force 6) "large
// waves begin to form". The Weather Service's small craft advisory for New Jersey's coast is
// a sustained wind or frequent gusts of 25 knots (29 mph); its marine weather statement
// starts at gusts around 30 knots (34 mph).
//
// Gusts get their own, higher lines. The forecast's gust is the hardest puff an hour could
// throw, and on a mild afternoon it runs at two or three times the wind: a 6 mph day with a
// 21 mph gust in it is still a 6 mph day. So a gust only counts where it is a wind in its own
// right — 24 mph, then the advisory's 29, then the statement's 34.
const WIND_AFLOAT = [[25, 'no'], [19, 'poor'], [13, 'fair']];
const GUST_AFLOAT = [[34, 'no'], [29, 'poor'], [24, 'fair']];
// On foot (surf, river) the wind is in the cast and the line, not under the hull: a step
// more of it at each level, and home only when it gusts to a gale (34 knots, 39 mph).
const WIND_ASHORE = [[32, 'no'], [22, 'poor'], [15, 'fair']];
const GUST_ASHORE = [[39, 'no'], [34, 'poor'], [28, 'fair']];
// Waves, in feet, as the forecast gives them for open water off the place (the "significant"
// height: the average of the biggest third, so the odd one is half as big again). By boat,
// 5 ft is the same small craft advisory. From the beach, 8 ft is the Weather Service's high
// surf advisory, and surf anglers' own rule of thumb is that it gets hard to hold bottom and
// unsafe to wade somewhere past 4 to 5 ft.
const SEAS_OCEAN = [[5, 'no'], [4, 'poor'], [3, 'fair']];
const SEAS_SURF = [[8, 'no'], [5, 'poor'], [3, 'fair']];
// Rain, in inches over the half of the day being read. Fish don't mind it. Half an inch in
// a morning is a soaking; rain in most of the hours is a day in oilskins.
const SOAKING = 0.5;
// A river's trouble is the rain that has already fallen. The page can't see the river, so it
// counts: half an inch in a day is taken as enough to bring a stream up and colour it, an
// inch as enough to put it out for the day, two as flood water. These are the page's own
// rule of thumb, not a river's — a spring creek shrugs off what blows out a freestone
// brook — which is why a river's page sends its reader to the gauge.
const RISE = [[2, 'no'], [1, 'poor'], [0.5, 'fair']];
const RISE_TWO_DAYS = 1;

const stepFor = (table, value) => {
  if (value === null || value === undefined) return 'good';
  const hit = table.find(([limit]) => value >= limit);
  return hit ? hit[1] : 'good';
};
const firstStep = (table) => table[table.length - 1][0];

// WMO weather codes, as Open-Meteo gives them.
const THUNDER = new Set([95, 96, 99]);
const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const ICE = new Set([56, 57, 66, 67]);
const FOG = new Set([45, 48]);

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (degrees) => (degrees === null || degrees === undefined || Number.isNaN(degrees) ? '' : COMPASS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8]);

const numbers = (hours, key) => hours.map((hour) => hour[key]).filter((value) => typeof value === 'number' && Number.isFinite(value));
const mean = (list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : null);
const halfFoot = (feet) => Math.round(feet * 2) / 2;

// --- What a stretch of hours comes to ---------------------------------------------------------
// The numbers the page shows for a morning, an afternoon or a day, rounded as it shows them:
// a level is always judged on the number beside it, never on a decimal nobody can see.
export function measure(hours) {
  if (!hours || hours.length === 0) return null;
  const winds = numbers(hours, 'wind');
  const gusts = numbers(hours, 'gust');
  const temps = numbers(hours, 'temp');
  const waves = numbers(hours, 'waves');
  const periods = numbers(hours, 'period');
  const seas = numbers(hours, 'sea');
  const rains = numbers(hours, 'rain');
  // Which way it blows from: the average of the hours' winds as arrows, so a strong hour
  // counts for more than a light one and 350° and 10° average to north, not south.
  let east = 0; let north = 0;
  for (const hour of hours) {
    if (typeof hour.wind !== 'number' || typeof hour.dir !== 'number') continue;
    east += hour.wind * Math.sin((hour.dir * Math.PI) / 180);
    north += hour.wind * Math.cos((hour.dir * Math.PI) / 180);
  }
  const codes = hours.map((hour) => hour.code);
  return {
    hours: hours.length,
    wind: winds.length ? Math.round(mean(winds)) : null,
    gust: gusts.length ? Math.round(Math.max(...gusts)) : null,
    from: east || north ? compass((Math.atan2(east, north) * 180) / Math.PI) : '',
    rain: rains.length ? Math.round(rains.reduce((sum, value) => sum + value, 0) * 100) / 100 : null,
    wetHours: rains.filter((value) => value >= 0.01).length,
    chance: numbers(hours, 'chance').reduce((most, value) => Math.max(most, value), 0),
    thunder: codes.some((code) => THUNDER.has(code)),
    frozen: codes.some((code) => ICE.has(code)) ? 'ice' : (codes.filter((code) => SNOW.has(code)).length >= 2 ? 'snow' : null),
    fogHours: codes.filter((code) => FOG.has(code)).length,
    low: temps.length ? Math.round(Math.min(...temps)) : null,
    high: temps.length ? Math.round(Math.max(...temps)) : null,
    waves: waves.length ? halfFoot(Math.max(...waves)) : null,
    period: periods.length ? Math.round(mean(periods)) : null,
    sea: seas.length ? Math.round(mean(seas)) : null,
  };
}

// --- What holds a stretch back ----------------------------------------------------------------
// Every rule that applies to a kind of water, each giving its own level; the stretch is as
// good as the worst of them. `before` is the rain that had fallen by the end of the stretch
// ({ day, twoDays }, inches), which only a river is judged on.
export function limitsFor(kindKey, m, before = {}) {
  const kind = kindOf(kindKey);
  if (!kind || !m) return [];
  const limits = [];
  const add = (what, level) => { if (level !== 'good') limits.push({ what, level }); };
  add('wind', stepFor(kind.afloat ? WIND_AFLOAT : WIND_ASHORE, m.wind));
  add('gust', stepFor(kind.afloat ? GUST_AFLOAT : GUST_ASHORE, m.gust));
  if (kind.waves) add('waves', stepFor(kind.key === 'surf' ? SEAS_SURF : SEAS_OCEAN, m.waves));
  // "If thunderstorms are forecast, do not go out" is the Weather Service's own advice to
  // small boats, and nowhere outside is safe in one.
  if (m.thunder) add('thunder', 'no');
  if (m.rain !== null && m.rain >= SOAKING) add('rain', 'poor');
  else if (m.rain !== null && m.rain >= 0.1 && m.wetHours * 2 >= m.hours) add('rain', 'fair');
  if (m.frozen === 'ice') add('ice', 'poor');
  else if (m.frozen === 'snow') add('snow', 'fair');
  // Fog is a boat's problem (the inlet, the channel, the other boats), not a wader's.
  if (kind.afloat && m.fogHours >= 2) add('fog', 'fair');
  if (m.high !== null && m.high < 32) add('cold', 'fair');
  if (kind.rises) {
    const byDay = stepFor(RISE, before.day ?? null);
    add('rise', byDay === 'good' && (before.twoDays ?? 0) >= RISE_TWO_DAYS ? 'fair' : byDay);
  }
  return limits;
}

// How hard a stretch leans on its limits: 1 is the edge of "fair", less is calmer. Only for
// putting two days of the same level in order ("the calmer of the two"), never shown. It is
// the limit leant on hardest, with a little of all the others so that two days alike in
// that one are still told apart.
function strainOf(kindKey, m) {
  const kind = kindOf(kindKey);
  if (!kind || !m) return Infinity;
  const parts = [
    (m.wind ?? 0) / firstStep(kind.afloat ? WIND_AFLOAT : WIND_ASHORE),
    (m.gust ?? 0) / firstStep(kind.afloat ? GUST_AFLOAT : GUST_ASHORE),
    kind.waves ? (m.waves ?? 0) / firstStep(kind.key === 'surf' ? SEAS_SURF : SEAS_OCEAN) : 0,
    m.hours ? (m.wetHours / m.hours) * 2 : 0,
    (m.rain ?? 0) / SOAKING,
  ];
  return Math.max(...parts) + parts.reduce((sum, part) => sum + part, 0) / 100;
}

// --- Said in words --------------------------------------------------------------------------
const inches = (value) => `${value < 1 ? Math.round(value * 100) / 100 : Math.round(value * 10) / 10} in`;
const feet = (value) => `${value} ft`;
// A gust is worth a word when it is a different wind from the average — ten more, or enough
// to be a level by itself — and a wind at all (a 12 mph puff on a calm day is not).
const gusty = (m, kind) => m.gust !== null && m.wind !== null && m.gust >= 15 && (m.gust - m.wind >= 10 || m.gust >= firstStep(kind.afloat ? GUST_AFLOAT : GUST_ASHORE));

export function windText(m, kindKey = 'bay') {
  const kind = kindOf(kindKey) || kindOf('bay');
  if (!m || m.wind === null) return '';
  const blowing = m.wind < 4 ? 'Calm' : `Wind ${m.from ? `${m.from} ` : ''}${m.wind} mph`;
  return gusty(m, kind) ? `${blowing}, gusts ${m.gust}` : blowing;
}
export function wavesText(m, kindKey) {
  if (!m || m.waves === null || !kindOf(kindKey)?.waves) return '';
  const size = m.waves < 1 ? 'under 1 ft' : feet(m.waves);
  return `${kindKey === 'surf' ? 'Waves' : 'Seas'} ${size}${m.period ? ` at ${m.period} s` : ''}`;
}
export function rainText(m) {
  if (!m || m.rain === null) return '';
  if (m.thunder) return 'Thunderstorms';
  if (m.frozen === 'ice') return 'Freezing rain';
  if (m.frozen === 'snow') return 'Snow';
  if (m.rain < 0.01) return 'Dry';
  if (m.rain < 0.1) return 'A shower';
  return `Rain ${inches(m.rain)}`;
}
export const airText = (m) => (!m || m.low === null ? '' : (m.low === m.high ? `${m.high}°F` : `${m.low} to ${m.high}°F`));

// The stretch as the page lists it: "Wind NW 12 mph, gusts 24 · Seas 3 ft at 7 s · Dry · 44 to 52°F".
export function factsOf(m, kindKey) {
  return [windText(m, kindKey), wavesText(m, kindKey), rainText(m), airText(m)].filter(Boolean);
}

// One limit as a reason, with the stretch's own numbers.
function reasonText(limit, m, kindKey, before = {}) {
  const kind = kindOf(kindKey);
  switch (limit.what) {
    case 'wind': return `wind ${m.from ? `${m.from} ` : ''}${m.wind} mph`;
    case 'gust': return `gusts to ${m.gust} mph`;
    case 'waves': return `${kindKey === 'surf' ? 'waves' : 'seas'} ${feet(m.waves)}`;
    case 'thunder': return 'thunderstorms';
    // (Snow is weighed as the water it melts to, but said as snow: the inches would be water.)
    case 'rain': if (m.frozen === 'snow') return limit.level === 'poor' ? 'heavy snow' : 'snow most of the time';
      return limit.level === 'poor' ? `heavy rain (${inches(m.rain)})` : 'rain most of the time';
    case 'ice': return 'freezing rain';
    case 'snow': return 'snow';
    case 'fog': return 'fog';
    case 'cold': return `below freezing (${m.high}°F at best)`;
    case 'rise': {
      // Rain inside the last day is a river on its way up; rain the day before is one on its way down.
      if ((before.day ?? 0) < firstStep(RISE)) return `still up after ${inches(before.twoDays)} of rain`;
      return `${limit.level === 'no' ? 'flood water' : (limit.level === 'poor' ? 'high and muddy' : 'up and off colour')} after ${inches(before.day)} of rain`;
    }
    default: return kind ? kind.label : '';
  }
}

// What is good about a good stretch.
function goodText(m, kindKey) {
  const kind = kindOf(kindKey);
  const parts = [m.wind !== null && m.wind < 8 ? 'light wind' : `wind ${m.from ? `${m.from} ` : ''}${m.wind} mph`];
  if (kind?.waves && m.waves !== null) parts.push(`${kindKey === 'surf' ? 'waves' : 'seas'} ${m.waves < 1 ? 'under 1 ft' : feet(m.waves)}`);
  parts.push(m.rain !== null && m.rain >= 0.01 ? (m.rain < 0.1 ? 'a shower' : `${inches(m.rain)} of rain`) : 'dry');
  return parts;
}

const capital = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text);
export function listWords(items) {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list[0] || '';
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

// The reasons a stretch is held at its level, in a fixed order, a wind and its gusts as one.
const ORDER = ['thunder', 'wind', 'gust', 'waves', 'rise', 'rain', 'ice', 'snow', 'fog', 'cold'];
function reasonsFor(holding, m, kindKey, before) {
  const whats = ORDER.filter((what) => holding.some((limit) => limit.what === what));
  const levelOfWhat = (what) => holding.find((limit) => limit.what === what).level;
  const reasons = [];
  for (const what of whats) {
    if (what === 'gust' && whats.includes('wind')) continue;
    if (what === 'wind' && whats.includes('gust')) { reasons.push(`wind ${m.from ? `${m.from} ` : ''}${m.wind} mph gusting to ${m.gust}`); continue; }
    reasons.push(reasonText({ what, level: levelOfWhat(what) }, m, kindKey, before));
  }
  return reasons;
}

// A stretch as a day's own row lists it: its facts, with the ones that hold it at its level
// marked (`held`), and the reasons no fact says (`unsaid`: fog, a river still up after rain,
// rain that is light but hardly stops). The row marks the fact instead of saying it twice —
// "Wind W 18 mph gusting to 32" over "Wind W 18 mph, gusts 32".
const FACT_OF = { wind: 0, gust: 0, waves: 1, thunder: 2, ice: 2, snow: 2, cold: 3 };
function markedFacts(m, kindKey, holding, before) {
  const texts = [windText(m, kindKey), wavesText(m, kindKey), rainText(m), airText(m)];
  const held = new Set();
  const unsaid = [];
  for (const limit of holding) {
    const slot = limit.what === 'rain' ? (limit.level === 'fair' ? undefined : 2) : FACT_OF[limit.what];
    if (slot !== undefined && texts[slot]) held.add(slot); else unsaid.push(limit);
  }
  return {
    marked: texts.map((text, slot) => ({ text, held: held.has(slot), rain: slot === 2 })).filter((fact) => fact.text),
    unsaid: unsaid.length ? reasonsFor(unsaid, m, kindKey, before) : [],
    // The same without the rain, for a row that says when it rains on a line of its own
    // (the page's rain line, utils/rainTimes.js), and whether the rain was one of them.
    unsaidDry: unsaid.some((limit) => limit.what === 'rain') ? reasonsFor(unsaid.filter((limit) => limit.what !== 'rain'), m, kindKey, before) : null,
  };
}

// One stretch read: its level, what holds it there, and how it is put.
function readStretch(kindKey, hours, before) {
  const m = measure(hours);
  if (!m) return null;
  const limits = limitsFor(kindKey, m, before);
  const level = limits.reduce((lowest, limit) => worse(lowest, limit.level), 'good');
  const holding = limits.filter((limit) => limit.level === level);
  return {
    level, m, limits, before,
    strain: m.thunder ? Infinity : strainOf(kindKey, m),
    why: level === 'good' ? goodText(m, kindKey) : reasonsFor(holding, m, kindKey, before),
  };
}

// --- Days -------------------------------------------------------------------------------------
const pad = (value) => String(value).padStart(2, '0');
// The calendar day at a place, for an instant: the forecast gives each place's distance from
// UTC, so "Saturday" is that place's Saturday.
export const dayAt = (ms, offsetSeconds = 0) => { const date = new Date(ms + offsetSeconds * 1000); return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`; };
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekdayOf = (day) => { const [year, month, date] = day.split('-').map(Number); return new Date(Date.UTC(year, month - 1, date)).getUTCDay(); };
export const dayPlus = (day, count) => { const [year, month, date] = day.split('-').map(Number); return dayAt(Date.UTC(year, month - 1, date + count)); };
// "Today", "Tomorrow", then the day's name; `short` for a column heading ("Sat").
export function dayName(day, today, { short = false } = {}) {
  if (!day) return '';
  const name = WEEKDAYS[weekdayOf(day)];
  if (short) return name.slice(0, 3);
  if (day === today) return 'Today';
  if (today && day === dayPlus(today, 1)) return 'Tomorrow';
  return name;
}
export const dateOf = (day) => Number(day.slice(8));

// The fishing day is the daylight: half an hour before sunrise to half an hour after sunset,
// cut in two at the middle of it. Mornings and afternoons are read apart because they are
// different days on the water — a sea breeze fills in after noon, a front goes through at
// ten — and a day is as good as its better half, since that is the half to go in.
const MARGIN = 30 * MINUTE;
// A half of today with under two hours of it left is over.
const WORTH = 2 * HOUR;
// Four days off and beyond, a forecast is an early look: it will be redrawn before the day comes.
export const SURE_DAYS = 4;
export const WEEK_DAYS = 7;

// The instant a place's calendar day starts.
const localMidnight = (day, offsetSeconds = 0) => { const [year, month, date] = day.split('-').map(Number); return Date.UTC(year, month - 1, date) - offsetSeconds * 1000; };

// Rain that had fallen at a place in the `span` before an instant.
function fallen(hours, until, span) {
  let total = 0;
  for (const hour of hours) if (hour.t > until - span && hour.t <= until && typeof hour.rain === 'number') total += hour.rain;
  return Math.round(total * 100) / 100;
}

// One day at one place: `{ day, level, when, why, then, facts, marked, unsaid, early, over, am, pm, all, light, rain }`.
// `when` is 'all day', 'morning' or 'afternoon' — the half the level is for; `then` is the
// other half when it is worse ({ when, level, why }). `over` is a today with no daylight
// left to fish.
export function readDay(kindKey, forecast, index, { now = 0, first = index } = {}) {
  const span = forecast?.days?.[index];
  if (!span) return null;
  const opens = span.sunrise - MARGIN;
  const closes = span.sunset + MARGIN;
  const middle = (span.sunrise + span.sunset) / 2;
  const light = forecast.hours.filter((hour) => hour.t >= opens && hour.t <= closes && hour.t >= now - MARGIN);
  const rises = Boolean(kindOf(kindKey)?.rises);
  const half = (hours, from, to) => {
    if (!hours.length || to - Math.max(from, now) < WORTH) return null;
    const until = hours[hours.length - 1].t;
    return readStretch(kindKey, hours, rises ? { day: fallen(forecast.hours, until, DAY), twoDays: fallen(forecast.hours, until, 2 * DAY) } : {});
  };
  const am = half(light.filter((hour) => hour.t < middle), opens, middle);
  const pm = half(light.filter((hour) => hour.t >= middle), middle, closes);
  // (`light` is the fishing day's own stretch, which the place's page shades its tide curve by.)
  // `rain` is the day's hours of rain, midnight to midnight, for the page to show when it
  // rains (utils/rainTimes.js): shown only, the level above is the rules' alone.
  const base = { day: span.day, early: index - first >= SURE_DAYS, am, pm, light: { from: opens, to: closes }, rain: rainOfDay(forecast.hours, localMidnight(span.day, forecast.offset), { from: opens, to: closes }, { now }) };
  if (!am && !pm) return { ...base, level: null, over: true, when: '', why: [], then: null, facts: [], marked: [], unsaid: [], strain: Infinity };
  if (am && pm && am.level === pm.level) {
    // The same all day: said once, with the whole day's numbers.
    const all = readStretch(kindKey, light, pm.before);
    const whats = new Set([...am.limits, ...pm.limits].filter((limit) => limit.level === am.level).map((limit) => limit.what));
    const holding = [...whats].map((what) => ({ what, level: am.level }));
    return {
      ...base, all, level: am.level, when: 'all day', then: null, facts: factsOf(all.m, kindKey), strain: Math.max(am.strain, pm.strain),
      why: am.level === 'good' ? goodText(all.m, kindKey) : reasonsFor(holding, all.m, kindKey, all.before),
      ...markedFacts(all.m, kindKey, am.level === 'good' ? [] : holding, all.before),
    };
  }
  const morningWins = am && (!pm || rank(am.level) > rank(pm.level));
  const better = morningWins ? am : pm;
  const other = morningWins ? pm : am;
  return {
    ...base, level: better.level, when: morningWins ? 'morning' : 'afternoon', why: better.why, facts: factsOf(better.m, kindKey), strain: better.strain,
    ...markedFacts(better.m, kindKey, better.level === 'good' ? [] : better.limits.filter((limit) => limit.level === better.level), better.before),
    then: other ? { when: morningWins ? 'afternoon' : 'morning', level: other.level, why: other.why } : null,
  };
}

// A place's week: the seven days from its own today, the pick of them, and its water now.
// The pick is the best level; then a day that is that good all day; then the calmer; then
// the sooner, because a forecast for tomorrow is worth more than one for next Tuesday.
export function readWeek(place, forecast, { now = Date.now() } = {}) {
  if (!place || !forecast?.days?.length) return null;
  const today = dayAt(now, forecast.offset);
  // (The answer starts two days back, for the rain: the week starts at the place's today —
  // or, if the answer has no such day, at the first day that isn't over yet.)
  let first = forecast.days.findIndex((span) => span.day === today);
  if (first < 0) first = forecast.days.findIndex((span) => span.sunset > now);
  if (first < 0) return null;
  // The week is the next seven days there is daylight to fish in: opened after dark, it
  // starts tomorrow rather than spend a day on one that is over.
  const days = [];
  for (let index = first; index < forecast.days.length && days.length < WEEK_DAYS; index += 1) {
    const day = readDay(place.kind, forecast, index, { now, first });
    if (day && !(day.over && index === first)) days.push(day);
  }
  const open = days.filter((day) => day && day.level);
  const best = [...open].sort((a, b) => rank(b.level) - rank(a.level) || Number(b.when === 'all day') - Number(a.when === 'all day') || a.strain - b.strain || (a.day < b.day ? -1 : 1))[0] || null;
  const sea = measure(forecast.hours.filter((hour) => hour.t >= now - HOUR && hour.t <= now + 3 * HOUR))?.sea ?? null;
  return { today, offset: forecast.offset || 0, days, best, sea: kindOf(place.kind)?.salt ? sea : null };
}

// "Good all day: light wind, seas 2 ft and dry." — a day's verdict as a sentence.
export function dayText(day) {
  if (!day) return '';
  if (day.over) return 'Over for today.';
  const level = levelOf(day.level);
  const head = day.when === 'all day' ? `${level.label} all day` : `${level.label} in the ${day.when}`;
  return `${head}: ${listWords(day.why)}.${day.then ? ` ${thenText(day)}.` : ''}`;
}
// The worse half of a day that has one: "Fair after midday: wind NW 16 mph".
export function thenText(day) {
  if (!day || !day.then) return '';
  return `${levelOf(day.then.level).label} ${day.then.when === 'afternoon' ? 'after midday' : 'before midday'}: ${listWords(day.then.why)}`;
}

// --- The week across the club's places ----------------------------------------------------------
// Which day to go, when the question is asked of every place at once. For each day: how many
// places are good, fair, poor and out. The pick is the day that is good at the most places;
// then good or fair at the most; then good all day at the most; then a day the forecast is
// surer of; then the calmer; then the sooner.
export function weekAnswer(reads, { today } = {}) {
  const weeks = (reads || []).filter((read) => read && read.week);
  const byDay = new Map();
  for (const { week } of weeks) {
    for (const day of week.days) {
      if (!day || !day.level) continue;
      const tally = byDay.get(day.day) || { day: day.day, good: 0, fair: 0, poor: 0, no: 0, rated: 0, allDay: 0, strain: 0, early: day.early, winds: [], wet: 0, whats: new Map() };
      tally[day.level] += 1; tally.rated += 1; tally.strain += Number.isFinite(day.strain) ? day.strain : 4;
      if (day.level === 'good' && day.when === 'all day') tally.allDay += 1;
      const m = (day.all || (day.when === 'morning' ? day.am : day.pm))?.m;
      if (m && m.wind !== null) tally.winds.push(m.wind);
      if (m && m.rain !== null && m.rain >= 0.1) tally.wet += 1;
      if (day.level === 'poor' || day.level === 'no') for (const stretch of [day.am, day.pm]) for (const limit of stretch?.limits || []) if (rank(limit.level) <= 1) tally.whats.set(limit.what, (tally.whats.get(limit.what) || 0) + 1);
      byDay.set(day.day, tally);
    }
  }
  const days = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  if (!days.length) return { days, best: null, alsoGood: [], skip: null, today: today || null, places: weeks.length };
  const order = (a, b) => b.good - a.good || (b.good + b.fair) - (a.good + a.fair) || b.allDay - a.allDay || Number(a.early) - Number(b.early) || a.strain / a.rated - b.strain / b.rated || (a.day < b.day ? -1 : 1);
  const best = [...days].sort(order)[0];
  // Other days as good as the pick at as many places: named, so nobody thinks Saturday is the only one.
  const alsoGood = best.good > 0 ? days.filter((day) => day !== best && day.good >= best.good) : [];
  // A day to skip: poor or worse at more than half the places, and the worst of those.
  const rough = days.filter((day) => day !== best && (day.poor + day.no) * 2 > day.rated);
  const skip = rough.sort((a, b) => (b.no * 2 + b.poor) / b.rated - (a.no * 2 + a.poor) / a.rated)[0] || null;
  return { days, best, alsoGood, skip, today: today || null, places: weeks.length };
}

const WHATS = { wind: 'wind', gust: 'wind', waves: 'big water', thunder: 'thunderstorms', rain: 'rain', ice: 'freezing rain', snow: 'snow', fog: 'fog', cold: 'cold', rise: 'high water' };
const windRange = (winds) => {
  if (!winds.length) return '';
  const low = Math.min(...winds); const high = Math.max(...winds);
  if (high < 8) return 'light wind';
  return low === high ? `wind around ${high} mph` : `wind ${low} to ${high} mph`;
};

// The answer in a few plain sentences. `of` is what was asked about, in words ("places",
// "salt water places"); `names` the one place's name when there is only one.
export function answerText(answer, { one = '' } = {}) {
  if (!answer || !answer.best) return '';
  const { best, alsoGood, skip, today, places } = answer;
  const name = (day) => dayName(day.day, today);
  const at = (count, rated) => (places === 1 ? (one ? `at ${one}` : '') : (count === rated ? (rated === 2 ? 'at both places' : `at all ${rated} places`) : `at ${count} of ${rated} places`));
  const sentences = [];
  if (best.good === 0 && best.fair === 0) {
    sentences.push('A week to tie flies and respool: no day here is better than poor.');
  } else if (best.good === 0) {
    sentences.push(`No standout day this week. ${name(best)} is the best of it: fair ${at(best.fair, best.rated)}.`.replace(' .', '.'));
  } else {
    const weather = listWords([windRange(best.winds), best.wet === 0 ? 'no rain to speak of' : (best.wet * 2 >= best.rated ? 'some rain' : '')]);
    sentences.push(`${name(best)} looks best: good ${at(best.good, best.rated)}${weather ? `, with ${weather}` : ''}.`.replace(' ,', ','));
    if (alsoGood.length === 1) sentences.push(`${name(alsoGood[0])} is as good.`);
    else if (alsoGood.length > 1) sentences.push(`${listWords(alsoGood.map(name))} are as good.`);
    if (best.early) sentences.push('That is four or more days off, so look again nearer the day.');
  }
  if (skip) {
    const whats = [...skip.whats.entries()].sort((a, b) => b[1] - a[1]).map(([what]) => WHATS[what]).filter((word, index, all) => word && all.indexOf(word) === index).slice(0, 2);
    sentences.push(`${capital(name(skip))} is the one to skip${whats.length ? `: ${listWords(whats)}` : ''}.`);
  }
  return sentences.join(' ');
}

// --- The moon -------------------------------------------------------------------------------
// The week's moon in a sentence: the phases that fall in it, by day ("New moon on Tuesday.");
// or, in a week with none, what the moon is all week. `moons` is [{ day, moon }] with `moon`
// from utils/moonPhases.js moonOfDay. Where salt water is being asked about, a new or a full
// moon comes with the reason it matters there: the two biggest runs of tide in a month are
// the days round them (NOAA's "spring tides": the sun and the moon pulling in a line).
export function moonText(moons, today, { salt = false } = {}) {
  const list = (moons || []).filter((entry) => entry && entry.moon);
  if (!list.length) return '';
  const when = (day) => (day === today ? 'today' : (today && day === dayPlus(today, 1) ? 'tomorrow' : `on ${dayName(day, today)}`));
  const phases = list.filter((entry) => entry.moon.key);
  if (!phases.length) return `${list[0].moon.name} moon all week.`;
  const said = capital(listWords(phases.map((entry) => `${entry.moon.name.toLowerCase()} ${when(entry.day)}`)));
  const springs = salt && phases.some((entry) => entry.moon.key === 'new' || entry.moon.key === 'full');
  return `${said}.${springs ? ' Tides run biggest in the days around it.' : ''}`;
}

// What the page says its rules are, for the "How this is worked out" list: the numbers above,
// kept beside them so the page and the arithmetic can't drift apart.
export const RULES = {
  windAfloat: WIND_AFLOAT, gustAfloat: GUST_AFLOAT, windAshore: WIND_ASHORE, gustAshore: GUST_ASHORE,
  seasOcean: SEAS_OCEAN, seasSurf: SEAS_SURF, soaking: SOAKING, rise: RISE, riseTwoDays: RISE_TWO_DAYS,
};
