// The week's forecast for the club's fishing places (Water > Forecast), read in the browser
// from Open-Meteo's two public services: the weather forecast (wind, gusts, rain, the sky,
// the air, sunrise and sunset) and the marine forecast (wave height and period, sea surface
// temperature). No key — one would be in the public bundle — and nothing of it is stored:
// the club's own table (fishing_places, through the provider) only says WHICH places, and
// every number is asked for when the page is opened. Like the gauges' USGS readings, this is
// not the club's data and Supabase has no part in it; opening the page tells Open-Meteo the
// places' positions and the site's address, and nothing about the member.
//
// Requests are counted. Every place goes into one question of each service (positions
// comma-separated, fifty to a request), so the whole page is two requests however many
// places the club keeps, and a place's own page asks nothing: it is drawn from the same
// answers. They are kept for the visit and asked again after an hour (FRESH_FOR_MINUTES):
// the models behind them are rerun every one to six hours.
//
// What utils/fishingWeek.js makes of the numbers is in that file. This one only fetches and
// lines the two answers up, hour by hour.

export const WEATHER_API = 'https://api.open-meteo.com/v1/forecast';
export const MARINE_API = 'https://marine-api.open-meteo.com/v1/marine';
export const PLACE_SEARCH_API = 'https://geocoding-api.open-meteo.com/v1/search';
export const FRESH_FOR_MINUTES = 60;
// The days asked for: the week itself and a spare (a place west of the reader may still be
// on yesterday), and the two days before it, because a river is judged on rain already down.
const DAYS_AHEAD = 8;
const DAYS_BACK = 2;
const PLACES_PER_REQUEST = 50;
const SALT = new Set(['surf', 'ocean', 'bay']);

export class ForecastError extends Error {
  constructor(message, status) { super(message); this.name = 'ForecastError'; this.status = status || 0; }
}

