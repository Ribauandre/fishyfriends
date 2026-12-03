import { PHASES, litPath, moonAt, moonOfDay, phasesBetween } from './moonPhases';

// Published by the U.S. Naval Observatory (aa.usno.navy.mil, universal time, to the minute).
const PUBLISHED = [
  ['full', '2026-01-03T10:03:00Z'], ['last', '2026-01-10T15:48:00Z'], ['new', '2026-01-18T19:52:00Z'], ['first', '2026-01-26T04:47:00Z'],
  ['last', '2026-12-01T06:08:00Z'], ['new', '2026-12-09T00:52:00Z'], ['first', '2026-12-17T05:42:00Z'], ['full', '2026-12-24T01:28:00Z'], ['last', '2026-12-30T18:59:00Z'],
  ['new', '2027-06-04T19:40:00Z'], ['first', '2027-06-11T10:56:00Z'], ['full', '2027-06-19T00:44:00Z'], ['last', '2027-06-27T04:54:00Z'],
  ['last', '2031-10-08T10:50:00Z'], ['new', '2031-10-16T08:21:00Z'], ['first', '2031-10-23T07:36:00Z'], ['full', '2031-10-30T07:32:00Z'],
];
const MINUTE = 60000; const HOUR = 60 * MINUTE; const DAY = 24 * HOUR;
// The first instant of a day in New Jersey in winter (five hours behind UTC).
const njDay = (day) => Date.parse(`${day}T05:00:00Z`);

describe('when the phases fall', () => {
  test('every published time is matched to within two minutes', () => {
    for (const [key, at] of PUBLISHED) {
      const t = Date.parse(at);
      const found = phasesBetween(t - HOUR, t + HOUR);
      expect(found.map((phase) => phase.key)).toEqual([key]);
      expect(Math.abs(found[0].t - t)).toBeLessThan(2 * MINUTE);
    }
  });

  test('a year has its forty-nine or fifty of them, in order, a week or so apart', () => {
    const year = phasesBetween(Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31, 23, 59, 59));
    expect(year).toHaveLength(50);
    expect(year[0]).toMatchObject({ key: 'full', label: 'Full moon' });
    year.slice(1).forEach((phase, index) => {
      const gap = (phase.t - year[index].t) / DAY;
      expect(gap).toBeGreaterThan(6.5);
      expect(gap).toBeLessThan(8.4);
      expect(PHASES[(PHASES.findIndex((one) => one.key === year[index].key) + 1) % 4].key).toBe(phase.key);
    });
    expect(phasesBetween(Date.UTC(2027, 0, 1), Date.UTC(2027, 11, 31, 23, 59, 59))).toHaveLength(49);
  });

  test('a stretch with none in it, a stretch back to front, or no stretch at all gives none', () => {
    expect(phasesBetween(Date.parse('2026-12-02T00:00:00Z'), Date.parse('2026-12-08T00:00:00Z'))).toEqual([]);
    expect(phasesBetween(Date.UTC(2026, 11, 31), Date.UTC(2026, 0, 1))).toEqual([]);
    expect(phasesBetween(NaN, Date.UTC(2026, 0, 1))).toEqual([]);
  });
});

describe('the moon at an instant', () => {
  test('nothing lit at new, half at the quarters, all of it at full', () => {
    expect(moonAt(Date.parse('2026-12-09T00:52:00Z') + MINUTE)).toMatchObject({ waxing: true, name: 'Waxing crescent' });
    expect(moonAt(Date.parse('2026-12-09T00:52:00Z') + MINUTE).lit).toBeCloseTo(0, 3);
    expect(moonAt(Date.parse('2026-12-17T05:42:00Z')).lit).toBeCloseTo(0.5, 2);
    expect(moonAt(Date.parse('2026-12-24T01:28:00Z')).lit).toBeCloseTo(1, 3);
    expect(moonAt(Date.parse('2026-12-30T18:59:00Z') + MINUTE)).toMatchObject({ waxing: false, name: 'Waning crescent' });
  });

  test('named for where it is heading, and says what comes next', () => {
    expect(moonAt(Date.parse('2026-12-13T12:00:00Z'))).toMatchObject({ name: 'Waxing crescent', waxing: true, next: { key: 'first' } });
    expect(moonAt(Date.parse('2026-12-20T12:00:00Z'))).toMatchObject({ name: 'Waxing gibbous', waxing: true, next: { key: 'full' } });
    expect(moonAt(Date.parse('2026-12-27T12:00:00Z'))).toMatchObject({ name: 'Waning gibbous', waxing: false, next: { key: 'last' } });
    expect(moonAt(Date.parse('2026-12-05T12:00:00Z'))).toMatchObject({ name: 'Waning crescent', waxing: false, next: { key: 'new' } });
    const age = moonAt(Date.parse('2026-12-20T12:00:00Z')).age;
    expect(age).toBeGreaterThan(0.25);
    expect(age).toBeLessThan(0.5);
  });
});

