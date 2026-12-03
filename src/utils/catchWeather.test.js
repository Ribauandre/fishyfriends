import {
  PAST_WEATHER_API, PRESSURE_STEADY_HPA, RECENT_DAYS, RECENT_WEATHER_API, WEATHER_COLUMNS, attachWeather, cleanHour, cleanWeather, fetchCatchWeather, forgetCatchWeather,
  hourText, inchesOfMercury, pressureWord, weatherFacts, weatherFromAnswer, weatherFromRow, weatherLine, weatherPlace, weatherToRow, weatherWhen,
} from './catchWeather';

const pad = (value) => String(value).padStart(2, '0');
// An answer shaped like Open-Meteo's own for two days (read off both live services, December
// 2026): local times as text, an hour to a row, and a row a day. The day asked about is the
// second one; `hours` overrides hours of it by number.
function answerFor(date, { hours = {}, daily = {}, blank = false } = {}) {
  const before = new Date(Date.parse(`${date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const time = [before, date].flatMap((day) => Array.from({ length: 24 }, (unused, hour) => `${day}T${pad(hour)}:00`));
  const base = { temperature_2m: 50, weather_code: 3, wind_speed_10m: 8, wind_gusts_10m: 14, wind_direction_10m: 315, cloud_cover: 80, pressure_msl: 1016, precipitation: 0 };
  const hourly = { time };
  for (const [name, value] of Object.entries(base)) hourly[name] = time.map((text, index) => (blank ? null : (index >= 24 && hours[index - 24] && name in hours[index - 24] ? hours[index - 24][name] : value)));
  return {
    latitude: 40.46, longitude: -74, utc_offset_seconds: -18000, timezone: 'America/New_York', hourly,
    daily: { time: [before, date], temperature_2m_max: [52, blank ? null : 57], temperature_2m_min: [41, blank ? null : 44], precipitation_sum: [0, blank ? null : 0.12], weather_code: [3, blank ? null : 61], wind_speed_10m_max: [12, blank ? null : 19.4], wind_gusts_10m_max: [20, blank ? null : 31], wind_direction_10m_dominant: [300, blank ? null : 228], ...daily },
  };
}
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const NOW = Date.parse('2026-12-03T15:00:00Z');

beforeEach(() => forgetCatchWeather());

describe('where the weather is asked about', () => {
  test('the photo\'s position to a hundredth of a degree: about a kilometre, never the spot itself', () => {
    expect(weatherPlace(40.46123, -73.99771)).toEqual({ lat: 40.46, lng: -74 });
    expect(weatherPlace('39.80549', '-74.09462')).toEqual({ lat: 39.81, lng: -74.09 });
    expect(weatherPlace(-33.8568, 151.2153)).toEqual({ lat: -33.86, lng: 151.22 });
  });

  test('nothing for something that isn\'t a position', () => {
    for (const [lat, lng] of [[null, -74], [40, undefined], ['', ''], ['north', -74], [91, 0], [0, 181], [NaN, 1]]) expect(weatherPlace(lat, lng)).toBeNull();
  });

  test('an hour is 0 to 23 or nothing', () => {
    expect([0, 9, 23].map(cleanHour)).toEqual([0, 9, 23]);
    expect([-1, 24, 9.5, '9', null, undefined].map(cleanHour)).toEqual([null, null, null, null, null, null]);
  });
});

describe('what an answer says about a catch\'s day', () => {
  const body = answerFor('2026-11-28', { hours: {
    6: { pressure_msl: 1012.0 },
    9: { temperature_2m: 47.7, weather_code: 61, wind_speed_10m: 22.9, wind_gusts_10m: 30.4, wind_direction_10m: 262, cloud_cover: 100, pressure_msl: 1009.5 },
  } });

  test('at the photo\'s hour: that hour\'s air, wind, sky and barometer, with the day\'s high, low and rain', () => {
    expect(weatherFromAnswer(body, { date: '2026-11-28', hour: 9 })).toEqual({
      day: '2026-11-28', hour: 9, tempF: 47.7, highF: 57, lowF: 44, windMph: 22.9, gustMph: 30.4, windDir: 262, cloudPct: 100, code: 61, rainIn: 0.12,
      pressureHpa: 1009.5, pressureChange: -2.5,
    });
  });

  test('the barometer\'s change is over the three hours before, reaching back into the day before in the small hours', () => {
    const early = answerFor('2026-11-28', { hours: { 1: { pressure_msl: 1019.4 } } });
    expect(weatherFromAnswer(early, { date: '2026-11-28', hour: 1 }).pressureChange).toBe(3.4);
    expect(weatherFromAnswer(early, { date: '2026-11-28', hour: 14 }).pressureChange).toBe(0);
  });

  test('with no hour, the day\'s own: its strongest wind and gust, where it mostly blew from, its worst sky, the average cloud and barometer', () => {
    expect(weatherFromAnswer(body, { date: '2026-11-28' })).toEqual({
      day: '2026-11-28', hour: null, tempF: null, highF: 57, lowF: 44, windMph: 19.4, gustMph: 31, windDir: 228, cloudPct: 81, code: 61, rainIn: 0.12,
      pressureHpa: 1015.6, pressureChange: null,
    });
    // An hour the answer doesn't have is a whole day too.
    expect(weatherFromAnswer(body, { date: '2026-11-28', hour: 24 }).hour).toBeNull();
    expect(weatherFromAnswer(body, { date: '2026-11-28', hour: '9' }).hour).toBeNull();
  });

  test('nothing for a day the answer doesn\'t cover, or covers with no numbers', () => {
    expect(weatherFromAnswer(body, { date: '2026-11-29', hour: 9 })).toBeNull();
    expect(weatherFromAnswer(answerFor('2026-11-28', { blank: true }), { date: '2026-11-28', hour: 9 })).toBeNull();
    expect(weatherFromAnswer(null, { date: '2026-11-28' })).toBeNull();
    expect(weatherFromAnswer({ hourly: {}, daily: {} }, { date: '2026-11-28' })).toBeNull();
    expect(weatherFromAnswer(body, { date: 'yesterday' })).toBeNull();
    expect(weatherFromAnswer(body)).toBeNull();
  });

  test('an hour with no reading of its own falls back to the day', () => {
    const gap = answerFor('2026-11-28', { hours: { 9: { temperature_2m: null } } });
    expect(weatherFromAnswer(gap, { date: '2026-11-28', hour: 9 })).toMatchObject({ hour: null, tempF: null, windMph: 19.4 });
  });
});

describe('asking for it', () => {
  test('a recent catch asks the forecast service, once, for the day and the one before, about a rounded position', async () => {
    const fetchImpl = jest.fn(async () => ok(answerFor('2026-11-28')));
    const weather = await fetchCatchWeather({ lat: 40.46123, lng: -73.99771, date: '2026-11-28', hour: 9 }, { now: NOW, fetchImpl });
    expect(weather).toMatchObject({ day: '2026-11-28', hour: 9, tempF: 50, windMph: 8 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const url = new URL(fetchImpl.mock.calls[0][0]);
    expect(`${url.origin}${url.pathname}`).toBe(RECENT_WEATHER_API);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ latitude: '40.46', longitude: '-74.00', start_date: '2026-11-27', end_date: '2026-11-28', timezone: 'auto', wind_speed_unit: 'mph', temperature_unit: 'fahrenheit', precipitation_unit: 'inch' });
    expect(url.searchParams.get('hourly')).toContain('pressure_msl');
    expect(url.searchParams.get('daily')).toContain('wind_direction_10m_dominant');
    // Nothing of the member, no key, and not the position as the photo had it.
    expect(fetchImpl.mock.calls[0][0]).not.toMatch(/40\.461|73\.997|key|token|email/i);
  });

  test('today\'s catch is recent; an old one goes straight to the archive', async () => {
    const fetchImpl = jest.fn(async (url) => ok(answerFor(new URL(url).searchParams.get('end_date'))));
    await fetchCatchWeather({ lat: 40.46, lng: -74, date: '2026-12-03', hour: 8 }, { now: NOW, fetchImpl });
    expect(fetchImpl.mock.calls[0][0].startsWith(RECENT_WEATHER_API)).toBe(true);
    await fetchCatchWeather({ lat: 40.46, lng: -74, date: '2026-07-11', hour: 8 }, { now: NOW, fetchImpl });
    expect(fetchImpl.mock.calls[1][0].startsWith(PAST_WEATHER_API)).toBe(true);
    expect(RECENT_DAYS).toBe(60);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('if the forecast service has nothing for a recent day the archive is asked', async () => {
    const fetchImpl = jest.fn(async (url) => (url.startsWith(RECENT_WEATHER_API) ? { ok: false, status: 400, json: async () => ({ error: true }) } : ok(answerFor('2026-10-20'))));
    const weather = await fetchCatchWeather({ lat: 40.46, lng: -74, date: '2026-10-20' }, { now: NOW, fetchImpl });
    expect(weather).toMatchObject({ day: '2026-10-20', hour: null, highF: 57 });
    expect(fetchImpl.mock.calls.map(([url]) => new URL(url).host)).toEqual(['api.open-meteo.com', 'archive-api.open-meteo.com']);
  });

  test('the same place and day is asked about once: another hour, or the whole day, is read from the answer in hand', async () => {
    const fetchImpl = jest.fn(async () => ok(answerFor('2026-11-28', { hours: { 15: { temperature_2m: 61 } } })));
    const first = await fetchCatchWeather({ lat: 40.461, lng: -73.998, date: '2026-11-28', hour: 9 }, { now: NOW, fetchImpl });
    const second = await fetchCatchWeather({ lat: 40.459, lng: -74.002, date: '2026-11-28', hour: 15 }, { now: NOW, fetchImpl });
    const third = await fetchCatchWeather({ lat: 40.46, lng: -74, date: '2026-11-28' }, { now: NOW, fetchImpl });
    expect([first.tempF, second.tempF, third.tempF]).toEqual([50, 61, null]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    // Another day, or another place, is another question.
    await fetchCatchWeather({ lat: 40.46, lng: -74, date: '2026-11-27' }, { now: NOW, fetchImpl });
    await fetchCatchWeather({ lat: 39.8, lng: -74.09, date: '2026-11-28' }, { now: NOW, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  test('a failure is no weather, never an error, and is not remembered', async () => {
    const down = jest.fn(async () => { throw new TypeError('Failed to fetch'); });
    await expect(fetchCatchWeather({ lat: 40.46, lng: -74, date: '2026-11-28', hour: 9 }, { now: NOW, fetchImpl: down })).resolves.toBeNull();
    expect(down).toHaveBeenCalledTimes(2); // the forecast service, then the archive
    const junk = jest.fn(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token'); } }));
    await expect(fetchCatchWeather({ lat: 40.46, lng: -74, date: '2026-11-28' }, { now: NOW, fetchImpl: junk })).resolves.toBeNull();
    const refused = jest.fn(async () => ok({ error: true, reason: 'out of allowed range' }));
    await expect(fetchCatchWeather({ lat: 40.46, lng: -74, date: '2026-11-28' }, { now: NOW, fetchImpl: refused })).resolves.toBeNull();
    // The next ask tries again, and gets it.
    const up = jest.fn(async () => ok(answerFor('2026-11-28')));
    await expect(fetchCatchWeather({ lat: 40.46, lng: -74, date: '2026-11-28', hour: 9 }, { now: NOW, fetchImpl: up })).resolves.toMatchObject({ tempF: 50 });
    expect(up).toHaveBeenCalledTimes(1);
  });

  test('nothing is asked about a day that hasn\'t come, a year before the archive, or something that isn\'t a place or a day', async () => {
    const fetchImpl = jest.fn(async (url) => ok(answerFor(new URL(url).searchParams.get('end_date'))));
    for (const ask of [
      { lat: 40.46, lng: -74, date: '2026-12-06' }, { lat: 40.46, lng: -74, date: '1939-07-04' }, { lat: null, lng: -74, date: '2026-11-28' },
      { lat: 40.46, lng: -74, date: '' }, { lat: 40.46, lng: -74, date: 'last Tuesday' }, { lat: 40.46, lng: -74, date: '2026-13-40' }, undefined,
    ]) {
      // eslint-disable-next-line no-await-in-loop
      await expect(fetchCatchWeather(ask, { now: NOW, fetchImpl })).resolves.toBeNull();
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    // Tomorrow by this clock may be today where the fish was caught: that one is asked.
    await fetchCatchWeather({ lat: -33.86, lng: 151.22, date: '2026-12-04' }, { now: NOW, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('kept as the database keeps it', () => {
  const weather = { day: '2026-11-28', hour: 9, tempF: 47.74, highF: 57.04, lowF: 43.96, windMph: 22.94, gustMph: 30.44, windDir: 262.4, cloudPct: 99.6, code: 61, rainIn: 0.1234, pressureHpa: 1009.54, pressureChange: -2.46 };

  test('rounded to the columns\' own places, so what the form shows is what is saved and read back', () => {
    expect(cleanWeather(weather)).toEqual({ day: '2026-11-28', hour: 9, tempF: 47.7, highF: 57, lowF: 44, windMph: 22.9, gustMph: 30.4, windDir: 262, cloudPct: 100, code: 61, rainIn: 0.12, pressureHpa: 1009.5, pressureChange: -2.5 });
    expect(cleanWeather(cleanWeather(weather))).toEqual(cleanWeather(weather));
  });

  test('held inside the limits the table checks', () => {
    expect(cleanWeather({ ...weather, tempF: 900, windMph: -4, gustMph: 9999, windDir: 400, cloudPct: 140, code: 250, rainIn: -1, pressureHpa: 20, pressureChange: 500 }))
      .toMatchObject({ tempF: 150, windMph: 0, gustMph: 400, windDir: 360, cloudPct: 100, code: 99, rainIn: 0, pressureHpa: 800, pressureChange: 99 });
  });

  test('a whole day has no hour, no temperature of the moment and no change in the barometer', () => {
    expect(cleanWeather({ ...weather, hour: null })).toMatchObject({ hour: null, tempF: null, pressureChange: null, highF: 57 });
    expect(cleanWeather({ ...weather, hour: 31 })).toMatchObject({ hour: null, tempF: null });
  });

  test('to a row and back again', () => {
    const row = weatherToRow(weather);
    expect(row).toEqual({ observed_on: '2026-11-28', observed_hour: 9, temp_f: 47.7, high_f: 57, low_f: 44, wind_mph: 22.9, gust_mph: 30.4, wind_dir: 262, cloud_pct: 100, weather_code: 61, rain_in: 0.12, pressure_hpa: 1009.5, pressure_change: -2.5 });
    // The database hands numerics back as text.
    const stored = { id: 'w1', user_id: 'me', fish_year_catch_id: 'c1', ...Object.fromEntries(Object.entries(row).map(([name, value]) => [name, typeof value === 'number' && !Number.isInteger(value) ? String(value) : value])) };
    expect(weatherFromRow(stored)).toEqual({ ...cleanWeather(weather), id: 'w1', user_id: 'me' });
    for (const column of Object.keys(row)) expect(WEATHER_COLUMNS).toContain(column);
  });

  test('nothing for something that isn\'t a record', () => {
    expect(cleanWeather(null)).toBeNull();
    expect(cleanWeather({ tempF: 50 })).toBeNull();
    expect(weatherToRow({ day: 'Tuesday' })).toBeNull();
    expect(weatherFromRow(null)).toBeNull();
    expect(weatherFromRow({ temp_f: 50 })).toBeNull();
  });

  test('put on the rows of catches it belongs to, and on no others', () => {
    const rows = [{ id: 'c1', species: 'Striped Bass' }, { id: 'c2', species: 'Fluke' }];
    const stored = [{ id: 'w1', user_id: 'me', fish_year_catch_id: 'c2', ...weatherToRow(weather) }, { id: 'w2', user_id: 'me', fish_year_catch_id: null, personal_best_id: 'c1', ...weatherToRow(weather) }];
    const out = attachWeather(rows, stored, 'fish_year_catch_id');
    expect(out[0]).toBe(rows[0]);
    expect(out[1]).toEqual({ ...rows[1], weather: { ...cleanWeather(weather), id: 'w1', user_id: 'me' } });
    expect(attachWeather(rows, [], 'fish_year_catch_id')).toBe(rows);
    expect(attachWeather(rows, null, 'fish_year_catch_id')).toBe(rows);
    expect(attachWeather(null, stored, 'fish_year_catch_id')).toEqual([]);
  });
});

describe('in words', () => {
  const atNine = { day: '2026-11-28', hour: 9, tempF: 47.7, highF: 57, lowF: 44, windMph: 22.9, gustMph: 30.4, windDir: 262, cloudPct: 100, code: 61, rainIn: 0.12, pressureHpa: 1009.5, pressureChange: -2.5 };
  const allDay = { ...atNine, hour: null, tempF: null, windMph: 19.4, gustMph: 31, windDir: 228, code: 3, pressureChange: null };

  test('a line for the form and a shorter one for a label', () => {
    expect(weatherLine(atNine)).toBe('48°F · Wind W 23 mph · Light rain');
    expect(weatherLine(atNine, { short: true })).toBe('48°F · Light rain');
    expect(weatherLine(allDay)).toBe('44 to 57°F · Wind SW up to 19 mph · Overcast');
    expect(weatherLine(allDay, { short: true })).toBe('44 to 57°F · Overcast');
    expect(weatherLine({ ...atNine, windMph: 0.3 })).toBe('48°F · Calm · Light rain');
    expect(weatherLine({ ...atNine, windDir: null, code: null })).toBe('48°F · Wind 23 mph');
    expect(weatherLine(null)).toBe('');
  });

  test('when it is of', () => {
    expect(weatherWhen(atNine)).toBe('at 9 AM');
    expect(weatherWhen({ ...atNine, hour: 0 })).toBe('at 12 AM');
    expect(weatherWhen({ ...atNine, hour: 12 })).toBe('at 12 PM');
    expect(weatherWhen({ ...atNine, hour: 17 })).toBe('at 5 PM');
    expect(weatherWhen(allDay)).toBe('that day');
    expect(hourText(null)).toBe('');
  });

  test('everything kept, a line a fact', () => {
    expect(weatherFacts(atNine)).toEqual([
      { name: 'Air', value: '48°F, 44 to 57°F that day' },
      { name: 'Wind', value: 'W 23 mph, gusts 30' },
      { name: 'Sky', value: 'Light rain, 100% cloud' },
      { name: 'Rain that day', value: '0.12 in' },
      { name: 'Barometer', value: '29.81 inHg, falling' },
    ]);
    expect(weatherFacts(allDay)).toEqual([
      { name: 'Air', value: '44 to 57°F' },
      { name: 'Wind', value: 'SW up to 19 mph, gusts 31' },
      { name: 'Sky', value: 'Overcast, 100% cloud' },
      { name: 'Rain that day', value: '0.12 in' },
      { name: 'Barometer', value: '29.81 inHg' },
    ]);
    expect(weatherFacts({ ...atNine, rainIn: 0, gustMph: 25 }).map((fact) => fact.value)).toEqual(expect.arrayContaining(['None', 'W 23 mph']));
    expect(weatherFacts({ ...atNine, rainIn: 0.04 }).find((fact) => fact.name === 'Rain that day').value).toBe('A trace');
    expect(weatherFacts(null)).toEqual([]);
  });

  test('the barometer is rising or falling once it has moved a millibar in three hours', () => {
    expect(PRESSURE_STEADY_HPA).toBe(1);
    expect([1, 2.4, -1, -3, 0.9, -0.9, 0].map(pressureWord)).toEqual(['rising', 'rising', 'falling', 'falling', 'steady', 'steady', 'steady']);
    expect(pressureWord(null)).toBe('');
    expect(inchesOfMercury(1013.25)).toBe('29.92');
  });
});
