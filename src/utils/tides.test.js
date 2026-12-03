import { HALF_DAY, LATE_MINUTES, NEAR_MILES, SAME_WATER_MINUTES, TIDES_API, TURN_REACH_MILES, TideError, clockAt, dayStart, feetText, fetchTides, tideAt, tideHeading, tideHeightsText, tideSpan, laterText, loadStations, milesBetween, nearStations, recallStation, rememberStation, stationFor, tideText, tidesOfDay, tidesText } from './tides';

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const nearestStation = (place, stations, options = {}) => nearStations(place, stations, { ...options, count: 1 })[0] || null;
// An answer shaped like NOAA's own (read off the live service, December 2026): GMT times to
// the minute, feet as text, H or L.
const PREDICTIONS = { predictions: [
  { t: '2026-12-03 01:20', v: '0.118', type: 'L' }, { t: '2026-12-03 07:35', v: '4.547', type: 'H' }, { t: '2026-12-03 13:44', v: '0.611', type: 'L' },
  { t: '2026-12-03 19:50', v: '4.139', type: 'H' }, { t: '2026-12-04 02:14', v: '0.165', type: 'L' }, { t: '2026-12-04 08:29', v: '4.582', type: 'H' },
] };
const NJ = -18000;

describe('NOAA\'s stations', () => {
  test('the table that ships with the app has a few thousand of them, each with an id, a name, a position and (mostly) when its tide turns', async () => {
    const stations = await loadStations();
    expect(stations.length).toBeGreaterThan(3000);
    for (const station of stations) {
      expect(station.id).toMatch(/^[A-Za-z0-9]{4,12}$/);
      expect(station.name.length).toBeGreaterThan(1);
      expect(Math.abs(station.lat) <= 90 && Math.abs(station.lng) <= 180).toBe(true);
    }
    expect(new Set(stations.map((station) => station.id)).size).toBe(stations.length);
    expect(stations.find((station) => station.id === '8531680')).toMatchObject({ id: '8531680', name: 'Sandy Hook, Fort Hancock', lat: 40.467, lng: -74.009 });
    // When it turns: minutes round the moon's half day, or null where the tide doesn't keep that time.
    for (const station of stations) expect(station.turn === null || (Number.isInteger(station.turn) && station.turn >= 0 && station.turn < HALF_DAY)).toBe(true);
    // Every station on the club's own coast has one (New Jersey and the waters beside it).
    const home = stations.filter((station) => station.lat > 38.4 && station.lat < 42 && station.lng > -76 && station.lng < -71.5);
    expect(home.length).toBeGreaterThan(300);
    expect(home.every((station) => station.turn !== null)).toBe(true);
    // Asked for again, it is the same list, not a second load.
    expect(await loadStations()).toBe(stations);
  });

  test('the nearest one, and how far off it is', async () => {
    const stations = await loadStations();
    expect(nearestStation({ lat: 40.45, lng: -73.985 }, stations)).toMatchObject({ id: '8531680', name: 'Sandy Hook, Fort Hancock', miles: 1.7 });
    expect(nearestStation({ lat: 40.103, lng: -74.033 }, stations)).toMatchObject({ id: '8532591', name: 'Manasquan Inlet, USCG Station' });
    for (const place of [{ lat: 40.48, lng: -74.15 }, { lat: 39.8, lng: -74.09 }, { lat: 39.92, lng: -74.105 }]) {
      const station = nearestStation(place, stations);
      expect(station.miles).toBeLessThan(6);
    }
  });

  test('a place with no station within twenty miles has none: a lake in the hills, a beach in another country', async () => {
    const stations = await loadStations();
    expect(NEAR_MILES).toBe(20);
    expect(nearestStation({ lat: 40.95, lng: -74.63 }, stations)).toBeNull(); // Lake Hopatcong
    expect(nearestStation({ lat: 43.37, lng: -8.4 }, stations)).toBeNull(); // A Coruña
    expect(nearestStation({ lat: 40.45, lng: -73.985 }, stations, { within: 1 })).toBeNull();
    expect(nearestStation({ lat: 'north', lng: -74 }, stations)).toBeNull();
    expect(nearestStation(null, stations)).toBeNull();
    expect(nearestStation({ lat: 40, lng: -74 }, null)).toBeNull();
  });

  test('the nearest few are offered, nearest first, each with how long after the first of them its tide turns', async () => {
    const stations = await loadStations();
    // Island Beach State Park's ocean beach: the nearest station is on the bay side of the island.
    const near = nearStations({ lat: 39.8, lng: -74.09, kind: 'surf' }, stations);
    expect(near.map((station) => station.name).slice(0, 2)).toEqual(['Island Beach, Sedge Islands', 'Barnegat Inlet, USCG Station']);
    expect(near).toHaveLength(5);
    expect(near.map((station) => station.miles)).toEqual([...near.map((station) => station.miles)].sort((a, b) => a - b));
    // The inlet turns within half an hour of the open beach up the coast, which is first; the
    // bay side of the island three or four hours after that.
    expect(near[1].later).toBeLessThanOrEqual(SAME_WATER_MINUTES);
    expect(near[0].later).toBeGreaterThan(170);
    expect(near[0].later).toBeLessThan(270);
    expect(nearStations({ lat: 39.8, lng: -74.09 }, stations, { count: 2 })).toHaveLength(2);
    expect(nearStations({ lat: 40.95, lng: -74.63 }, stations)).toEqual([]);
  });

  test('a beach passes over a nearest station that is hours behind: the bay side of a barrier island is not the surf', async () => {
    const stations = await loadStations();
    // Island Beach State Park, the two ways: the surf, and the bay behind it from the same sand.
    expect(stationFor({ lat: 39.8, lng: -74.09, kind: 'surf' }, stations)).toMatchObject({ name: 'Barnegat Inlet, USCG Station', miles: 2.9 });
    expect(stationFor({ lat: 39.8, lng: -74.09, kind: 'ocean' }, stations)).toMatchObject({ name: 'Barnegat Inlet, USCG Station' });
    expect(stationFor({ lat: 39.8, lng: -74.09, kind: 'bay' }, stations)).toMatchObject({ name: 'Island Beach, Sedge Islands' });
    // Barnegat Bay's pin is on the bay: the pier a few hundred yards off, four hours behind the ocean and right.
    expect(stationFor({ lat: 39.92, lng: -74.105, kind: 'bay' }, stations)).toMatchObject({ name: 'Barnegat Pier' });
    // Where the nearest turns with the coast, near enough, it is the one: Sandy Hook, Atlantic City, Cape May.
    expect(stationFor({ lat: 40.45, lng: -73.985, kind: 'surf' }, stations)).toMatchObject({ id: '8531680' });
    expect(stationFor({ lat: 39.355, lng: -74.42, kind: 'surf' }, stations)).toMatchObject({ name: 'Atlantic City (Ocean)' });
    expect(stationFor({ lat: 38.93, lng: -74.92, kind: 'surf' }, stations)).toMatchObject({ name: 'Cape May, Atlantic Ocean' });
    // Up and down the shore, the station behind the island gives way to the one on the ocean.
    expect(stationFor({ lat: 40.36, lng: -73.972, kind: 'surf' }, stations)).toMatchObject({ name: 'Long Branch (fishing pier)' }); // Sea Bright: the nearest is on the river
    expect(stationFor({ lat: 39.944, lng: -74.068, kind: 'surf' }, stations)).toMatchObject({ name: 'Seaside Heights, ocean' });
    expect(stationFor({ lat: 39.4, lng: -74.36, kind: 'surf' }, stations)).toMatchObject({ name: 'Atlantic City (Ocean)' }); // Brigantine
    expect(stationFor({ lat: 40.59, lng: -73.51, kind: 'surf' }, stations)).toMatchObject({ name: 'Jones Inlet (Point Lookout)' }); // Jones Beach: creeks behind it
    // A pier on the ocean is not passed over for a bay behind it that NOAA's table has turning early.
    expect(stationFor({ lat: 38.33, lng: -75.085, kind: 'surf' }, stations)).toMatchObject({ name: 'OCEAN CITY (FISHING PIER)' });
    expect(stationFor({ lat: 40.95, lng: -74.63, kind: 'surf' }, stations)).toBeNull();
  });

  test('the rule, on stations made to order', () => {
    const at = (id, miles, turn) => ({ id, name: id, lat: 40 + miles / 69.09, lng: -74, turn });
    const here = { lat: 40, lng: -74 };
    expect([TURN_REACH_MILES, LATE_MINUTES, SAME_WATER_MINUTES]).toEqual([15, 45, 30]);
    // A back-bay creek nearest, the bay, then two on the ocean ten minutes apart.
    const coast = [at('creek', 1, 500), at('bay', 2, 430), at('pier', 4, 300), at('inlet', 6, 290), at('far', 30, 100)];
    expect(nearStations({ ...here, kind: 'surf' }, coast).map((station) => [station.id, station.later])).toEqual([['creek', 210], ['bay', 140], ['pier', 10], ['inlet', 0]]);
    // Passing over the creek, it reads the nearest of those within half an hour of the first, not the first itself.
    expect(stationFor({ ...here, kind: 'surf' }, coast).id).toBe('pier');
    expect(stationFor({ ...here, kind: 'ocean' }, coast).id).toBe('pier');
    expect(stationFor({ ...here, kind: 'bay' }, coast).id).toBe('creek');
    expect(stationFor({ ...here, kind: 'lake' }, coast).id).toBe('creek');
    // A nearest station that turns within three quarters of an hour of the first is on the coast's clock: kept.
    expect(stationFor({ ...here, kind: 'surf' }, [at('hook', 1, 335), at('pier', 4, 300), at('inlet', 6, 290)]).id).toBe('hook');
    expect(stationFor({ ...here, kind: 'surf' }, [at('hook', 1, 336), at('pier', 4, 300), at('inlet', 6, 290)]).id).toBe('pier');
    // The clock goes round: twenty minutes before the half day is out is earlier than ten minutes into the next.
    const round = [at('a', 1, 10), at('b', 2, 725)];
    expect(nearStations({ ...here, kind: 'surf' }, round).map((station) => station.later)).toEqual([30, 0]);
    expect(stationFor({ ...here, kind: 'surf' }, [at('a', 1, 60), at('b', 2, 725)]).id).toBe('b');
    // The first is looked for within fifteen miles: an early station past that is offered, with its time, and not followed.
    const sparse = [at('sound', 1, 400), at('inlet', 13, 220), at('beyond', 18, 100)];
    expect(stationFor({ ...here, kind: 'surf' }, sparse).id).toBe('inlet');
    expect(nearStations({ ...here, kind: 'surf' }, sparse).map((station) => [station.id, station.later])).toEqual([['sound', 180], ['inlet', 0], ['beyond', 625]]);
    expect(stationFor({ ...here, kind: 'surf' }, [at('sound', 1, 400), at('beyond', 18, 100)]).id).toBe('sound');
    // Stations spread over more than half a tide are two seas, or too far apart to say which is first: nobody is, and the nearest is read.
    const twoSeas = [at('east', 1, 400), at('middle', 3, 200), at('west', 5, 20)];
    expect(nearStations({ ...here, kind: 'surf' }, twoSeas).map((station) => station.later)).toEqual([null, null, null]);
    expect(stationFor({ ...here, kind: 'surf' }, twoSeas).id).toBe('east');
    // No times to go by (a once-a-day tide): the nearest.
    const gulf = [at('one', 1, null), at('two', 2, null)];
    expect(nearStations({ ...here, kind: 'surf' }, gulf).map((station) => station.later)).toEqual([null, null]);
    expect(stationFor({ ...here, kind: 'surf' }, gulf).id).toBe('one');
    // A nearest station with no time can't be judged late: it is read.
    expect(stationFor({ ...here, kind: 'surf' }, [at('one', 1, null), at('two', 2, 100)]).id).toBe('one');
    // One station is first by default; several that turn together are all first.
    expect(nearStations({ ...here, kind: 'surf' }, [at('only', 2, 123)]).map((station) => station.later)).toEqual([0]);
    expect(nearStations({ ...here, kind: 'surf' }, [at('a', 1, 300), at('b', 2, 300), at('c', 3, 300)]).map((station) => station.later)).toEqual([0, 0, 0]);
    // The one a place reads is on its list even when five are nearer.
    const crowded = [at('c1', 1, 400), at('c2', 2, 400), at('c3', 3, 400), at('c4', 4, 400), at('c5', 5, 400), at('ocean', 12, 200)];
    expect(nearStations({ ...here, kind: 'surf' }, crowded).map((station) => station.id)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'ocean']);
    expect(nearStations({ ...here, kind: 'bay' }, crowded).map((station) => station.id)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']);
  });

  test('how far behind a station runs is said to the quarter hour', () => {
    expect([0, 7, 8, 12, 27, 52].map(laterText)).toEqual(['first to turn', 'first to turn', '10 min later', '10 min later', '25 min later', '50 min later']);
    expect([53, 70, 85, 186, 245, 270].map(laterText)).toEqual(['1 h later', '1 h 15 later', '1 h 30 later', '3 h later', '4 h later', '4 h 30 later']);
    expect(laterText(null)).toBe('');
    expect(laterText(undefined)).toBe('');
  });

  test('a reader\'s pick of station is remembered for that place on the device', () => {
    window.localStorage.clear();
    expect(recallStation('place-1')).toBe('');
    rememberStation('place-1', '8533615');
    rememberStation('place-2', '8531680');
    expect(recallStation('place-1')).toBe('8533615');
    expect(recallStation('place-2')).toBe('8531680');
    window.localStorage.setItem('fishyfriends:tide-stations', 'not json');
    expect(recallStation('place-1')).toBe('');
    expect(() => rememberStation('place-1', '8533615')).not.toThrow();
  });

  test('distances are miles over the ground', () => {
    expect(milesBetween({ lat: 40, lng: -74 }, { lat: 41, lng: -74 })).toBeCloseTo(69.1, 0);
    expect(milesBetween({ lat: 40, lng: -74 }, { lat: 40, lng: -74 })).toBe(0);
  });
});