async function answer(url, { fetchImpl, timeout = 25000 } = {}) {
  const request = fetchImpl || window.fetch.bind(window);
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;
  let response;
  try {
    response = await request(url, controller ? { signal: controller.signal } : {});
  } catch (problem) {
    throw new ForecastError('Couldn\'t reach the forecast. Check your connection and try again.', 0);
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (response.status === 429) throw new ForecastError('The forecast service is limiting how often this connection can ask. Give it a few minutes and try again.', 429);
  if (!response.ok) throw new ForecastError(`The forecast service answered with an error (${response.status}). Try again in a little while.`, response.status);
  try {
    return await response.json();
  } catch (problem) {
    throw new ForecastError('The forecast came back as something that couldn\'t be read. Try again in a little while.', response.status);
  }
}

const chunks = (list, size) => { const out = []; for (let at = 0; at < list.length; at += size) out.push(list.slice(at, at + size)); return out; };
const query = (params) => Object.entries(params).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&');
const numberOf = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const pad = (value) => String(value).padStart(2, '0');
const dayAt = (ms, offsetSeconds) => { const date = new Date(ms + offsetSeconds * 1000); return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`; };
const spot = (place) => ({ latitude: Number(place.lat).toFixed(3), longitude: Number(place.lng).toFixed(3) });

// One answer for many places is a list; for one place it is the object itself.
const listOf = (body) => (Array.isArray(body) ? body : [body]);

// One service, for a list of places: Map of place id -> that place's part of the answer.
async function ask(api, places, params, options) {
  const found = new Map();
  for (const part of chunks(places, PLACES_PER_REQUEST)) {
    const positions = part.map(spot);
    const url = `${api}?${query({ latitude: positions.map((one) => one.latitude).join(','), longitude: positions.map((one) => one.longitude).join(','), ...params })}`;
    // eslint-disable-next-line no-await-in-loop
    const body = await answer(url, options);
    if (body && body.error) throw new ForecastError('The forecast service couldn\'t answer for these places. Try again in a little while.', 400);
    listOf(body).forEach((entry, index) => { if (part[index] && entry) found.set(part[index].id, entry); });
  }
  return found;
}

// The weather for each place: Map of id -> { offset, days: [{ day, sunrise, sunset }],
// hours: [{ t, wind, gust, dir, rain, chance, snowfall, code, temp }] }. `rain` is all that
// falls, as water (snow melted down); `snowfall` is the snow of it as it lies, in inches. Times are instants (ms);
// `offset` is the place's own distance from UTC in seconds, which is what makes a day there
// a day there; `day` is that place's calendar date.
export async function fetchWeather(places, options) {
  const answers = await ask(WEATHER_API, places, {
    hourly: 'temperature_2m,precipitation,precipitation_probability,snowfall,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m',
    daily: 'sunrise,sunset', past_days: DAYS_BACK, forecast_days: DAYS_AHEAD, timezone: 'auto', timeformat: 'unixtime',
    wind_speed_unit: 'mph', temperature_unit: 'fahrenheit', precipitation_unit: 'inch',
  }, options);
  const weather = new Map();
  for (const [id, entry] of answers) {
    const offset = numberOf(entry.utc_offset_seconds) || 0;
    const hourly = entry.hourly || {};
    const daily = entry.daily || {};
    const hours = (hourly.time || []).map((seconds, index) => ({
      t: seconds * 1000,
      wind: numberOf(hourly.wind_speed_10m?.[index]), gust: numberOf(hourly.wind_gusts_10m?.[index]), dir: numberOf(hourly.wind_direction_10m?.[index]),
      rain: numberOf(hourly.precipitation?.[index]), chance: numberOf(hourly.precipitation_probability?.[index]), snowfall: numberOf(hourly.snowfall?.[index]),
      code: numberOf(hourly.weather_code?.[index]), temp: numberOf(hourly.temperature_2m?.[index]),
    }));
    const days = (daily.time || []).map((seconds, index) => ({ day: dayAt(seconds * 1000, offset), sunrise: numberOf(daily.sunrise?.[index]) * 1000, sunset: numberOf(daily.sunset?.[index]) * 1000 }))
      // (Above the Arctic Circle the sun may not rise at all: no daylight, no fishing day.)
      .filter((span) => span.sunrise > 0 && span.sunset > span.sunrise);
    if (hours.length && days.length) weather.set(id, { offset, days, hours });
  }
  return weather;
}

// The sea off each salt-water place: Map of id -> Map of instant (ms) -> { waves, period, sea }.
// The service answers for the nearest cell of open water (`cell_selection=sea`), so a bay
// gets the ocean outside it — which is why a bay is read for its water temperature and not
// for its waves. A place too far inland to have a sea comes back with nothing and is left out.
export async function fetchMarine(places, options) {
  const salt = places.filter((place) => SALT.has(place.kind));
  if (!salt.length) return new Map();
  const answers = await ask(MARINE_API, salt, {
    hourly: 'wave_height,wave_period,sea_surface_temperature', past_days: 1, forecast_days: DAYS_AHEAD, timeformat: 'unixtime',
    length_unit: 'imperial', temperature_unit: 'fahrenheit', cell_selection: 'sea',
  }, options);
  const marine = new Map();
  for (const [id, entry] of answers) {
    const hourly = entry.hourly || {};
    const byHour = new Map();
    (hourly.time || []).forEach((seconds, index) => {
      const waves = numberOf(hourly.wave_height?.[index]);
      const sea = numberOf(hourly.sea_surface_temperature?.[index]);
      if (waves === null && sea === null) return;
      byHour.set(seconds * 1000, { waves, period: numberOf(hourly.wave_period?.[index]), sea });
    });
    if (byHour.size) marine.set(id, byHour);
  }
  return marine;
}

// The two answers as one record a place: each hour of the weather with that hour's sea.
export function mergeForecast(weather, marine) {
  const merged = new Map();
  for (const [id, record] of weather) {
    const sea = marine?.get(id);
    merged.set(id, { ...record, hasSea: Boolean(sea), hours: sea ? record.hours.map((hour) => ({ ...hour, ...(sea.get(hour.t) || {}) })) : record.hours });
  }
  return merged;
}

// The forecast for a list of places, both services: `{ byPlace, at, seaFailed }`. The weather
// is the forecast — without it there is nothing to say, and the failure is thrown. The sea is
// an addition: if only it can't be read, the places are still rated on their wind and rain,
// and `seaFailed` is there for the page to say so.
export async function fetchForecast(places, { now = Date.now(), ...options } = {}) {
  const wanted = (places || []).filter((place) => place && place.id && Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng)));
  if (!wanted.length) return { byPlace: new Map(), at: now, seaFailed: false };
  const [weather, marine] = await Promise.all([
    fetchWeather(wanted, options),
    fetchMarine(wanted, options).catch(() => null),
  ]);
  return { byPlace: mergeForecast(weather, marine), at: now, seaFailed: marine === null };
}

// A town, a park or a ZIP code by name, to move the map there when a place is being added:
// up to six of { name, region, lat, lng }. It knows towns and parks, not lakes or inlets,
// which is why the pin is put down by hand.
export async function searchTowns(term, options) {
  const wanted = String(term || '').trim().slice(0, 80);
  if (wanted.length < 2) return [];
  const body = await answer(`${PLACE_SEARCH_API}?${query({ name: wanted, count: 6, language: 'en', format: 'json' })}`, options);
  return (body?.results || [])
    .filter((result) => Number.isFinite(result.latitude) && Number.isFinite(result.longitude))
    .map((result) => ({ id: String(result.id), name: String(result.name || ''), region: [result.admin1, result.country_code].filter(Boolean).join(', '), lat: result.latitude, lng: result.longitude }));
}

export const isSalt = (kind) => SALT.has(kind);
