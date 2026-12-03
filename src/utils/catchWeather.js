// The weather logged with a catch (migration 0052, components/CatchWeather.js). The owner
// asked: "when someone logs a catch, if the photo has a location pull the weather data for
// that day and log that also". So when the Log a catch form is handed a photo that says
// where it was taken, it asks what the weather was there on the catch's date — at the hour
// on the photo's own clock, when the catch date is still the photo's — shows it before
// anything is posted, and hands it to each writer to keep beside the catch.
//
// It is Open-Meteo's, like the forecast page's (no key: one would be in the public bundle):
// the forecast service for the last couple of months, which is the usual case of a fish
// logged from the dock, and its archive of past weather for anything older. One request a
// photo. What the service is told is a position rounded to a hundredth of a degree — about
// a kilometre, which is finer than its own grid and coarser than a fishing spot — and a
// date. Nothing about the member, and never the position the photo carried.
//
// This file fetches, shapes and words it. Nothing here reads a photo
// (utils/photoLocation.js, utils/photoDate.js) or talks to the database (the provider).
import { compassDirection, skyLabel } from './fishingConditions';

export const RECENT_WEATHER_API = 'https://api.open-meteo.com/v1/forecast';
export const PAST_WEATHER_API = 'https://archive-api.open-meteo.com/v1/archive';
// The forecast service answers for about three months back; the archive for everything
// before, from 1940. Inside this many days the forecast service is asked first.
export const RECENT_DAYS = 60;
const FIRST_YEAR = 1940;
const DAY_MS = 86400000;
// A change of this much in three hours is a barometer on the move (hPa; about 0.03 inHg).
export const PRESSURE_STEADY_HPA = 1;

const HOURLY = 'temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,pressure_msl,precipitation';
const DAILY = 'temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant';

