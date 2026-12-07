import { FRESH_FOR_MINUTES, ForecastError, MARINE_API, PLACE_SEARCH_API, WEATHER_API, fetchForecast, fetchMarine, fetchWeather, isSalt, mergeForecast, searchTowns } from './fishingForecast';

// Answers shaped like Open-Meteo's own (read off the live services, December 2026): times in
// unix seconds, one object for one place and a list for several, a place's distance from UTC
// in seconds, and `null` where a model has nothing.
const HOUR = 3600;
const T0 = Date.UTC(2026, 11, 3, 5) / 1000; // midnight in New Jersey
const weatherFor = ({ hours = 4, offset = -18000, wind = 8 } = {}) => ({
  latitude: 40.46, longitude: -74.0, utc_offset_seconds: offset, timezone: 'America/New_York',
  hourly: {
    time: Array.from({ length: hours }, (_, index) => T0 + index * HOUR),
    temperature_2m: Array.from({ length: hours }, () => 48.2), precipitation: Array.from({ length: hours }, (_, index) => (index === 1 ? 0.12 : 0)),
    precipitation_probability: Array.from({ length: hours }, () => 20), snowfall: Array.from({ length: hours }, () => 0), weather_code: Array.from({ length: hours }, () => 3),
    wind_speed_10m: Array.from({ length: hours }, () => wind), wind_gusts_10m: Array.from({ length: hours }, () => wind + 9), wind_direction_10m: Array.from({ length: hours }, () => 310),
  },
  daily: { time: [T0, T0 + 24 * HOUR], sunrise: [T0 + 7 * HOUR, T0 + 31 * HOUR], sunset: [T0 + 16.5 * HOUR, T0 + 40.5 * HOUR] },
});
const marineFor = ({ hours = 4, waves = 2.4, land = false } = {}) => ({
  latitude: 40.458, longitude: -73.958, utc_offset_seconds: 0, timezone: 'GMT',
  hourly: {
    time: Array.from({ length: hours }, (_, index) => T0 + index * HOUR),
    wave_height: Array.from({ length: hours }, () => (land ? null : waves)), wave_period: Array.from({ length: hours }, () => (land ? null : 6.4)),
    sea_surface_temperature: Array.from({ length: hours }, () => (land ? null : 51.8)),
  },
});
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const places = [
  { id: 'hook', name: 'Sandy Hook', kind: 'surf', lat: 40.45, lng: -73.985 },
  { id: 'bay', name: 'Raritan Bay', kind: 'bay', lat: 40.48, lng: -74.15 },
  { id: 'lake', name: 'Round Valley', kind: 'lake', lat: 40.62, lng: -74.84 },
];
const paramsOf = (url) => new URLSearchParams(url.split('?')[1]);

