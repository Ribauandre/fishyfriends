// When it rains, for the forecast page (Water > Forecast): the hours of a day it is wet, so a
// glance says whether and when, rather than a total for half a day. Shown only: the day's
// rating is still the rules' in utils/fishingWeek.js, and nothing here changes it.
//
// Open-Meteo's hourly `precipitation` is what falls in the hour BEFORE its time (its docs:
// "preceding hour sum"), so the hour stamped 10:00 is the rain from 9 to 10. Every span here
// is read that way: rain stamped 10:00 to 13:00 is "rain 9 AM to 1 PM".

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// An hour is wet from a hundredth of an inch: the smallest amount the forecast gives.
export const WET = 0.01;
// How hard, an hour at a time (inches in the hour): the Weather Service's light rain is up to
// a tenth of an inch an hour, heavy from three tenths. A trace under four hundredths is drizzle.
export const LIGHT = 0.04;
export const HEAVY = 0.3;
export const MODERATE = 0.1;
// The day's drop on the list: rain, when the fishing day has a tenth of an inch or more; a
// shower, when it has any measurable rain at all.
export const RAIN_DAY = 0.1;
// One dry hour between two wet ones doesn't split them: that is one spell of rain.
const GAP = 1;

const THUNDER = new Set([95, 96, 99]);
const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const ICE = new Set([56, 57, 66, 67]);

const round = (value) => Math.round(value * 100) / 100;
export const strengthOf = (inches) => {
  if (!(inches >= WET)) return 0;
  if (inches < LIGHT) return 1;
  if (inches < MODERATE) return 2;
  if (inches < HEAVY) return 3;
  return 4;
};

// The local hour of an instant at a place, as the page says it: "6 AM", "noon", "midnight".
export function hourText(ms, offsetSeconds = 0) {
  const hour = new Date(ms + offsetSeconds * 1000).getUTCHours();
  if (hour === 0) return 'midnight';
  if (hour === 12) return 'noon';
  return `${hour % 12} ${hour < 12 ? 'AM' : 'PM'}`;
}

// One local day at a place (midnight `start` to the next), hour by hour, and what the fishing
// day (`light`: { from, to }) gets of it:
// `{ hours: [{ from, to, rain, strength, thunder, snow, past }] (24 of them),
//    spells: [{ from, to, rain, thunder, snow }] (inside the fishing day), total, wetHours,
//    chance, night, mark: null | 'shower' | 'rain', thunder, snow }`.
export function rainOfDay(forecastHours, start, light, { now = 0 } = {}) {
  const byEnd = new Map();
  for (const hour of forecastHours || []) if (hour.t > start && hour.t <= start + DAY) byEnd.set(hour.t, hour);
  const hours = [];
  for (let end = start + HOUR; end <= start + DAY; end += HOUR) {
    const got = byEnd.get(end) || {};
    const rain = typeof got.rain === 'number' && Number.isFinite(got.rain) ? got.rain : 0;
    hours.push({
      from: end - HOUR, to: end, rain, strength: strengthOf(rain), chance: typeof got.chance === 'number' ? got.chance : null,
      thunder: THUNDER.has(got.code), snow: SNOW.has(got.code), ice: ICE.has(got.code), past: end <= now,
    });
  }
  // The fishing day, as whole hours: an hour counts if any of it is inside the daylight.
  const from = light ? light.from : start;
  const to = light ? light.to : start + DAY;
  const fishing = hours.filter((hour) => hour.to > Math.max(from, now) && hour.from < to);
  const wet = fishing.filter((hour) => hour.strength > 0);
  const spells = [];
  for (const hour of wet) {
    const last = spells[spells.length - 1];
    if (last && hour.from - last.to <= GAP * HOUR) {
      last.to = hour.to; last.rain += hour.rain; last.thunder = last.thunder || hour.thunder; last.snow = last.snow || hour.snow;
    } else spells.push({ from: hour.from, to: hour.to, rain: hour.rain, thunder: hour.thunder, snow: hour.snow });
  }
  spells.forEach((spell) => { spell.rain = round(spell.rain); });
  const total = round(wet.reduce((sum, hour) => sum + hour.rain, 0));
  const chances = fishing.map((hour) => hour.chance).filter((value) => typeof value === 'number');
  const night = round(hours.filter((hour) => !fishing.includes(hour) && !hour.past && hour.strength > 0).reduce((sum, hour) => sum + hour.rain, 0));
  let mark = null;
  if (total >= RAIN_DAY) mark = 'rain';
  else if (wet.length) mark = 'shower';
  return {
    hours, spells, total, wetHours: wet.length, chance: chances.length ? Math.max(...chances) : null, night, mark,
    thunder: wet.some((hour) => hour.thunder), snow: wet.length > 0 && wet.filter((hour) => hour.snow).length * 2 >= wet.length,
    fishingHours: fishing.length,
  };
}

const inchesText = (value) => `${value < 1 ? Math.round(value * 100) / 100 : Math.round(value * 10) / 10} in`;

// The day's rain in words, for the fishing day: "Rain 9 AM to 1 PM, 0.4 in", "Showers 7 to
// 8 AM and 3 to 5 PM", "Rain on and off all day, 0.8 in", "Dry while you fish; rain after
// dark". Empty for a day that is dry from end to end: the bar and the facts already say so.
export function rainWhenText(rain, offsetSeconds = 0) {
  if (!rain) return '';
  if (!rain.mark) return rain.night >= WET && rain.fishingHours > 0 ? 'Dry while you fish; rain after dark' : '';
  const word = rain.thunder ? 'Thunderstorms' : (rain.snow ? 'Snow' : (rain.mark === 'shower' ? (rain.spells.length > 1 ? 'Showers' : 'A shower') : 'Rain'));
  const at = (ms) => hourText(ms, offsetSeconds);
  const span = (spell) => {
    const a = at(spell.from); const b = at(spell.to);
    // "7 to 9 AM" when both ends are in the same half of the day and neither is noon or midnight.
    const sameHalf = /M$/.test(a) && /M$/.test(b) && a.slice(-2) === b.slice(-2);
    return sameHalf ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
  };
  const amount = rain.mark === 'rain' ? `, ${inchesText(rain.total)}` : '';
  let when;
  if (rain.wetHours * 4 >= rain.fishingHours * 3) when = 'most of the day';
  else if (rain.spells.length > 3) when = 'on and off all day';
  else when = rain.spells.map(span).join(rain.spells.length > 2 ? ', ' : ' and ').replace(/, ([^,]*)$/, ' and $1');
  return `${word} ${when}${amount}`;
}

// What the list's drop says, for a screen reader along a row: "rain", "a shower".
export const markSaid = (mark) => (mark === 'rain' ? 'rain' : (mark === 'shower' ? 'a shower' : ''));