describe('a station\'s highs and lows', () => {
  test('are asked for as predictions from a GMT day, nine days of them, highs and lows only', async () => {
    const fetchImpl = jest.fn(async () => ok(PREDICTIONS));
    const tides = await fetchTides('8531680', Date.parse('2026-12-03T05:00:00Z'), { fetchImpl });
    const [url] = fetchImpl.mock.calls[0];
    expect(url.startsWith(`${TIDES_API}?`)).toBe(true);
    expect(Object.fromEntries(new URLSearchParams(url.split('?')[1]))).toEqual({ product: 'predictions', begin_date: '20261202', range: '264', datum: 'MLLW', station: '8531680', time_zone: 'gmt', units: 'english', interval: 'hilo', format: 'json' });
    expect(tides).toHaveLength(6);
    expect(tides[1]).toEqual({ t: Date.parse('2026-12-03T07:35:00Z'), high: true, feet: 4.547 });
    expect(tides[0]).toMatchObject({ high: false, feet: 0.118 });
  });

  test('a station id that isn\'t one, or no day to start from, asks nothing', async () => {
    const fetchImpl = jest.fn();
    expect(await fetchTides('85316 80; drop', Date.now(), { fetchImpl })).toEqual([]);
    expect(await fetchTides('', Date.now(), { fetchImpl })).toEqual([]);
    expect(await fetchTides('8531680', NaN, { fetchImpl })).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('what goes wrong is said plainly', async () => {
    await expect(fetchTides('8531680', Date.now(), { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } })).rejects.toThrow('Couldn\'t reach the tide tables. Check your connection and try again.');
    await expect(fetchTides('0000000', Date.now(), { fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ error: { message: ' The station is not a valid station or there is system error.' } }) }) })).rejects.toThrow('The tide tables have nothing for this station just now.');
    await expect(fetchTides('8531680', Date.now(), { fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } }) })).rejects.toBeInstanceOf(TideError);
    expect(await fetchTides('8531680', Date.now(), { fetchImpl: async () => ok({ predictions: [{ t: 'soon', v: 'high', type: 'H' }] }) })).toEqual([]);
  });
});