describe('the weather', () => {
  test('every place goes into one question, in the units the page shows', async () => {
    const fetchImpl = jest.fn(async () => ok(places.map(() => weatherFor())));
    const weather = await fetchWeather(places, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url] = fetchImpl.mock.calls[0];
    expect(url.startsWith(`${WEATHER_API}?`)).toBe(true);
    const asked = paramsOf(url);
    expect(asked.get('latitude')).toBe('40.450,40.480,40.620');
    expect(asked.get('longitude')).toBe('-73.985,-74.150,-74.840');
    expect(asked.get('hourly')).toBe('temperature_2m,precipitation,precipitation_probability,snowfall,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m');
    expect(asked.get('daily')).toBe('sunrise,sunset');
    expect(Object.fromEntries(asked)).toMatchObject({ timezone: 'auto', timeformat: 'unixtime', wind_speed_unit: 'mph', temperature_unit: 'fahrenheit', precipitation_unit: 'inch', forecast_days: '8', past_days: '2' });
    expect([...weather.keys()]).toEqual(['hook', 'bay', 'lake']);
  });

  test('each place comes back as instants, with its own calendar days and its distance from UTC', async () => {
    const weather = await fetchWeather(places.slice(0, 1), { fetchImpl: async () => ok(weatherFor()) }); // one place: an object, not a list
    const record = weather.get('hook');
    expect(record.offset).toBe(-18000);
    expect(record.days).toEqual([
      { day: '2026-12-03', sunrise: (T0 + 7 * HOUR) * 1000, sunset: (T0 + 16.5 * HOUR) * 1000 },
      { day: '2026-12-04', sunrise: (T0 + 31 * HOUR) * 1000, sunset: (T0 + 40.5 * HOUR) * 1000 },
    ]);
    expect(record.hours).toHaveLength(4);
    expect(record.hours[1]).toEqual({ t: (T0 + HOUR) * 1000, wind: 8, gust: 17, dir: 310, rain: 0.12, chance: 20, snowfall: 0, code: 3, temp: 48.2 });
  });

  test('more places than fit one address are asked for in more than one', async () => {
    const many = Array.from({ length: 120 }, (_, index) => ({ id: `p${index}`, kind: 'lake', lat: 40 + index / 1000, lng: -74 }));
    const fetchImpl = jest.fn(async (url) => ok(paramsOf(url).get('latitude').split(',').map(() => weatherFor())));
    const weather = await fetchWeather(many, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(weather.size).toBe(120);
  });

  test('a place with no hours or no daylight to give is left out', async () => {
    const dark = weatherFor(); dark.daily.sunrise = [0, 0]; dark.daily.sunset = [0, 0];
    const empty = weatherFor({ hours: 0 });
    const weather = await fetchWeather(places, { fetchImpl: async () => ok([weatherFor(), dark, empty]) });
    expect([...weather.keys()]).toEqual(['hook']);
  });

  test('what goes wrong is said plainly', async () => {
    await expect(fetchWeather(places, { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } })).rejects.toThrow('Couldn\'t reach the forecast. Check your connection and try again.');
    await expect(fetchWeather(places, { fetchImpl: async () => ({ ok: false, status: 429 }) })).rejects.toThrow(/limiting how often/);
    await expect(fetchWeather(places, { fetchImpl: async () => ({ ok: false, status: 503 }) })).rejects.toThrow('The forecast service answered with an error (503). Try again in a little while.');
    await expect(fetchWeather(places, { fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } }) })).rejects.toThrow(/couldn't be read/);
    await expect(fetchWeather(places, { fetchImpl: async () => ok({ error: true, reason: 'Latitude must be in range' }) })).rejects.toBeInstanceOf(ForecastError);
    const failure = await fetchWeather(places, { fetchImpl: async () => ({ ok: false, status: 429 }) }).catch((problem) => problem);
    expect(failure).toMatchObject({ name: 'ForecastError', status: 429 });
  });
});

describe('the sea', () => {
  test('only salt-water places are asked about, for the nearest open water, in feet and Fahrenheit', async () => {
    const fetchImpl = jest.fn(async () => ok([marineFor(), marineFor({ waves: 1.1 })]));
    const marine = await fetchMarine(places, { fetchImpl });
    const [url] = fetchImpl.mock.calls[0];
    expect(url.startsWith(`${MARINE_API}?`)).toBe(true);
    const asked = paramsOf(url);
    expect(asked.get('latitude')).toBe('40.450,40.480');
    expect(Object.fromEntries(asked)).toMatchObject({ hourly: 'wave_height,wave_period,sea_surface_temperature', cell_selection: 'sea', length_unit: 'imperial', temperature_unit: 'fahrenheit', timeformat: 'unixtime' });
    expect([...marine.keys()]).toEqual(['hook', 'bay']);
    expect(marine.get('hook').get((T0 + HOUR) * 1000)).toEqual({ waves: 2.4, period: 6.4, sea: 51.8 });
    expect(isSalt('surf') && isSalt('ocean') && isSalt('bay')).toBe(true);
    expect(isSalt('lake') || isSalt('river')).toBe(false);
  });

  test('a club with no salt water asks nothing; a place too far inland to have a sea is left out', async () => {
    const fetchImpl = jest.fn();
    expect((await fetchMarine([places[2]], { fetchImpl })).size).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
    const marine = await fetchMarine(places.slice(0, 2), { fetchImpl: async () => ok([marineFor(), marineFor({ land: true })]) });
    expect([...marine.keys()]).toEqual(['hook']);
  });
});

