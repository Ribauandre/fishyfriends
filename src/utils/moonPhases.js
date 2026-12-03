// The moon, for the forecast page (Water > Forecast) and for the conditions logged with a
// catch: when the new moon, the first quarter, the full moon and the last quarter fall, and
// what the moon is doing on any day. Worked out here, with no service asked.
//
// The instants are Jean Meeus's (Astronomical Algorithms, chapter 49: the mean lunation
// corrected by the periodic terms of the sun's and the moon's orbits), which is good to a
// couple of minutes — the tests hold it to the U.S. Naval Observatory's published times for
// several years. That matters because the page names the DAY of a full moon, in the place's
// own time: the simple way (days since a known new moon, modulo the average month — which is
// what Home's "right now" card has always done for the name of tonight's phase) can be most
// of a day out, and would put the full moon on the wrong day about one month in three.

const DAY_MS = 86400000;
const RAD = Math.PI / 180;
const sin = (degrees) => Math.sin(degrees * RAD);
const cos = (degrees) => Math.cos(degrees * RAD);

export const PHASES = [
  { key: 'new', label: 'New moon', quarter: 0 },
  { key: 'first', label: 'First quarter', quarter: 1 },
  { key: 'full', label: 'Full moon', quarter: 2 },
  { key: 'last', label: 'Last quarter', quarter: 3 },
];
// Between two of those the moon is one of these, named for where it is heading.
const BETWEEN = ['Waxing crescent', 'Waxing gibbous', 'Waning gibbous', 'Waning crescent'];

// The periodic terms: [coefficient in days, power of E, multiples of M (the sun's mean
// anomaly), M' (the moon's), F (the moon's argument of latitude) and Ω (its node)].
const NEW_AND_FULL = (full) => [
  [full ? -0.40614 : -0.4072, 0, 0, 1, 0, 0], [full ? 0.17302 : 0.17241, 1, 1, 0, 0, 0], [full ? 0.01614 : 0.01608, 0, 0, 2, 0, 0], [full ? 0.01043 : 0.01039, 0, 0, 0, 2, 0],
  [full ? 0.00734 : 0.00739, 1, -1, 1, 0, 0], [full ? -0.00515 : -0.00514, 1, 1, 1, 0, 0], [full ? 0.00209 : 0.00208, 2, 2, 0, 0, 0], [-0.00111, 0, 0, 1, -2, 0],
  [-0.00057, 0, 0, 1, 2, 0], [0.00056, 1, 1, 2, 0, 0], [-0.00042, 0, 0, 3, 0, 0], [0.00042, 1, 1, 0, 2, 0], [0.00038, 1, 1, 0, -2, 0], [-0.00024, 1, -1, 2, 0, 0],
  [-0.00017, 0, 0, 0, 0, 1], [-0.00007, 0, 2, 1, 0, 0], [0.00004, 0, 0, 2, -2, 0], [0.00004, 0, 3, 0, 0, 0], [0.00003, 0, 1, 1, -2, 0], [0.00003, 0, 0, 2, 2, 0],
  [-0.00003, 0, 1, 1, 2, 0], [0.00003, 0, -1, 1, 2, 0], [-0.00002, 0, -1, 1, -2, 0], [-0.00002, 0, 1, 3, 0, 0], [0.00002, 0, 0, 4, 0, 0],
];
const QUARTERS = [
  [-0.62801, 0, 0, 1, 0, 0], [0.17172, 1, 1, 0, 0, 0], [-0.01183, 1, 1, 1, 0, 0], [0.00862, 0, 0, 2, 0, 0], [0.00804, 0, 0, 0, 2, 0], [0.00454, 1, -1, 1, 0, 0],
  [0.00204, 2, 2, 0, 0, 0], [-0.0018, 0, 0, 1, -2, 0], [-0.0007, 0, 0, 1, 2, 0], [-0.0004, 0, 0, 3, 0, 0], [-0.00034, 1, -1, 2, 0, 0], [0.00032, 1, 1, 0, 2, 0],
  [0.00032, 1, 1, 0, -2, 0], [-0.00028, 2, 2, 1, 0, 0], [0.00027, 1, 1, 2, 0, 0], [-0.00017, 0, 0, 0, 0, 1], [-0.00005, 0, -1, 1, -2, 0], [0.00004, 0, 0, 2, 2, 0],
  [-0.00004, 0, 1, 1, 2, 0], [0.00004, 0, -2, 1, 0, 0], [0.00003, 0, 1, 1, -2, 0], [0.00003, 0, 3, 0, 0, 0], [0.00002, 0, 0, 2, -2, 0], [0.00002, 0, -1, 1, 2, 0], [-0.00002, 0, 1, 3, 0, 0],
];
// The planets' pull: [coefficient, the argument at k = 0, its change per lunation].
const PLANETS = [
  [0.000325, 299.77, 0.107408], [0.000165, 251.88, 0.016321], [0.000164, 251.83, 26.651886], [0.000126, 349.42, 36.412478], [0.00011, 84.66, 18.206239],
  [0.000062, 141.74, 53.303771], [0.00006, 207.14, 2.453732], [0.000056, 154.84, 7.30686], [0.000047, 34.52, 27.261239], [0.000042, 207.19, 0.121824],
  [0.00004, 291.34, 1.844379], [0.000037, 161.72, 24.198154], [0.000035, 239.56, 25.513099], [0.000023, 331.55, 3.592518],
];