describe('a day\'s tides at a place', () => {
  const tides = PREDICTIONS.predictions.map((row) => ({ t: Date.parse(`${row.t.replace(' ', 'T')}:00Z`), high: row.type === 'H', feet: Number(row.v) }));

  test('are the ones that fall inside that day on the place\'s own clock', () => {
    // 3 December in New Jersey runs from 05:00 GMT on the 3rd to 05:00 on the 4th.
    const day = tidesOfDay(tides, dayStart('2026-12-03', NJ));
    expect(day.map((tide) => tideText(tide, NJ))).toEqual(['High 2:35 AM', 'Low 8:44 AM', 'High 2:50 PM', 'Low 9:14 PM']);
    expect(tidesText(day, NJ)).toBe('High 2:35 AM · Low 8:44 AM · High 2:50 PM · Low 9:14 PM');
    expect(tidesOfDay(tides, dayStart('2026-12-02', NJ)).map((tide) => tideText(tide, NJ))).toEqual(['Low 8:20 PM']);
    expect(tidesOfDay(null, dayStart('2026-12-03', NJ))).toEqual([]);
    expect(tidesText([], NJ)).toBe('');
  });

  test('the clock is twelve hours with noon and midnight as twelve', () => {
    expect(clockAt(Date.parse('2026-12-03T05:00:00Z'), NJ)).toBe('12:00 AM');
    expect(clockAt(Date.parse('2026-12-03T17:05:00Z'), NJ)).toBe('12:05 PM');
    expect(clockAt(Date.parse('2026-12-03T04:59:00Z'), NJ)).toBe('11:59 PM');
    expect(clockAt(Date.parse('2026-12-03T12:00:00Z'))).toBe('12:00 PM');
    expect(dayStart('2026-12-03', NJ)).toBe(Date.parse('2026-12-03T05:00:00Z'));
    expect(dayStart('2026-12-03')).toBe(Date.parse('2026-12-03T00:00:00Z'));
  });
});

