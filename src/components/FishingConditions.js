import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { geocodePlace, fetchConditions, skyLabel, compassDirection } from '../utils/fishingConditions';
import { placeForHomeWater } from '../utils/homeWater';
import { forgetPlaceWeeks, readPlaceWeek } from '../utils/placeWeek';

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

// (The tests start each case with nothing kept.)
export const forgetConditions = forgetPlaceWeeks;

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
        const read = await readPlaceWeek(mine).then((week) => week?.today || null).catch(() => null);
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