describe('the moon of a day, at a place', () => {
  test('the day a phase falls on is that phase\'s day, in the place\'s own time', () => {
    // Full at 01:28 UT on the 24th: that is 8:28 PM on the 23rd in New Jersey.
    expect(moonOfDay(njDay('2026-12-23'))).toMatchObject({ name: 'Full moon', key: 'full', lit: 1 });
    expect(moonOfDay(njDay('2026-12-24'))).toMatchObject({ name: 'Waning gibbous', key: null });
    expect(moonOfDay(Date.parse('2026-12-24T00:00:00Z'))).toMatchObject({ name: 'Full moon', key: 'full' }); // and the 24th in London
    // New at 00:52 UT on the 9th: 7:52 PM on the 8th in New Jersey.
    expect(moonOfDay(njDay('2026-12-08'))).toMatchObject({ name: 'New moon', key: 'new', lit: 0 });
    expect(moonOfDay(njDay('2026-12-17'))).toMatchObject({ name: 'First quarter', key: 'first', lit: 0.5, waxing: true });
    expect(moonOfDay(njDay('2026-12-30'))).toMatchObject({ name: 'Last quarter', key: 'last', lit: 0.5, waxing: false });
    expect(Math.abs(moonOfDay(njDay('2026-12-23')).at - Date.parse('2026-12-24T01:28:00Z'))).toBeLessThan(2 * MINUTE);
  });

  test('any other day is named for the moon at its noon, with how much of it is lit', () => {
    const day = moonOfDay(njDay('2026-12-03'));
    expect(day).toMatchObject({ name: 'Waning crescent', key: null, at: null, waxing: false });
    expect(day.lit).toBeGreaterThan(0.2);
    expect(day.lit).toBeLessThan(0.35);
    expect(moonOfDay(njDay('2026-12-12'))).toMatchObject({ name: 'Waxing crescent', waxing: true });
    expect(moonOfDay(njDay('2026-12-20'))).toMatchObject({ name: 'Waxing gibbous' });
  });

  test('every day of a month has a moon, and exactly four or five of them are a phase\'s', () => {
    const days = Array.from({ length: 31 }, (_, index) => moonOfDay(njDay('2026-12-01') + index * DAY));
    expect(days.every(Boolean)).toBe(true);
    expect(days.filter((day) => day.key).map((day) => day.key)).toEqual(['last', 'new', 'first', 'full', 'last']);
  });
});

describe('the drawing', () => {
  // The lit part's outline: the disc's edge on the lit side, then the light's own edge back up.
  const parts = (age) => { const [, outer, , rx, inner] = /^M8 0A8 8 0 0 ([01]) 8 16A([\d.]+) 8 0 0 ([01]) 8 0Z$/.exec(litPath(age, 16)).map((part, index) => (index === 2 ? Number(part) : part)); return { outer, rx: Number(/A([\d.]+) 8 0 0 [01] 8 0Z$/.exec(litPath(age, 16))[1]), inner: /A[\d.]+ 8 0 0 ([01]) 8 0Z$/.exec(litPath(age, 16))[1] }; };

  test('lit on the right while it grows and on the left while it shrinks', () => {
    for (const age of [0.05, 0.125, 0.25, 0.4]) expect(parts(age).outer).toBe('1');
    for (const age of [0.5, 0.6, 0.75, 0.9]) expect(parts(age).outer).toBe('0');
  });

  test('the light\'s edge is a line at the quarters and the disc\'s own edge at new and full', () => {
    expect(parts(0.25).rx).toBeCloseTo(0, 3);
    expect(parts(0.75).rx).toBeCloseTo(0, 3);
    expect(parts(0).rx).toBeCloseTo(8, 3);
    expect(parts(0.5).rx).toBeCloseTo(8, 3);
  });

  test('new is nothing and full is everything: the two edges run the same side at new and opposite sides at full', () => {
    // Round the right and back up the right: no area.
    expect(parts(0)).toMatchObject({ outer: '1', inner: '0' });
    // Round the left and back up the right: the whole disc.
    expect(parts(0.5)).toMatchObject({ outer: '0', inner: '0' });
    // A crescent comes back on its own side, a gibbous moon crosses the middle.
    expect(parts(0.125)).toMatchObject({ outer: '1', inner: '0' });
    expect(parts(0.375)).toMatchObject({ outer: '1', inner: '1' });
    expect(parts(0.625)).toMatchObject({ outer: '0', inner: '0' });
    expect(parts(0.875)).toMatchObject({ outer: '0', inner: '1' });
  });

  test('any size, and an age past one turn or before none is brought round', () => {
    // (At a quarter the light's edge is a straight line, so which way round it goes is neither here nor there.)
    expect(litPath(0.25, 24)).toMatch(/^M12 0A12 12 0 0 1 12 24A0\.000 12 0 0 [01] 12 0Z$/);
    expect(litPath(1.25, 16)).toBe(litPath(0.25, 16));
    expect(litPath(-0.25, 16)).toBe(litPath(0.75, 16));
  });
});