// The astronomers' clock runs ahead of the one on the wall, by a little more than a minute
// in these decades and growing slowly: near enough as a straight line for a century either way.
const clockDrift = (year) => 69.2 + 0.4 * (year - 2020);

// The instant (ms) of one phase: lunation `k` counted from the new moon of 6 January 2000,
// with a quarter (0 new, 1 first quarter, 2 full, 3 last quarter).
function phaseInstant(lunation, quarter) {
  const k = lunation + quarter / 4;
  const T = k / 1236.85;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const M = 2.5534 + 29.1053567 * k - 0.0000014 * T * T - 0.00000011 * T * T * T;
  const Mm = 201.5643 + 385.81693528 * k + 0.0107582 * T * T + 0.00001238 * T * T * T - 0.000000058 * T * T * T * T;
  const F = 160.7108 + 390.67050284 * k - 0.0016118 * T * T - 0.00000227 * T * T * T + 0.000000011 * T * T * T * T;
  const node = 124.7746 - 1.56375588 * k + 0.0020672 * T * T + 0.00000215 * T * T * T;
  let day = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.00000015 * T * T * T + 0.00000000073 * T * T * T * T;
  const terms = quarter === 0 || quarter === 2 ? NEW_AND_FULL(quarter === 2) : QUARTERS;
  for (const [size, e, m, mm, f, n] of terms) day += size * (e === 2 ? E * E : e === 1 ? E : 1) * sin(m * M + mm * Mm + f * F + n * node);
  if (quarter === 1 || quarter === 3) {
    const lean = 0.00306 - 0.00038 * E * cos(M) + 0.00026 * cos(Mm) - 0.00002 * cos(Mm - M) + 0.00002 * cos(Mm + M) + 0.00002 * cos(2 * F);
    day += quarter === 1 ? lean : -lean;
  }
  for (const [size, start, rate] of PLANETS) day += size * sin(start + rate * k - (start === 299.77 ? 0.009173 * T * T : 0));
  const ms = (day - 2440587.5) * DAY_MS;
  return ms - clockDrift(new Date(ms).getUTCFullYear()) * 1000;
}

const SYNODIC_DAYS = 29.530588861;
const FIRST_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);

// Every new moon, quarter and full moon in a stretch of time, in order: [{ key, label, t }].
export function phasesBetween(startMs, endMs) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return [];
  const found = [];
  const first = Math.floor((startMs - FIRST_NEW_MOON) / (SYNODIC_DAYS * DAY_MS)) - 1;
  for (let lunation = first; ; lunation += 1) {
    let past = false;
    for (const phase of PHASES) {
      const t = phaseInstant(lunation, phase.quarter);
      if (t > endMs) { past = true; break; }
      if (t >= startMs) found.push({ key: phase.key, label: phase.label, t });
    }
    if (past || found.length > 4000) break;
  }
  return found;
}

// The moon at an instant: how far through its month it is (`age`: 0 new, 0.25 first quarter,
// 0.5 full, 0.75 last quarter — measured between the real phases either side, not on the
// average month), how much of its face is lit (0 to 1), whether it is growing, and its name.
export function moonAt(ms) {
  const around = phasesBetween(ms - 9 * DAY_MS, ms + 9 * DAY_MS);
  const next = around.findIndex((phase) => phase.t > ms);
  if (next <= 0) return null;
  const before = around[next - 1];
  const after = around[next];
  const quarter = PHASES.find((phase) => phase.key === before.key).quarter;
  const age = (quarter + (ms - before.t) / (after.t - before.t)) / 4;
  return { age, lit: (1 - Math.cos(2 * Math.PI * age)) / 2, waxing: age < 0.5, name: BETWEEN[quarter], next: after };
}

// The moon of one day at a place: `startMs` is the first instant of that day there. A day a
// phase falls on is that phase's day ("Full moon"); any other day is named for what the moon
// is at its noon. `{ name, key, lit, age, waxing, at }`: `key` and `at` only on a phase's day.
export function moonOfDay(startMs) {
  const [phase] = phasesBetween(startMs, startMs + DAY_MS - 1);
  const noon = moonAt(startMs + DAY_MS / 2);
  if (!noon) return null;
  if (phase) {
    const quarter = PHASES.find((one) => one.key === phase.key).quarter;
    return { name: phase.label, key: phase.key, at: phase.t, age: quarter / 4, lit: quarter === 2 ? 1 : quarter === 0 ? 0 : 0.5, waxing: quarter < 2 };
  }
  return { name: noon.name, key: null, at: null, age: noon.age, lit: noon.lit, waxing: noon.waxing };
}

// (How the lit part is drawn is utils/moonShape.js: geometry, with none of the tables above,
// so that a moon can be drawn without loading them.)
export { litPath } from './moonShape';