describe('the curve between the turns', () => {
  const H = 60 * 60 * 1000;
  const turns = [{ t: 0, high: false, feet: 0.2 }, { t: 6 * H, high: true, feet: 4.8 }, { t: 12.5 * H, high: false, feet: -0.4 }];

  test('runs through each turn, half way at half time, slack at the turns', () => {
    expect(tideAt(turns, 0)).toBeCloseTo(0.2);
    expect(tideAt(turns, 6 * H)).toBeCloseTo(4.8);
    expect(tideAt(turns, 3 * H)).toBeCloseTo(2.5);
    // About the rule of twelfths: a fifteenth in the first hour of six (the rule says a twelfth), a quarter by the second.
    expect((tideAt(turns, H) - 0.2) / 4.6).toBeCloseTo((1 - Math.cos(Math.PI / 6)) / 2, 5);
    expect((tideAt(turns, 2 * H) - 0.2) / 4.6).toBeCloseTo(0.25, 5);
    expect(tideAt(turns, 9.25 * H)).toBeCloseTo(2.2);
  });

  test('says nothing outside the turns in hand', () => {
    expect(tideAt(turns, -1)).toBeNull();
    expect(tideAt(turns, 13 * H)).toBeNull();
    expect(tideAt([], 0)).toBeNull();
    expect(tideHeading(turns, -1)).toBe('');
    expect(tideHeading(turns, 13 * H)).toBe('');
  });

  test('rising toward a high, falling toward a low', () => {
    expect(tideHeading(turns, 2 * H)).toBe('rising');
    expect(tideHeading(turns, 8 * H)).toBe('falling');
  });

  test('the week on one scale, and heights as the tables print them', () => {
    expect(tideSpan(turns)).toEqual({ low: -0.4, high: 4.8 });
    expect(tideSpan([])).toBeNull();
    expect(feetText(4.62)).toBe('4.6 ft');
    expect(feetText(-0.34)).toBe('-0.3 ft');
    expect(feetText(-0.02)).toBe('0.0 ft');
    expect(tideHeightsText(turns.slice(0, 2), 0)).toBe('Low 12:00 AM 0.2 ft · High 6:00 AM 4.8 ft');
  });
});