describe('the two as one', () => {
  test('each hour of the weather carries that hour\'s sea, matched by the instant', async () => {
    const weather = await fetchWeather(places.slice(0, 1), { fetchImpl: async () => ok(weatherFor()) });
    const marine = await fetchMarine(places.slice(0, 1), { fetchImpl: async () => ok(marineFor({ hours: 2 })) });
    const merged = mergeForecast(weather, marine).get('hook');
    expect(merged.hasSea).toBe(true);
    expect(merged.hours[0]).toMatchObject({ wind: 8, waves: 2.4, period: 6.4, sea: 51.8 });
    expect(merged.hours[3].waves).toBeUndefined(); // the sea's answer was shorter
    expect(mergeForecast(weather, new Map()).get('hook')).toMatchObject({ hasSea: false });
    expect(mergeForecast(weather, null).get('hook').hours[0].waves).toBeUndefined();
  });

  test('the whole page is two requests, and says when it was read', async () => {
    const fetchImpl = jest.fn(async (url) => ok(url.startsWith(MARINE_API) ? [marineFor(), marineFor()] : places.map(() => weatherFor())));
    const forecast = await fetchForecast(places, { fetchImpl, now: 1234 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(forecast).toMatchObject({ at: 1234, seaFailed: false });
    expect(forecast.byPlace.get('hook').hours[0].waves).toBe(2.4);
    expect(forecast.byPlace.get('lake').hasSea).toBe(false);
    expect(FRESH_FOR_MINUTES).toBe(60);
  });

  test('if only the sea can\'t be read the weather still stands, and the page is told', async () => {
    const fetchImpl = async (url) => (url.startsWith(MARINE_API) ? { ok: false, status: 502 } : ok(places.map(() => weatherFor())));
    const forecast = await fetchForecast(places, { fetchImpl });
    expect(forecast.seaFailed).toBe(true);
    expect(forecast.byPlace.size).toBe(3);
    expect(forecast.byPlace.get('hook').hasSea).toBe(false);
  });

  test('if the weather can\'t be read there is nothing to say, and the failure is the weather\'s', async () => {
    const fetchImpl = async (url) => (url.startsWith(MARINE_API) ? ok([marineFor(), marineFor()]) : { ok: false, status: 500 });
    await expect(fetchForecast(places, { fetchImpl })).rejects.toThrow('The forecast service answered with an error (500). Try again in a little while.');
  });

  test('no places, or places with nowhere to be, ask nothing', async () => {
    const fetchImpl = jest.fn();
    expect((await fetchForecast([], { fetchImpl })).byPlace.size).toBe(0);
    expect((await fetchForecast([{ id: 'x', kind: 'lake', lat: null, lng: 'here' }, { kind: 'lake', lat: 40, lng: -74 }], { fetchImpl })).byPlace.size).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('finding a town to move the map to', () => {
  test('up to six towns, parks or ZIP codes, with where they are', async () => {
    const fetchImpl = jest.fn(async () => ok({ results: [
      { id: 5101798, name: 'Keyport', latitude: 40.433, longitude: -74.2, admin1: 'New Jersey', country_code: 'US' },
      { id: 5799841, name: 'Keyport', latitude: 47.702, longitude: -122.621, admin1: 'Washington', country_code: 'US' },
      { id: 1, name: 'Nowhere' },
    ] }));
    const towns = await searchTowns('  Keyport ', { fetchImpl });
    const [url] = fetchImpl.mock.calls[0];
    expect(url.startsWith(`${PLACE_SEARCH_API}?`)).toBe(true);
    expect(Object.fromEntries(paramsOf(url))).toMatchObject({ name: 'Keyport', count: '6', format: 'json' });
    expect(towns).toEqual([
      { id: '5101798', name: 'Keyport', region: 'New Jersey, US', lat: 40.433, lng: -74.2 },
      { id: '5799841', name: 'Keyport', region: 'Washington, US', lat: 47.702, lng: -122.621 },
    ]);
  });

  test('a letter is not a search, and no match is an empty list', async () => {
    const fetchImpl = jest.fn(async () => ok({}));
    expect(await searchTowns('k', { fetchImpl })).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await searchTowns('zzzz', { fetchImpl })).toEqual([]);
  });
});