const pad = (value) => String(value).padStart(2, '0');
const numberOf = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const isDay = (text) => /^\d{4}-\d{2}-\d{2}$/.test(String(text || '')) && Number.isFinite(Date.parse(`${text}T00:00:00Z`));
const dayBefore = (day) => new Date(Date.parse(`${day}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
const round = (value, places = 0) => { const scale = 10 ** places; return Math.round(value * scale) / scale; };
const within = (value, low, high) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Math.min(high, Math.max(low, Number(value))));

// Where the weather is asked about: the photo's position to two decimal places, or null for
// something that isn't a position.
export function weatherPlace(lat, lng) {
  if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') return null;
  const latitude = Number(lat); const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { lat: round(latitude, 2), lng: round(longitude, 2) };
}

// An hour of the day, 0 to 23, or null (a catch whose date was typed in has a day and no hour).
export const cleanHour = (hour) => (Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : null);

// What one of Open-Meteo's answers says about a day, and an hour of it if there is one:
// { day, hour, tempF, highF, lowF, windMph, gustMph, windDir, cloudPct, code, rainIn,
//   pressureHpa, pressureChange }, or null where the answer has nothing for that day.
// With an hour, the wind, the sky, the air and the barometer are that hour's, and
// `pressureChange` is how far the barometer moved in the three hours before it. Without
// one they are the day's: the strongest wind and gust, the direction it mostly blew from,
// the day's own sky (the service gives the worst of it), the average cloud and barometer —
// and no `tempF` or `pressureChange`, which a whole day doesn't have one of. The high, the
// low and the rain are the day's either way.
export function weatherFromAnswer(body, { date, hour = null } = {}) {
  const hourly = body?.hourly; const daily = body?.daily;
  if (!hourly || !daily || !Array.isArray(hourly.time) || !Array.isArray(daily.time) || !isDay(date)) return null;
  const dayAt = daily.time.indexOf(date);
  if (dayAt < 0) return null;
  const at = (name, index) => (index >= 0 ? numberOf(hourly[name]?.[index]) : null);
  const ofDay = (name) => numberOf(daily[name]?.[dayAt]);
  const hours = hourly.time.map((time, index) => (String(time).startsWith(date) ? index : -1)).filter((index) => index >= 0);
  const mean = (name) => { const values = hours.map((index) => at(name, index)).filter((value) => value !== null); return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null; };
  const wanted = cleanHour(hour);
  const hourAt = wanted === null ? -1 : hourly.time.indexOf(`${date}T${pad(wanted)}:00`);
  const shared = { day: date, highF: ofDay('temperature_2m_max'), lowF: ofDay('temperature_2m_min'), rainIn: ofDay('precipitation_sum') };
  let weather;
  if (hourAt >= 0 && at('temperature_2m', hourAt) !== null) {
    const now = at('pressure_msl', hourAt); const before = at('pressure_msl', hourAt - 3);
    weather = {
      ...shared, hour: wanted, tempF: at('temperature_2m', hourAt),
      windMph: at('wind_speed_10m', hourAt), gustMph: at('wind_gusts_10m', hourAt), windDir: at('wind_direction_10m', hourAt),
      cloudPct: at('cloud_cover', hourAt), code: at('weather_code', hourAt),
      pressureHpa: now, pressureChange: now !== null && before !== null ? now - before : null,
    };
  } else {
    weather = {
      ...shared, hour: null, tempF: null,
      windMph: ofDay('wind_speed_10m_max'), gustMph: ofDay('wind_gusts_10m_max'), windDir: ofDay('wind_direction_10m_dominant'),
      cloudPct: mean('cloud_cover'), code: ofDay('weather_code'),
      pressureHpa: mean('pressure_msl'), pressureChange: null,
    };
  }
  // A day the service has no numbers for (the archive runs a few days behind) is no weather.
  if (weather.highF === null && weather.tempF === null && weather.windMph === null) return null;
  return cleanWeather(weather);
}

// The same record held to what the database keeps (migration 0052's columns and their
// limits), so what the form shows is exactly what is saved and read back. Null for
// something that isn't a weather record.
export function cleanWeather(weather) {
  if (!weather || !isDay(weather.day)) return null;
  const tenth = (value, low, high) => { const kept = within(value, low, high); return kept === null ? null : round(kept, 1); };
  const whole = (value, low, high) => { const kept = within(value, low, high); return kept === null ? null : Math.round(kept); };
  const hour = cleanHour(weather.hour);
  const rain = within(weather.rainIn, 0, 99);
  return {
    day: weather.day, hour,
    tempF: hour === null ? null : tenth(weather.tempF, -130, 150), highF: tenth(weather.highF, -130, 150), lowF: tenth(weather.lowF, -130, 150),
    windMph: tenth(weather.windMph, 0, 300), gustMph: tenth(weather.gustMph, 0, 400), windDir: whole(weather.windDir, 0, 360),
    cloudPct: whole(weather.cloudPct, 0, 100), code: whole(weather.code, 0, 99), rainIn: rain === null ? null : round(rain, 2),
    pressureHpa: tenth(weather.pressureHpa, 800, 1100), pressureChange: hour === null ? null : tenth(weather.pressureChange, -99, 99),
  };
}

// To and from a row of catch_weather.
export function weatherToRow(weather) {
  const kept = cleanWeather(weather);
  if (!kept) return null;
  return {
    observed_on: kept.day, observed_hour: kept.hour, temp_f: kept.tempF, high_f: kept.highF, low_f: kept.lowF,
    wind_mph: kept.windMph, gust_mph: kept.gustMph, wind_dir: kept.windDir, cloud_pct: kept.cloudPct, weather_code: kept.code,
    rain_in: kept.rainIn, pressure_hpa: kept.pressureHpa, pressure_change: kept.pressureChange,
  };
}
// (The database hands a numeric back as text: every number is read as a number here.)
export function weatherFromRow(row) {
  if (!row || !row.observed_on) return null;
  const number = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
  const kept = cleanWeather({
    day: String(row.observed_on).slice(0, 10), hour: number(row.observed_hour), tempF: number(row.temp_f), highF: number(row.high_f), lowF: number(row.low_f),
    windMph: number(row.wind_mph), gustMph: number(row.gust_mph), windDir: number(row.wind_dir), cloudPct: number(row.cloud_pct), code: number(row.weather_code),
    rainIn: number(row.rain_in), pressureHpa: number(row.pressure_hpa), pressureChange: number(row.pressure_change),
  });
  return kept ? { ...kept, ...(row.id ? { id: row.id } : {}), ...(row.user_id ? { user_id: row.user_id } : {}) } : null;
}
export const WEATHER_COLUMNS = 'id, user_id, observed_on, observed_hour, temp_f, high_f, low_f, wind_mph, gust_mph, wind_dir, cloud_pct, weather_code, rain_in, pressure_hpa, pressure_change';

// Rows of one kind of catch, each with the weather that belongs to it as `weather`. A row
// with none is handed back as it came (the same object).
export function attachWeather(rows, weatherRows, column) {
  const byCatch = new Map();
  for (const row of weatherRows || []) {
    const weather = row && row[column] ? weatherFromRow(row) : null;
    if (weather) byCatch.set(row[column], weather);
  }
  if (!byCatch.size) return rows || [];
  return (rows || []).map((row) => (row && byCatch.has(row.id) ? { ...row, weather: byCatch.get(row.id) } : row));
}

// The last few answers, by place and day: picking the same photo again, or moving the date
// and back, asks nothing; and an hour is read out of the day already in hand.
const kept = new Map();
export const forgetCatchWeather = () => kept.clear();

async function ask(api, place, date, { fetchImpl, timeout = 12000 } = {}) {
  const url = `${api}?latitude=${place.lat.toFixed(2)}&longitude=${place.lng.toFixed(2)}&start_date=${dayBefore(date)}&end_date=${date}&hourly=${HOURLY}&daily=${DAILY}&timezone=auto&wind_speed_unit=mph&temperature_unit=fahrenheit&precipitation_unit=inch`;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;
  try {
    const request = fetchImpl || window.fetch.bind(window);
    const response = await request(url, controller ? { signal: controller.signal } : {});
    if (!response.ok) return null;
    const body = await response.json();
    return body && !body.error ? body : null;
  } catch (problem) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// The weather at a place on a day (and at an hour of it, if given), or null: for a date
// that hasn't come or is before the archive begins, for something that isn't a position,
// and whenever the services can't be read or have nothing — it is an extra on a catch and
// never the reason one can't be logged, so it doesn't throw.
export async function fetchCatchWeather({ lat, lng, date, hour = null } = {}, { now = Date.now(), fetchImpl } = {}) {
  const place = weatherPlace(lat, lng);
  if (!place || !isDay(date)) return null;
  // (A day ahead of the clock here may already be today somewhere east; two is the future.)
  const age = Math.floor((now - Date.parse(`${date}T00:00:00Z`)) / DAY_MS);
  if (age < -1 || Number(date.slice(0, 4)) < FIRST_YEAR) return null;
  const key = `${place.lat},${place.lng}|${date}`;
  if (!kept.has(key)) {
    const order = age <= RECENT_DAYS ? [RECENT_WEATHER_API, PAST_WEATHER_API] : [PAST_WEATHER_API];
    const answer = (async () => {
      for (const api of order) {
        // eslint-disable-next-line no-await-in-loop
        const body = await ask(api, place, date, { fetchImpl });
        if (body && weatherFromAnswer(body, { date })) return body;
      }
      return null;
    })();
    kept.set(key, answer);
    // A failure is not kept: the next ask tries again.
    answer.then((body) => { if (!body && kept.get(key) === answer) kept.delete(key); });
    while (kept.size > 12) kept.delete(kept.keys().next().value);
  }
  const body = await kept.get(key);
  return body ? weatherFromAnswer(body, { date, hour }) : null;
}

// --- In words -------------------------------------------------------------------------------
const degrees = (value) => `${Math.round(value)}°F`;
const mph = (value) => Math.round(value);

export function pressureWord(change) {
  if (change === null || change === undefined || !Number.isFinite(Number(change))) return '';
  if (Number(change) >= PRESSURE_STEADY_HPA) return 'rising';
  if (Number(change) <= -PRESSURE_STEADY_HPA) return 'falling';
  return 'steady';
}
// A barometer reads in inches of mercury on this side of the Atlantic.
export const inchesOfMercury = (hpa) => (Number(hpa) * 0.0295299830714).toFixed(2);

export function hourText(hour) {
  const kept = cleanHour(hour);
  if (kept === null) return '';
  return `${kept % 12 === 0 ? 12 : kept % 12} ${kept < 12 ? 'AM' : 'PM'}`;
}

function windText(weather) {
  if (weather.windMph === null) return '';
  const speed = mph(weather.windMph);
  if (speed < 1) return 'Calm';
  const from = weather.windDir === null ? '' : `${compassDirection(weather.windDir)} `;
  // (A whole day's is the strongest it blew, and says so.)
  return `Wind ${from}${weather.hour === null ? 'up to ' : ''}${speed} mph`;
}

// A catch's weather in a line: "54°F · Wind NW 12 mph · Overcast". The short one is for a
// label on a card.
export function weatherLine(weather, { short = false } = {}) {
  if (!weather) return '';
  const air = weather.tempF !== null ? degrees(weather.tempF) : (weather.highF !== null && weather.lowF !== null ? `${Math.round(weather.lowF)} to ${degrees(weather.highF)}` : (weather.highF !== null ? degrees(weather.highF) : ''));
  const sky = weather.code === null ? '' : skyLabel(weather.code);
  if (short) return [air, sky].filter(Boolean).join(' · ');
  return [air, windText(weather), sky].filter(Boolean).join(' · ');
}

// Everything kept about it, a line a fact, for the sheet a label opens: [{ name, value }].
export function weatherFacts(weather) {
  if (!weather) return [];
  const facts = [];
  const range = weather.highF !== null && weather.lowF !== null ? `${Math.round(weather.lowF)} to ${degrees(weather.highF)}` : '';
  if (weather.tempF !== null) facts.push({ name: 'Air', value: `${degrees(weather.tempF)}${range ? `, ${range} that day` : ''}` });
  else if (range) facts.push({ name: 'Air', value: range });
  const wind = windText(weather);
  if (wind) facts.push({ name: 'Wind', value: `${wind.replace(/^Wind /, '')}${weather.gustMph !== null && mph(weather.gustMph) >= mph(weather.windMph || 0) + 5 ? `, gusts ${mph(weather.gustMph)}` : ''}` });
  if (weather.code !== null) facts.push({ name: 'Sky', value: `${skyLabel(weather.code)}${weather.cloudPct !== null ? `, ${weather.cloudPct}% cloud` : ''}` });
  if (weather.rainIn !== null) facts.push({ name: 'Rain that day', value: weather.rainIn < 0.005 ? 'None' : (weather.rainIn < 0.1 ? 'A trace' : `${weather.rainIn.toFixed(2)} in`) });
  if (weather.pressureHpa !== null) facts.push({ name: 'Barometer', value: `${inchesOfMercury(weather.pressureHpa)} inHg${pressureWord(weather.pressureChange) ? `, ${pressureWord(weather.pressureChange)}` : ''}` });
  return facts;
}

// When the weather is of: "at 9 AM" for an hour, "that day" for a whole one.
export const weatherWhen = (weather) => (weather && weather.hour !== null ? `at ${hourText(weather.hour)}` : 'that day');
