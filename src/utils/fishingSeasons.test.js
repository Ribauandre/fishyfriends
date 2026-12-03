import { CALENDAR, CREW_LOG_DAYS, SEASON_SOURCES, crewCatches, foldCrewRows, inCalendar, monthName, monthOf, speciesFor, speciesForPlace } from './fishingSeasons';
import { KINDS } from './fishingWeek';
import { SPECIES_OPTIONS } from './speciesOptions';

const labels = (kind, month) => speciesFor(kind, month).map((entry) => entry.label);

describe('the calendar', () => {
  test('every entry names kinds of water the page has and months of the year, and says where to look', () => {
    const kinds = new Set(KINDS.map((kind) => kind.key));
    for (const entry of CALENDAR) {
      expect(Object.keys(entry.where).length).toBeGreaterThan(0);
      for (const [kind, months] of Object.entries(entry.where)) {
        expect(kinds.has(kind)).toBe(true);
        expect(months.length).toBeGreaterThan(0);
        for (const month of months) expect(month >= 1 && month <= 12 && Number.isInteger(month)).toBe(true);
        expect(new Set(months).size).toBe(months.length);
      }
      expect(entry.note.length).toBeGreaterThan(8);
    }
    expect(new Set(CALENDAR.map((entry) => entry.label)).size).toBe(CALENDAR.length);
  });

  test('a fish the app already has a name for goes by that name, so a logged catch matches it', () => {
    const known = new Set(SPECIES_OPTIONS.map((option) => option.label));
    const fromTheList = CALENDAR.filter((entry) => known.has(entry.label)).map((entry) => entry.label);
    expect(fromTheList).toEqual(expect.arrayContaining(['Striped Bass', 'Bluefish', 'Fluke / Flounder', 'Weakfish', 'Tautog', 'Black Sea Bass', 'Chain Pickerel', 'Yellow Perch', 'Largemouth Bass', 'Walleye']));
    // The few it adds are spelled as the app's fish art knows them.
    expect(CALENDAR.filter((entry) => !known.has(entry.label)).map((entry) => entry.label).sort()).toEqual(['Northern Kingfish', 'Trout', 'White Perch', 'Winter Flounder']);
  });

  test('December, as the sources have it: stripers, tog and sea bass in the salt; pickerel, perch and trout in fresh water', () => {
    expect(labels('surf', 12)).toEqual(['Striped Bass']);
    expect(labels('bay', 12)).toEqual(['Striped Bass']);
    expect(labels('ocean', 12)).toEqual(['Striped Bass', 'Tautog', 'Black Sea Bass']);
    expect(labels('lake', 12)).toEqual(['Chain Pickerel', 'Yellow Perch']);
    expect(labels('river', 12)).toEqual(['Trout']);
  });

  test('July: fluke, blues and weakfish in the bay; nothing said of trout in a river', () => {
    expect(labels('bay', 7)).toEqual(['Bluefish', 'Fluke / Flounder', 'Weakfish']);
    expect(labels('surf', 7)).toEqual(['Bluefish', 'Fluke / Flounder', 'Northern Kingfish', 'Shark']);
    expect(labels('ocean', 7)).toEqual(['Bluefish', 'Fluke / Flounder', 'Black Sea Bass', 'Tuna', 'Mahi Mahi']);
    expect(labels('river', 7)).not.toContain('Trout');
    expect(labels('lake', 7)).toEqual(expect.arrayContaining(['Largemouth Bass', 'Bluegill', 'Catfish']));
  });

  test('tautog are left alone while they spawn, and every month has something somewhere', () => {
    for (const month of [5, 6, 7]) for (const kind of ['bay', 'ocean']) expect(labels(kind, month)).not.toContain('Tautog');
    for (let month = 1; month <= 12; month += 1) expect(KINDS.some((kind) => labels(kind.key, month).length > 0)).toBe(true);
    expect(labels('pond', 6)).toEqual([]);
  });

  test('it is New Jersey\'s calendar, offered from the Delaware Bay to Long Island Sound and no further', () => {
    expect(inCalendar({ lat: 40.45, lng: -73.985 })).toBe(true); // Sandy Hook
    expect(inCalendar({ lat: 41.07, lng: -71.86 })).toBe(true); // Montauk Point
    expect(inCalendar({ lat: 38.93, lng: -74.9 })).toBe(true); // Cape May
    expect(inCalendar({ lat: 35.2, lng: -75.5 })).toBe(false); // Hatteras
    expect(inCalendar({ lat: 25.8, lng: -80.1 })).toBe(false); // Miami
    expect(inCalendar({ lat: 44.3, lng: -68.2 })).toBe(false); // Maine
    expect(inCalendar(null)).toBe(false);
    expect(speciesForPlace({ kind: 'surf', lat: 40.45, lng: -73.985 }, 12).map((entry) => entry.label)).toEqual(['Striped Bass']);
    expect(speciesForPlace({ kind: 'surf', lat: 25.8, lng: -80.1 }, 12)).toEqual([]);
  });

  test('months by name and from a day, and sources to link', () => {
    expect(monthName(12)).toBe('December');
    expect(monthName(13)).toBe('');
    expect(monthOf('2026-12-03')).toBe(12);
    expect(monthOf('')).toBe(0);
    for (const source of SEASON_SOURCES) { expect(source.href).toMatch(/^https:\/\//); expect(source.label.length).toBeGreaterThan(10); }
  });
});

describe('what the crew has been catching', () => {
  const row = (userId, species, day, source) => ({ userId, species, day, source });

  test('a fish logged to three boards is one fish; three on a trip, the biggest also on two boards, are three', () => {
    const fish = foldCrewRows([
      row('a', 'Striped Bass', '2026-11-28', 'fish_year'), row('a', 'Striped Bass', '2026-11-28', 'best'), row('a', 'Striped Bass', '2026-11-28', 'tournament'),
      row('b', 'Tautog', '2026-11-30', 'trip'), row('b', 'Tautog', '2026-11-30', 'trip'), row('b', 'Tautog', '2026-11-30', 'trip'), row('b', 'Tautog', '2026-11-30', 'fish_year'), row('b', 'tautog ', '2026-11-30', 'tournament'),
      row('c', 'Striped Bass', '2026-11-28', 'fish_year'),
    ]);
    expect(fish.filter((one) => one.species === 'Striped Bass')).toHaveLength(2); // two anglers, a fish each
    expect(fish.filter((one) => one.species === 'Tautog')).toHaveLength(3);
  });

  test('rows with no angler, no day or no species are left out', () => {
    expect(foldCrewRows([row('', 'Tautog', '2026-11-30', 'trip'), row('a', '', '2026-11-30', 'trip'), row('a', 'Tautog', '', 'trip'), null])).toEqual([]);
    expect(foldCrewRows(null)).toEqual([]);
  });

  test('the last thirty days by species, most first, then the most recent', () => {
    const fish = [
      { species: 'Yellow Perch', day: '2026-11-14' }, { species: 'Striped Bass', day: '2026-11-20' }, { species: 'Striped Bass', day: '2026-12-01' },
      { species: 'Tautog', day: '2026-12-02' }, { species: 'Bluefish', day: '2026-10-30' }, { species: 'Trout', day: '2026-12-09' },
    ];
    expect(crewCatches(fish, { today: '2026-12-03' })).toEqual([
      { species: 'Striped Bass', count: 2, last: '2026-12-01' },
      { species: 'Tautog', count: 1, last: '2026-12-02' },
      { species: 'Yellow Perch', count: 1, last: '2026-11-14' },
    ]);
    expect(CREW_LOG_DAYS).toBe(30);
    expect(crewCatches(fish, { today: '2026-12-03', days: 3 }).map((entry) => entry.species)).toEqual(['Tautog', 'Striped Bass']);
    expect(crewCatches(fish, {})).toEqual([]);
    expect(crewCatches(null, { today: '2026-12-03' })).toEqual([]);
  });
});
