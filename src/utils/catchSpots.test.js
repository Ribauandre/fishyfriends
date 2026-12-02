import { SPOT_COLUMNS, applySpotChange, attachSpots, cleanSpot, formatSpot, recallSpotPrivate, rememberSpotPrivate, samePlace } from './catchSpots';

describe('cleanSpot', () => {
  test('keeps a position on the map, to five decimal places', () => {
    expect(cleanSpot(40.4612, -73.9977)).toEqual({ lat: 40.4612, lng: -73.9977 });
    expect(cleanSpot(40.123456789, -74.987654321)).toEqual({ lat: 40.12346, lng: -74.98765 });
    expect(cleanSpot('40.5', '-74.25')).toEqual({ lat: 40.5, lng: -74.25 });
    expect(cleanSpot(-90, 180)).toEqual({ lat: -90, lng: 180 });
  });

  test('turns away what is not a position', () => {
    for (const [lat, lng] of [[null, -74], [40, undefined], ['', ''], ['north', 'west'], [NaN, 3], [Infinity, 0], [91, 10], [-90.00001, 10], [10, 180.5], [10, -181]]) {
      expect(cleanSpot(lat, lng)).toBeNull();
    }
  });

  test('turns away the 0, 0 a camera with no fix writes, however it is spelled', () => {
    expect(cleanSpot(0, 0)).toBeNull();
    expect(cleanSpot('0', '0.0')).toBeNull();
    expect(cleanSpot(0.000001, -0.000001)).toBeNull();
    // (On the equator, or on the meridian, is somewhere.)
    expect(cleanSpot(0, 6.5)).toEqual({ lat: 0, lng: 6.5 });
    expect(cleanSpot(51.5, 0)).toEqual({ lat: 51.5, lng: 0 });
  });
});

describe('formatSpot', () => {
  test('writes a position with its hemispheres, five places each', () => {
    expect(formatSpot({ lat: 40.4612, lng: -73.9977 })).toBe('40.46120° N, 73.99770° W');
    expect(formatSpot({ lat: -33.85661, lng: 151.21528 })).toBe('33.85661° S, 151.21528° E');
  });

  test('says nothing for no position', () => {
    expect(formatSpot(null)).toBe('');
    expect(formatSpot({ lat: 0, lng: 0 })).toBe('');
    expect(formatSpot({ lat: 'x', lng: 2 })).toBe('');
  });
});

test('samePlace: the same two numbers, however they arrived', () => {
  expect(samePlace({ lat: 40.4612, lng: -73.9977 }, { lat: '40.46120', lng: '-73.9977' })).toBe(true);
  expect(samePlace({ lat: 40.4612, lng: -73.9977 }, { lat: 40.4613, lng: -73.9977 })).toBe(false);
  expect(samePlace(null, { lat: 1, lng: 1 })).toBe(false);
});

test('each kind of catch has its column in catch_spots', () => {
  expect(SPOT_COLUMNS).toEqual({ fish_year_catch: 'fish_year_catch_id', personal_best: 'personal_best_id', tournament_entry: 'tournament_entry_id', trip_catch: 'trip_catch_id' });
});

describe('attachSpots', () => {
  const rows = [{ id: 'c1', species: 'Fluke' }, { id: 'c2', species: 'Cod' }, { id: 'c3', species: 'Tog' }];
  const spots = [
    { id: 's1', user_id: 'kev', fish_year_catch_id: 'c1', lat: '40.46120', lng: '-73.99770', is_private: false },
    { id: 's3', user_id: 'me', fish_year_catch_id: 'c3', lat: 40.2101, lng: -74.0059, is_private: true },
    // Another kind of catch's spot, and one with no position, are nobody's here.
    { id: 's9', user_id: 'kev', personal_best_id: 'c2', lat: 41, lng: -72, is_private: false },
    { id: 's8', user_id: 'kev', fish_year_catch_id: 'c2', lat: null, lng: null, is_private: false },
  ];

  test('puts each spot on its own catch, as numbers', () => {
    const out = attachSpots(rows, spots, 'fish_year_catch_id');
    expect(out[0]).toEqual({ id: 'c1', species: 'Fluke', spot: { id: 's1', user_id: 'kev', lat: 40.4612, lng: -73.9977, is_private: false } });
    expect(out[1]).toBe(rows[1]);
    expect(out[2].spot).toEqual({ id: 's3', user_id: 'me', lat: 40.2101, lng: -74.0059, is_private: true });
  });

  test('with no spots, the rows are handed back as they came', () => {
    expect(attachSpots(rows, [], 'fish_year_catch_id')).toBe(rows);
    expect(attachSpots(rows, null, 'fish_year_catch_id')).toBe(rows);
    expect(attachSpots(null, null, 'fish_year_catch_id')).toEqual([]);
  });
});

describe('applySpotChange', () => {
  const place = { lat: 40.4612, lng: -73.9977 };
  const rows = [
    { id: 'a', spot: { id: 's1', user_id: 'me', ...place, is_private: false } },
    { id: 'b', spot: { id: 's2', user_id: 'me', ...place, is_private: false } },
    { id: 'c', spot: { id: 's3', user_id: 'me', lat: 41, lng: -72, is_private: false } },
    { id: 'd', spot: { id: 's4', user_id: 'kev', ...place, is_private: false } },
    { id: 'e' },
  ];

  test('making a place private changes every spot of that account at that place, and no other', () => {
    const out = applySpotChange(rows, { userId: 'me', ...place, isPrivate: true });
    expect(out.map((row) => row.spot?.is_private)).toEqual([true, true, false, false, undefined]);
    // Somebody else at the same place, another place of mine, and a catch with no spot are untouched.
    expect(out[2]).toBe(rows[2]);
    expect(out[3]).toBe(rows[3]);
    expect(out[4]).toBe(rows[4]);
  });

  test('sharing it again does the same the other way', () => {
    const hidden = applySpotChange(rows, { userId: 'me', ...place, isPrivate: true });
    expect(applySpotChange(hidden, { userId: 'me', ...place, isPrivate: false }).map((row) => row.spot?.is_private)).toEqual([false, false, false, false, undefined]);
  });

  test('taking it off takes it off every catch from that place', () => {
    const out = applySpotChange(rows, { userId: 'me', ...place, removed: true });
    expect(out.map((row) => Boolean(row.spot))).toEqual([false, false, true, true, false]);
    expect('spot' in out[0]).toBe(false);
  });

  test('a change that touches nothing hands the same rows back', () => {
    expect(applySpotChange(rows, { userId: 'nobody', ...place, isPrivate: true })).toBe(rows);
    expect(applySpotChange(rows, null)).toBe(rows);
    expect(applySpotChange(undefined, { userId: 'me', ...place, removed: true })).toBeUndefined();
  });
});

describe('the private box is remembered on the device', () => {
  beforeEach(() => window.localStorage.clear());

  test('it starts shared, and starts private once it has been left private', () => {
    expect(recallSpotPrivate()).toBe(false);
    rememberSpotPrivate(true);
    expect(recallSpotPrivate()).toBe(true);
    rememberSpotPrivate(false);
    expect(recallSpotPrivate()).toBe(false);
  });

  test('a browser that won\'t keep anything starts shared and doesn\'t throw', () => {
    const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(recallSpotPrivate()).toBe(false);
    expect(() => rememberSpotPrivate(true)).not.toThrow();
    getItem.mockRestore(); setItem.mockRestore();
  });
});
