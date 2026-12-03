import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { geocodePlace, fetchConditions, skyLabel, compassDirection } from '../utils/fishingConditions';
import { placeForHomeWater } from '../utils/homeWater';

const GEOCODE_CACHE_KEY = 'fishyfriends:conditions-geocode';

// A place's coordinates don't change, so once home_water geocodes successfully there's no
// reason to hit the geocoder again on every visit — only the conditions themselves refetch.
function readGeocodeCache(place) {
  try {
    const cache = JSON.parse(window.localStorage.getItem(GEOCODE_CACHE_KEY) || '{}');
    return cache[place.toLowerCase()] || null;
  } catch { return null; }
}

function writeGeocodeCache(place, location) {
  try {
    const cache = JSON.parse(window.localStorage.getItem(GEOCODE_CACHE_KEY) || '{}');
    cache[place.toLowerCase()] = location;
    window.localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(cache));
  } catch { /* private mode */ }
}

// A club place's forecast is kept for the visit, as the forecast page keeps its own: Home is
// come back to a dozen times a visit and the answer is good for an hour.
const kept = new Map();
const FRESH_FOR = 60 * 60 * 1000;

// How the day looks at one of the club's places, by the forecast page's own rules (and its own
// code, loaded only when a home water turns out to be one of them): the first day of the place's
// week there is still daylight to fish in.
async function readToday(place, now = Date.now()) {
  const held = kept.get(place.id);
  if (held && now - held.at < FRESH_FOR) return held.read;
  const [{ fetchForecast }, { readWeek, dayText, dayName }] = await Promise.all([import('../utils/fishingForecast'), import('../utils/fishingWeek')]);
  const { byPlace } = await fetchForecast([place], { now });
  const week = readWeek(place, byPlace.get(place.id), { now });
  const day = week?.days?.[0];
  const read = day?.level ? { when: dayName(day.day, week.today), text: dayText(day), level: day.level } : null;
  if (read) kept.set(place.id, { at: now, read });
  return read;
}

export function forgetConditions() { kept.clear(); }

// Silent by design: home_water is freeform text ("the pond behind my house") that often
// won't geocode, and this is a nice-to-have on the dashboard, not something worth an error
// banner over. No match, no network, or no profile water at all all just render nothing.
export default function FishingConditions() {
  const { profile, listFishingPlaces } = useAuth();
  const homeWater = profile?.home_water?.trim();
  const [conditions, setConditions] = useState(null);
  const [location, setLocation] = useState(null);
  // The club place the home water names, and how today reads there.
  const [place, setPlace] = useState(null);
  const [today, setToday] = useState(null);

  useEffect(() => {
    setConditions(null); setLocation(null); setPlace(null); setToday(null);
    if (!homeWater) return undefined;
    let active = true;
    (async () => {
      // One of the club's places, by name: its own pin and its own verdict, no guessing where it is.
      const places = listFishingPlaces ? await listFishingPlaces().catch(() => []) : [];
      const mine = placeForHomeWater(homeWater, places);
      if (mine) {
        const read = await readToday(mine).catch(() => null);
        if (!active) return;
        setPlace(mine);
        if (read) { setToday(read); return; }
      }
      // Anywhere else (or a forecast that couldn't be read): what it is doing there right now.
      let spot = mine ? { latitude: mine.lat, longitude: mine.lng, label: mine.name } : readGeocodeCache(homeWater);
      if (!spot) {
        spot = await geocodePlace(homeWater).catch(() => null);
        if (spot) writeGeocodeCache(homeWater, spot);
      }
      if (!spot) return;
      const data = await fetchConditions(spot.latitude, spot.longitude).catch(() => null);
      if (active) { setLocation(spot); setConditions(data); }
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeWater]);

  if (!homeWater) return null;

  // A home water on the club's list: whether today is worth it there, in the forecast page's
  // words, and a tap opens that place's week.
  if (place && today) {
    return <Link className="conditions-line" to={`/forecast/${place.id}`}>
      <span className="eyebrow">{today.when.toUpperCase()} · {place.name.toUpperCase()}</span>
      <strong>{today.text}</strong>
      <em>Its week <span aria-hidden="true">→</span></em>
    </Link>;
  }

  if (!conditions || !location) return null;

  // One line: what it is doing at the angler's home water right now. Which day to go, the
  // moon and everything else about the week is the forecast page's (Water > Forecast), a tap away.
  return <Link className="conditions-line" to={place ? `/forecast/${place.id}` : '/forecast'}>
    <span className="eyebrow">RIGHT NOW · {location.label.split(',')[0].toUpperCase()}</span>
    <strong>{conditions.temperatureF}°F · {skyLabel(conditions.weatherCode)} · wind {compassDirection(conditions.windDirection)} {conditions.windMph} mph</strong>
    <em>The week ahead <span aria-hidden="true">→</span></em>
  </Link>;
}
