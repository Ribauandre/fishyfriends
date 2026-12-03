// How one of the club's fishing places looks, read outside the forecast page: Home's line
// about a home water that is on the club's list, and a river gauge's page saying which day to
// go on the river it is paired with. The rules and the fetchers are the forecast page's own
// (Water > Forecast), loaded only when one of these asks, so neither page's bundle carries them.
//
// `{ today: { when, text, level }, best: { when, text, level } | null }`: the first day of the
// place's week there is still daylight to fish in ("Today", or "Tomorrow" after dark), and
// the pick of the week. Kept for the visit, as the forecast page keeps its own answer, and
// asked again after an hour.
const kept = new Map();
const FRESH_FOR = 60 * 60 * 1000;

export async function readPlaceWeek(place, now = Date.now()) {
  const held = kept.get(place.id);
  if (held && now - held.at < FRESH_FOR) return held.read;
  const [{ fetchForecast }, { readWeek, dayText, dayName }] = await Promise.all([import('./fishingForecast'), import('./fishingWeek')]);
  const { byPlace } = await fetchForecast([place], { now });
  const week = readWeek(place, byPlace.get(place.id), { now });
  const say = (day) => (day?.level ? { when: dayName(day.day, week.today), text: dayText(day), level: day.level } : null);
  const today = say(week?.days?.[0]);
  const read = today ? { today, best: say(week.best) } : null;
  if (read) kept.set(place.id, { at: now, read });
  return read;
}

export function forgetPlaceWeeks() { kept.clear(); }
