import { buildYearReview, foldIntoFish, listed, localDay, ordinal, parseSize, plainSpecies, shareText, sized } from './yearReview';
import { reviewPath, reviewSeason, reviewYear, yearIsOver } from './reviewSeason';
import { ME, MONTH_NAMES, YEAR, fy, others } from '../test-utils/yearFixture';

const build = (overrides = {}) => buildYearReview({ ...YEAR, ...overrides });
const slide = (review, key) => review.slides.find((one) => one.key === key);
const keys = (review) => review.slides.map((one) => one.key);

describe('when it is offered', () => {
  test('through December for the year that is ending, through January for the one that ended', () => {
    expect(reviewSeason('2026-12-01')).toEqual({ year: 2026, featured: true, final: false });
    expect(reviewSeason('2026-12-31')).toEqual({ year: 2026, featured: true, final: false });
    expect(reviewSeason('2027-01-01')).toEqual({ year: 2026, featured: true, final: true });
    expect(reviewSeason('2027-01-31')).toEqual({ year: 2026, featured: true, final: true });
  });

  test('the rest of the year it is the year so far, and nothing points at it', () => {
    expect(reviewSeason('2027-02-01')).toEqual({ year: 2027, featured: false, final: false });
    expect(reviewSeason('2026-11-30')).toEqual({ year: 2026, featured: false, final: false });
  });

  test('an address names a year only if there can be a review of it', () => {
    expect(reviewYear('2026', '2026-12-01')).toBe(2026);
    expect(reviewYear('2025', '2026-12-01')).toBe(2025);
    expect(reviewYear('2027', '2026-12-01')).toBeNull();
    expect(reviewYear('2024', '2026-12-01')).toBeNull();
    expect(reviewYear('26', '2026-12-01')).toBeNull();
    expect(reviewYear('20260', '2026-12-01')).toBeNull();
    expect(reviewYear(undefined, '2026-12-01')).toBeNull();
    expect(reviewPath(2026)).toBe('/year-of-fish/2026');
    expect(reviewPath()).toBe('/year-of-fish');
  });

  test('a year is over once its last day has gone by', () => {
    expect(yearIsOver(2026, '2026-12-31')).toBe(false);
    expect(yearIsOver(2026, '2027-01-01')).toBe(true);
  });
});

describe('the small words', () => {
  test('sizes are read out of what a personal best says', () => {
    expect(parseSize('34 in · 14 lb')).toEqual({ lengthIn: 34, weightLb: 14 });
    expect(parseSize('19"')).toEqual({ lengthIn: 19, weightLb: null });
    expect(parseSize('21.5 inches')).toEqual({ lengthIn: 21.5, weightLb: null });
    expect(parseSize('6.2 lbs')).toEqual({ lengthIn: null, weightLb: 6.2 });
    expect(parseSize('8 pounds, 27in')).toEqual({ lengthIn: 27, weightLb: 8 });
    // Nothing it can be sure of: a bare number could be either, and a word is neither.
    expect(parseSize('24')).toEqual({ lengthIn: null, weightLb: null });
    expect(parseSize('a monster, caught inside the inlet')).toEqual({ lengthIn: null, weightLb: null });
    expect(parseSize('')).toEqual({ lengthIn: null, weightLb: null });
    expect(parseSize(null)).toEqual({ lengthIn: null, weightLb: null });
  });

  test('a species reads as it would in a sentence', () => {
    expect(plainSpecies('Striped Bass')).toBe('striped bass');
    expect(plainSpecies('Fluke / Flounder')).toBe('fluke');
    expect(plainSpecies('Atlantic Salmon')).toBe('Atlantic salmon');
    expect(plainSpecies('')).toBe('');
  });

  test('places, lists and sizes', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
    expect(listed([])).toBe('');
    expect(listed(['Montauk'])).toBe('Montauk');
    expect(listed(['Montauk', 'Pulaski'])).toBe('Montauk and Pulaski');
    expect(listed(['a', 'b', 'c'])).toBe('a, b and c');
    expect(sized(34)).toBe('34');
    expect(sized(21.5)).toBe('21.5');
    expect(sized(21.46)).toBe('21.5');
  });

  test('an instant is the day it was where the viewer is', () => {
    const noon = new Date(2026, 6, 4, 12, 0).toISOString();
    expect(localDay(noon)).toBe('2026-07-04');
    expect(localDay('')).toBe('');
    expect(localDay('not a date')).toBe('');
  });
});

describe('one fish, counted once', () => {
  const row = (source, id, species, date, more = {}) => ({ source, id, species, date, monthIndex: date ? Number(date.slice(5, 7)) - 1 : null, lengthIn: null, weightLb: null, sizeLabel: '', photoUrl: '', createdAt: '', ...more });

  test('the same species on the same day in two tables is one fish, with what each said of it', () => {
    const fish = foldIntoFish([
      row('fishYear', 'a', 'Striped Bass', '2026-05-09', { photoUrl: 'board.jpg' }),
      row('best', 'b', 'Striped Bass', '2026-05-09', { lengthIn: 34, weightLb: 14, sizeLabel: '34 in · 14 lb', photoUrl: 'best.jpg' }),
    ]);
    expect(fish).toHaveLength(1);
    expect(fish[0]).toMatchObject({ species: 'Striped Bass', date: '2026-05-09', lengthIn: 34, weightLb: 14, sizeLabel: '34 in · 14 lb', ids: { fishYear: 'a', best: 'b' } });
    // The photo is the one from where the most was said about it.
    expect(fish[0].photoUrl).toBe('best.jpg');
    expect(fish[0].sources.sort()).toEqual(['best', 'fishYear']);
  });

  test('three in one table and one in another are three fish, the biggest paired with the other', () => {
    const fish = foldIntoFish([
      row('trip', 'c2', 'Fluke / Flounder', '2026-07-04', { lengthIn: 18 }),
      row('trip', 'c1', 'Fluke / Flounder', '2026-07-04', { lengthIn: 21.5 }),
      row('trip', 'c3', 'Fluke / Flounder', '2026-07-04', { lengthIn: 17 }),
      row('tournament', 'e1', 'fluke / flounder ', '2026-07-04', { lengthIn: 21.5 }),
    ]);
    expect(fish.map((one) => [one.lengthIn, Object.keys(one.ids).sort()])).toEqual([[21.5, ['tournament', 'trip']], [18, ['trip']], [17, ['trip']]]);
  });

  test('another day, or another species, is another fish', () => {
    expect(foldIntoFish([row('fishYear', 'a', 'Bluefish', '2026-08-15'), row('trip', 'b', 'Bluefish', '2026-07-05'), row('trip', 'c', 'Tautog', '2026-07-05')])).toHaveLength(3);
  });

  test('a catch with only its month is the fish of that species and month that has its day, where there is one', () => {
    const undated = { ...row('fishYear', 'old', 'Brown Trout', null), monthIndex: 2 };
    const together = foldIntoFish([undated, row('best', 'pb', 'Brown Trout', '2026-03-21', { lengthIn: 19 })]);
    expect(together).toHaveLength(1);
    expect(together[0]).toMatchObject({ date: '2026-03-21', lengthIn: 19, ids: { best: 'pb', fishYear: 'old' } });
    // Another month, or a fish that table already has that day: a fish of its own, with no day.
    expect(foldIntoFish([undated, row('best', 'pb', 'Brown Trout', '2026-04-18')])).toHaveLength(2);
    expect(foldIntoFish([undated, row('fishYear', 'dated', 'Brown Trout', '2026-03-21')])).toHaveLength(2);
    expect(foldIntoFish([undated])[0]).toMatchObject({ date: null, monthIndex: 2 });
  });

  test('they come out in the order they were caught', () => {
    const fish = foldIntoFish([row('trip', 'b', 'Tautog', '2026-10-24'), row('fishYear', 'a', 'Yellow Perch', '2026-01-14'), { ...row('fishYear', 'm', 'Carp', null), monthIndex: 5 }]);
    expect(fish.map((one) => one.species)).toEqual(['Yellow Perch', 'Carp', 'Tautog']);
  });
});

describe('a full year', () => {
  const review = build();

  test('is fourteen fish of six species, however many tables each is in', () => {
    expect(review.catches.total).toBe(14);
    expect(review.species.count).toBe(6);
    expect(review.species.top.map((one) => [one.name, one.count])).toEqual([['Fluke / Flounder', 4], ['Striped Bass', 3], ['Bluefish', 2], ['Brown Trout', 2], ['Yellow Perch', 2], ['Tautog', 1]]);
    expect(review.species.top[0].icon).toBe('flounder');
    expect(review.catches.days).toBe(12);
    expect(review.catches.first).toMatchObject({ species: 'Yellow Perch', date: '2026-01-14' });
    expect(review.catches.busiestDay).toEqual({ date: '2026-07-04', count: 3 });
    expect(review.catches.byMonth).toEqual([1, 0, 1, 1, 1, 1, 4, 1, 1, 1, 2, 0]);
    expect(review.catches.topMonth).toBe(6);
    // All but January's perch came on a Saturday or a Sunday.
    expect(review.catches.weekendShare).toBeCloseTo(13 / 14);
  });

  test('says who it is for and that it is not over', () => {
    expect(review.final).toBe(false);
    expect(slide(review, 'intro')).toMatchObject({ figure: '2026', title: 'Robin, here\'s your year on the water.', lines: ['So far, anyway: it keeps counting until New Year\'s Eve.'], icon: 'flounder' });
  });

  test('the count, with when it started and its best day', () => {
    expect(slide(review, 'catches')).toMatchObject({ eyebrow: 'THE COUNT', figure: '14', title: 'fish logged.', lines: ['On 12 different days.', 'First of the year: yellow perch, Jan 14.', 'Best day: Jul 4, with 3 fish.'] });
  });

  test('the species, the five caught most with their stickers', () => {
    const lineup = slide(review, 'species');
    // How many more there were goes under the list (`more`), never under the count: on a
    // phone "9 different species. And 4 more besides." read as thirteen.
    expect(lineup).toMatchObject({ figure: '6', title: 'different species.', lines: [], more: 'And 1 more besides.' });
    expect(lineup.species.map((one) => one.name)).toEqual(['Fluke / Flounder', 'Striped Bass', 'Bluefish', 'Brown Trout', 'Yellow Perch']);
    expect(lineup.species.every((one) => one.icon)).toBe(true);
    // The fish caught most stands for the slide (the page draws it big where the lineup is short).
    expect(lineup.icon).toBe(lineup.species[0].icon);
  });

  test('five species or fewer leave nothing to say under the lineup', () => {
    const few = build({ fishYearCatches: YEAR.fishYearCatches.filter((row) => row.user_id !== ME || ['Striped Bass', 'Bluefish'].includes(row.species)), tripCatches: [], tournamentEntries: [], personalBests: [] });
    expect(slide(few, 'species')).toMatchObject({ figure: '2', more: '' });
  });

  test('the lists say which fish stands for them, and what was left off their end', () => {
    // The bests are in the order they were set: the first one's fish is the slide's.
    expect(slide(review, 'bests')).toMatchObject({ lines: [], more: '', icon: 'browntrout' });
    expect(slide(review, 'bests').list).toHaveLength(3);
    // The board the headline is about is the striper one.
    expect(slide(review, 'tournaments')).toMatchObject({ more: '', icon: 'stripedbass' });
    const many = build({ personalBests: ['Striped Bass', 'Bluefish', 'Tautog', 'Brown Trout', 'Yellow Perch', 'Fluke / Flounder', 'Bluegill'].map((species, index) => ({ id: `pb-${index}`, user_id: ME, species, size_label: '20 in', caught_at: `2026-0${index + 1}-10`, photo_url: '', created_at: `2026-0${index + 1}-10T12:00:00Z` })) });
    expect(slide(many, 'bests')).toMatchObject({ figure: '7', lines: [], more: 'And 2 more.' });
    expect(slide(many, 'bests').list).toHaveLength(5);
  });

  test('the month that had the most, with a bar for every month', () => {
    const season = slide(review, 'season');
    expect(season).toMatchObject({ figure: '4', unit: 'fish', title: 'July was your month.', lines: ['Mostly on weekends, as it should be.'] });
    expect(season.chart.map((bar) => bar.value)).toEqual([1, 0, 1, 1, 1, 1, 4, 1, 1, 1, 2, 0]);
    expect(season.chart.filter((bar) => bar.top).map((bar) => bar.name)).toEqual(['July']);
    expect(season.chart.map((bar) => bar.label).join('')).toBe('JFMAMJJASOND');
  });

  test('the Fish Year board: ten months of twelve, February missed, December still open', () => {
    expect(review.fishYear).toMatchObject({ filled: 10, possible: 12, run: { length: 9, from: 2, to: 10 }, openMonth: 'December', missed: ['February'], place: 2, anglers: 3 });
    const board = slide(review, 'fishYear');
    expect(board).toMatchObject({ figure: '10', title: 'of 12 months with a fish on the board.' });
    expect(board.lines).toEqual(['Longest run: 9 months, March to November.', 'Only 1 of the crew filled more.', 'December is still open. You know what to do.']);
    expect(board.months.map((month) => month.state)).toEqual(['caught', 'missed', 'caught', 'caught', 'caught', 'caught', 'caught', 'caught', 'caught', 'caught', 'caught', 'open']);
    expect(board.months[0]).toMatchObject({ name: 'January', short: 'Jan' });
  });

  test('the biggest fish, by its length wherever that was written down', () => {
    expect(review.biggest).toMatchObject({ species: 'Striped Bass', lengthIn: 34, date: '2026-05-09', measure: 'length' });
    expect(slide(review, 'biggest')).toMatchObject({ eyebrow: 'THE BIG ONE', figure: '34', unit: 'in', title: 'Striped bass.', lines: ['Landed May 9.', 'And still your personal best.'], icon: 'stripedbass', alt: 'Your striped bass' });
    expect(slide(review, 'biggest').photo).toMatch(/personal-bests\/me\/striper\.jpg$/);
  });

  test('the personal bests set this year, and not last year\'s', () => {
    expect(review.bests.map((best) => best.id)).toEqual(['pb2', 'pb1', 'pb3']);
    expect(slide(review, 'bests')).toMatchObject({ figure: '3', title: 'new personal bests.', lines: [] });
    expect(slide(review, 'bests').list).toEqual([{ id: 'pb2', label: 'Brown Trout', detail: '19"' }, { id: 'pb1', label: 'Striped Bass', detail: '34 in · 14 lb' }, { id: 'pb3', label: 'Tautog', detail: '18 in' }]);
  });

  test('tournaments: a place in each one entered, by biggest fish against everyone else\'s biggest', () => {
    expect(review.tournaments).toMatchObject({ entered: 3, wins: 1, podiums: 2 });
    expect(review.tournaments.results.map((result) => [result.name, result.place, result.anglers, result.size, result.ended])).toEqual([
      ['Fluke Derby', 2, 3, 21.5, true], ['Striper Showdown', 1, 3, 14, true], ['Winter Perch Classic', 2, 2, 11, false],
    ]);
    const boards = slide(review, 'tournaments');
    expect(boards).toMatchObject({ figure: '1st', title: 'in Striper Showdown. You won it.' });
    expect(boards.lines).toEqual(['Entered 3 tournaments.', 'Winter Perch Classic is still going: you\'re 2nd right now.']);
    expect(boards.list.map((item) => `${item.label}: ${item.detail}`)).toEqual(['Fluke Derby: 2nd of 3 · 21.5 in', 'Striper Showdown: 1st of 3 · 14 lb', 'Winter Perch Classic: 2nd of 2 · 11 in']);
  });

  test('trips: the ones gone on that have started, not the waitlist and not the one still to come', () => {
    expect(review.trips).toMatchObject({ count: 2, days: 6, places: ['Montauk', 'Pulaski'], fish: 5 });
    expect(review.trips.buddies.map((buddy) => [buddy.name, buddy.trips])).toEqual([['Marta', 2], ['Kev', 1]]);
    expect(slide(review, 'trips')).toMatchObject({ figure: '2', title: 'trips with the crew.', lines: ['6 days away from home.', 'Montauk and Pulaski.', '5 fish logged along the way.'] });
    // Whoever was along most is shown as a person, with their photo.
    expect(slide(review, 'trips').buddy).toMatchObject({ name: 'Marta', label: '2 trips together', avatarUrl: expect.stringMatching(/avatars\/marta/) });
  });

  test('the crew: likes and comments from other people, the fish they liked best, and who was loudest', () => {
    expect(review.crew).toMatchObject({ likes: 5, comments: 1, given: 12 });
    // The July 4th fluke is on two boards, and its likes are all of theirs.
    expect(review.crew.favourite).toMatchObject({ likes: 3, comments: 0 });
    expect(review.crew.favourite.fish).toMatchObject({ species: 'Fluke / Flounder', date: '2026-07-04', lengthIn: 21.5 });
    expect(review.crew.fan).toMatchObject({ name: 'Marta', count: 4 });
    const noticed = slide(review, 'crew');
    expect(noticed).toMatchObject({ eyebrow: 'THE CREW NOTICED', figure: '5', title: 'likes on your catches.', icon: 'flounder', alt: 'Your fluke' });
    expect(noticed.lines).toEqual(['And 1 comment.', 'The favourite: your fluke, with 3 likes.', 'You handed out 12 likes yourself.']);
    expect(noticed.fan).toMatchObject({ name: 'Marta', label: 'Your biggest fan' });
    expect(noticed.photo).toMatch(/catch-photos\/me\/fluke\.jpg$/);
  });

  test('the game: how many, the rarest, and this year\'s derby wins', () => {
    expect(review.game).toMatchObject({ total: 120, legendary: 1, derbyWins: 1, best: { species: 'Blue marlin', key: 'bluemarlin', rarity: 'legendary', sizeIn: 132 } });
    expect(slide(review, 'game')).toMatchObject({ eyebrow: 'CAST & CATCH', figure: '120', title: 'pixel fish landed.', lines: ['1 of them legendary.', 'The rarest: blue marlin, 132 in.', '1 derby win. The pennant suited you.'], icon: 'bluemarlin' });
  });

  test('an angler type: the rarest thing they did, said kindly', () => {
    expect(review.type).toEqual({ key: 'shark', icon: 'shark', title: 'The Tournament Shark', line: 'Put a board up and you\'re on top of it. The crew has stopped being surprised.' });
    expect(slide(review, 'type')).toMatchObject({ eyebrow: 'YOUR ANGLER TYPE', title: 'The Tournament Shark', icon: 'shark' });
    // The slides with no picture of their own take the member's fish in turn, not the same one each time.
    expect([slide(review, 'intro').icon, slide(review, 'catches').icon, slide(review, 'trips').icon]).toEqual(['flounder', 'stripedbass', 'bluefish']);
  });

  test('and the year in six numbers, to end on', () => {
    expect(review.stats).toEqual([
      { key: 'fish', value: '14', label: 'fish' }, { key: 'species', value: '6', label: 'species' }, { key: 'months', value: '10/12', label: 'months' },
      { key: 'biggest', value: '34 in', label: 'striped bass' }, { key: 'finish', value: '1st', label: 'best finish' }, { key: 'trips', value: '2', label: 'trips' },
    ]);
    expect(slide(review, 'summary')).toMatchObject({ eyebrow: '2026 · YEAR OF FISH', title: 'Robin', lines: ['The Tournament Shark'], stats: review.stats, icon: 'shark' });
    expect(shareText(review)).toBe('My 2026 Year of Fish: 14 fish, 6 species, 10/12 months, biggest 34 in striped bass and best finish 1st. Angler type: The Tournament Shark.');
  });

  test('the story runs in one order, and no two slides in a row sit on the same ground', () => {
    expect(keys(review)).toEqual(['intro', 'catches', 'species', 'season', 'fishYear', 'biggest', 'bests', 'tournaments', 'trips', 'crew', 'game', 'type', 'summary']);
    review.slides.forEach((one, index) => { if (index > 0) expect([one.key, one.theme]).not.toEqual([one.key, review.slides[index - 1].theme]); });
    expect(review.slides[0].theme).toBe('ink');
    expect(review.slides[review.slides.length - 1].theme).toBe('ink');
    expect(review.blank).toBe(false);
  });
});

describe('once the year is over', () => {
  const review = build({ today: '2027-01-10' });

  test('it says so, December is a month that was missed, and the trip that hadn\'t started has happened', () => {
    expect(review.final).toBe(true);
    expect(slide(review, 'intro').lines).toEqual(['The books are closed. Let\'s see how it went.']);
    expect(review.fishYear).toMatchObject({ filled: 10, possible: 12, openMonth: null, missed: ['February', 'December'] });
    expect(slide(review, 'fishYear').lines).toEqual(['Longest run: 9 months, March to November.', 'Only 1 of the crew filled more.', 'The ones that got away: February and December.']);
    expect(review.trips).toMatchObject({ count: 3, days: 9, places: ['Montauk', 'Pulaski', 'Lake Hopatcong'] });
    // The perch classic has ended too: second of two.
    expect(review.tournaments.running).toEqual([]);
    expect(review.tournaments.podiums).toBe(3);
  });
});

describe('the Fish Year board, said the way it went', () => {
  const months = (list, more = []) => [...list.map((month) => fy(`m${month}`, ME, MONTH_NAMES[month], 'Bluegill', `2026-${String(month + 1).padStart(2, '0')}-10`)), ...more];

  test('all twelve', () => {
    const review = build({ today: '2027-01-02', fishYearCatches: months([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) });
    expect(slide(review, 'fishYear')).toMatchObject({ figure: '12', title: 'of 12 months. Every single one.', lines: [] });
    expect(review.type.key).not.toBe('ghost');
  });

  test('every month so far, with the year not over', () => {
    const review = build({ today: '2026-06-20', fishYearCatches: months([0, 1, 2, 3, 4, 5]), tournaments: [], tournamentEntries: [] });
    expect(slide(review, 'fishYear')).toMatchObject({ figure: '6', title: 'months out of 12, and not one missed so far.' });
    expect(review.fishYear.months.map((month) => month.state).slice(5)).toEqual(['caught', 'ahead', 'ahead', 'ahead', 'ahead', 'ahead', 'ahead']);
    expect(review.type.key).toBe('completionist');
  });

  test('top of the board, alone or level with somebody', () => {
    const alone = build({ fishYearCatches: months([0, 1, 2], others('kev', [0, 1])) });
    expect(slide(alone, 'fishYear').lines).toContain('More than anybody else in the crew.');
    const level = build({ fishYearCatches: months([0, 1, 2], others('kev', [3, 4, 5])) });
    expect(slide(level, 'fishYear').lines).toContain('Nobody in the crew filled more.');
    // Nobody else on the board at all: there is nobody to be ahead of.
    const only = build({ fishYearCatches: months([0, 1, 2]) });
    expect(slide(only, 'fishYear').lines.join(' ')).not.toMatch(/crew/);
  });

  test('a long way down the board, the place is left unsaid', () => {
    const review = build({ fishYearCatches: months([0], [...others('marta', [0, 1, 2, 3]), ...others('kev', [0, 1, 2]), ...others('sam', [0, 1])]) });
    expect(review.fishYear.place).toBe(4);
    expect(slide(review, 'fishYear').lines.join(' ')).not.toMatch(/crew/);
  });

  test('nothing on the board: no slide for it', () => {
    expect(keys(build({ fishYearCatches: [] }))).not.toContain('fishYear');
  });
});

describe('tournaments, said the way they went', () => {
  const one = (entries, more = {}) => build({ tournaments: [{ id: 't', name: 'Fluke Derby', unit: 'in', starts_on: '2026-06-01', ends_on: '2026-07-31', ...more }], tournamentEntries: entries.map(([userId, size], index) => ({ id: `e${index}`, tournament_id: 't', user_id: userId, species: 'Fluke / Flounder', size, caught_at: '2026-06-15', photo_url: '', created_at: '2026-06-15T12:00:00Z' })) });

  test('a place that isn\'t first', () => {
    expect(slide(one([[ME, 18], ['marta', 22], ['kev', 20], ['sam', 12]]), 'tournaments')).toMatchObject({ figure: '3rd', title: 'of 4 in Fluke Derby. Your best finish.' });
  });

  test('the same size shares a place', () => {
    expect(one([[ME, 20], ['marta', 20], ['kev', 22]]).tournaments.results[0]).toMatchObject({ place: 2, anglers: 3 });
  });

  test('won, with nobody else in it', () => {
    const review = one([[ME, 18]]);
    expect(slide(review, 'tournaments').title).toBe('in Fluke Derby. You were also the only one in it.');
    // Which is not what makes a tournament shark.
    expect(review.type.key).not.toBe('shark');
  });

  test('only one still running', () => {
    expect(slide(one([[ME, 18], ['marta', 22]], { ends_on: '2026-12-31' }), 'tournaments')).toMatchObject({ figure: '2nd', title: 'in Fluke Derby, and it isn\'t over yet.', lines: ['Entered 1 tournament.'] });
  });

  test('none entered: no slide for it', () => {
    expect(keys(build({ tournamentEntries: YEAR.tournamentEntries.filter((entry) => entry.user_id !== ME) }))).not.toContain('tournaments');
  });
});

describe('a thin year', () => {
  test('one fish gets its due', () => {
    const review = build({ fishYearCatches: [fy('only', ME, 'May', 'Brook Trout', '2026-05-16')], personalBests: [], tournaments: [], tournamentEntries: [], trips: [], tripAttendees: [], tripCatches: [], likesReceived: [], commentsReceived: [], likesGiven: 0, waypoints: 0, game: null });
    expect(keys(review)).toEqual(['intro', 'catches', 'species', 'fishYear', 'type', 'summary']);
    expect(slide(review, 'catches')).toMatchObject({ figure: '1', title: 'fish logged. One. But it counts.', lines: ['First of the year: brook trout, May 16.'] });
    expect(slide(review, 'species')).toMatchObject({ figure: '1', title: 'species: brook trout. You know what you like.', lines: [] });
    // No fish stands for this type, so it is the one they caught.
    expect(review.type).toMatchObject({ key: 'picky', title: 'The Quality-Over-Quantity Angler', icon: 'brooktrout' });
    expect(review.stats).toEqual([{ key: 'fish', value: '1', label: 'fish' }, { key: 'species', value: '1', label: 'species' }, { key: 'months', value: '1/12', label: 'months' }]);
    expect(review.biggest).toBeNull();
    expect(review.blank).toBe(false);
  });

  test('several on one day', () => {
    const review = build({ fishYearCatches: [], personalBests: [], tournaments: [], tournamentEntries: [], tripCatches: YEAR.tripCatches.filter((row) => row.caught_at === '2026-07-04') });
    expect(slide(review, 'catches').lines).toEqual(['All of them on one glorious day.', 'First of the year: fluke, Jul 4.', 'Best day: Jul 4, with 3 fish.']);
  });

  test('a fish weighed and never measured is the heavy one', () => {
    const review = build({ fishYearCatches: [], personalBests: [{ id: 'pb', user_id: ME, species: 'Carp', size_label: '22 lb', caught_at: '2026-06-06', photo_url: '', created_at: '2026-06-06T12:00:00Z' }], tournaments: [], tournamentEntries: [], tripCatches: [] });
    expect(slide(review, 'biggest')).toMatchObject({ eyebrow: 'THE HEAVY ONE', figure: '22', unit: 'lb', title: 'Carp.' });
  });

  test('the biggest fish names the board it went on', () => {
    const review = build({ personalBests: [] });
    // Without the striper's personal best, the longest is the bluefish from the trip.
    expect(slide(review, 'biggest')).toMatchObject({ figure: '24', title: 'Bluefish.', lines: ['Landed Jul 5.'] });
    const derby = build({ personalBests: [], tripCatches: [] });
    expect(slide(derby, 'biggest')).toMatchObject({ figure: '21.5', title: 'Fluke.', lines: ['Landed Jul 4.', 'It went on the board at Fluke Derby.'] });
  });

  test('nothing at all: a kind word, and nothing made up', () => {
    const review = build({ fishYearCatches: [], personalBests: [], tournaments: [], tournamentEntries: [], trips: [], tripAttendees: [], tripCatches: [], likesReceived: [], commentsReceived: [], likesGiven: 0, waypoints: 0, game: null, profile: { display_name: 'New angler' } });
    expect(keys(review)).toEqual(['intro', 'quiet', 'type', 'summary']);
    expect(review.blank).toBe(true);
    expect(slide(review, 'intro').title).toBe('Angler, here\'s your year on the water.');
    expect(slide(review, 'quiet')).toMatchObject({ figure: '0', title: 'fish on the books this year.', lines: ['It happens. The fish were safe from you.', 'There\'s still time: go and log one.'] });
    expect(review.type).toMatchObject({ key: 'ghost', title: 'The One That Got Away', icon: 'flounder' });
    expect(review.stats).toEqual([{ key: 'fish', value: '0', label: 'fish' }]);
    expect(shareText(review)).toBe('My 2026 Year of Fish: 0 fish. Angler type: The One That Got Away.');
    const closed = build({ today: '2027-01-05', fishYearCatches: [], personalBests: [], tournaments: [], tournamentEntries: [], trips: [], tripAttendees: [], tripCatches: [], likesReceived: [], commentsReceived: [], likesGiven: 0, game: null });
    expect(slide(closed, 'quiet').lines[1]).toBe('Next year is a clean sheet.');
  });

  test('no fish, but they were around: the rest of the year is still told', () => {
    const review = build({ fishYearCatches: [], personalBests: [], tournaments: [], tournamentEntries: [], tripCatches: [], likesReceived: [], commentsReceived: [] });
    expect(keys(review)).toEqual(['intro', 'quiet', 'trips', 'crew', 'game', 'type', 'summary']);
    expect(slide(review, 'crew')).toMatchObject({ eyebrow: 'THE CREW', figure: '12', title: 'likes handed out.' });
    expect(slide(review, 'trips').lines).toEqual(['6 days away from home.', 'Montauk and Pulaski.', '7 spots marked on the maps.']);
    // A hundred and twenty pixel fish and not one real one.
    expect(review.type.key).toBe('gamer');
    expect(review.blank).toBe(false);
    review.slides.forEach((one, index) => { if (index > 0) expect(one.theme).not.toBe(review.slides[index - 1].theme); });
  });

  test('rows with nothing usable in them never break it', () => {
    const review = buildYearReview({ year: 2026, today: '2026-12-01', userId: ME, fishYearCatches: [{ id: 'x', user_id: ME, year: 2026, month: 'Smarch', species: '', caught_at: null }], personalBests: [{ id: 'y', species: null, size_label: null, caught_at: null, created_at: null }], tournamentEntries: [{ id: 'z', tournament_id: 'gone', user_id: ME, species: 'Carp', size: 'big', caught_at: '2026-05-05' }], tripCatches: [{ id: 'w', user_id: ME, species: 'Carp', length_in: null, caught_at: '2026-05-05' }] });
    expect(review.catches.total).toBe(2);
    expect(review.slides.length).toBeGreaterThanOrEqual(4);
  });
});

describe('trips and the crew, said the way they went', () => {
  test('one trip, with whoever came', () => {
    const review = build({ trips: [YEAR.trips[0]], tripAttendees: YEAR.tripAttendees.filter((attendee) => attendee.trip_id === 'trip1') });
    expect(slide(review, 'trips')).toMatchObject({ figure: '1', title: 'trip with the crew.', lines: ['3 days away from home.', 'Montauk.', 'With Kev and Marta.'], buddy: null });
  });

  test('a trip alone still has its fish and the spots marked', () => {
    const review = build({ trips: [YEAR.trips[0]], tripAttendees: [YEAR.tripAttendees[0]] });
    expect(slide(review, 'trips').lines).toEqual(['3 days away from home.', 'Montauk.', '4 fish logged along the way.']);
    const marked = build({ trips: [{ ...YEAR.trips[0], location: '' }], tripAttendees: [YEAR.tripAttendees[0]], tripCatches: [] });
    expect(slide(marked, 'trips').lines).toEqual(['3 days away from home.', '7 spots marked on the maps.']);
  });

  test('a trip that runs past New Year counts its days in this one', () => {
    const review = build({ today: '2027-01-10', trips: [{ id: 'nye', name: 'New Year Run', location: 'Cape May', starts_on: '2026-12-30', ends_on: '2027-01-02', max_spots: null }], tripAttendees: [{ id: 'n1', trip_id: 'nye', user_id: ME, angler_name: 'Robin', created_at: '2026-12-01T10:00:00Z' }] });
    expect(review.trips).toMatchObject({ count: 1, days: 2 });
  });

  test('comments and no likes', () => {
    const review = build({ likesReceived: [], likesGiven: 0 });
    expect(slide(review, 'crew')).toMatchObject({ figure: '1', title: 'comment on your catches.', lines: [] });
  });

  test('one like from each of them is no biggest fan', () => {
    const review = build({ likesReceived: [{ kind: 'fish_year_catch', targetId: 'fy6', userId: 'marta' }, { kind: 'fish_year_catch', targetId: 'fy1', userId: 'kev' }], commentsReceived: [] });
    expect(review.crew.fan).toBeNull();
    expect(slide(review, 'crew').lines).toEqual(['You handed out 12 likes yourself.']);
    expect(slide(review, 'crew').fan).toBeNull();
  });

  test('a like on something that isn\'t one of this year\'s catches isn\'t counted', () => {
    expect(build({ likesReceived: [{ kind: 'personal_best', targetId: 'pb4', userId: 'marta' }], commentsReceived: [] }).crew.likes).toBe(0);
  });
});

describe('the angler types, each for what earns it', () => {
  const base = { personalBests: [], tournaments: [], tournamentEntries: [], trips: [], tripAttendees: [], tripCatches: [], likesReceived: [], commentsReceived: [], likesGiven: 0, waypoints: 0, game: null };
  const day = (month, date) => `2026-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
  const caught = (list) => list.map(([species, date], index) => ({ id: `c${index}`, trip_id: 'none', user_id: ME, species, length_in: null, caught_at: date, photo_url: '', created_at: `${date}T12:00:00Z` }));
  const type = (overrides) => build({ fishYearCatches: [], ...base, ...overrides }).type;

  test('eight species: a collector', () => {
    expect(type({ tripCatches: caught(['Carp', 'Catfish', 'Walleye', 'Bluegill', 'Tautog', 'Bluefish', 'Weakfish', 'Snook'].map((species, index) => [species, day(5, index + 1)])) })).toMatchObject({ key: 'collector', title: 'The Species Collector' });
  });

  test('a thirty-inch fish, or four new bests: a trophy hunter', () => {
    expect(type({ tripCatches: [{ ...caught([['Northern Pike', day(5, 2)]])[0], length_in: 31 }] }).key).toBe('trophy');
    expect(type({ personalBests: ['Carp', 'Catfish', 'Walleye', 'Bluegill'].map((species, index) => ({ id: `pb${index}`, user_id: ME, species, size_label: '', caught_at: day(6, index + 1), photo_url: '', created_at: '' })) }).key).toBe('trophy');
  });

  test('three trips: a road tripper', () => {
    const trips = [1, 2, 3].map((index) => ({ id: `t${index}`, name: `Trip ${index}`, location: '', starts_on: day(index + 3, 5), ends_on: day(index + 3, 6), max_spots: null }));
    expect(type({ trips, tripAttendees: trips.map((trip) => ({ id: `a-${trip.id}`, trip_id: trip.id, user_id: ME, angler_name: 'Robin', created_at: '2026-03-01T10:00:00Z' })) })).toMatchObject({ key: 'roadie', title: 'The Road Tripper' });
  });

  test('mostly one fish: a specialist, named for it', () => {
    expect(type({ tripCatches: caught([['Fluke / Flounder', day(7, 1)], ['Fluke / Flounder', day(7, 2)], ['Fluke / Flounder', day(7, 3)], ['Fluke / Flounder', day(7, 6)], ['Bluefish', day(7, 7)]]) })).toEqual({ key: 'specialist', icon: 'flounder', title: 'The Specialist', line: 'Fluke. Always fluke. You know what you like.' });
  });

  test('weekdays or weekends, when there are enough fish to say', () => {
    // July 6th to 10th, 2026, is a Monday to a Friday; the 11th and 12th the weekend after.
    const species = ['Carp', 'Catfish', 'Walleye', 'Bluegill', 'Tautog', 'Bluefish'];
    expect(type({ tripCatches: caught(species.map((name, index) => [name, day(7, 6 + (index % 5))])) })).toMatchObject({ key: 'weekday', title: 'The Sick-Day Specialist' });
    expect(type({ tripCatches: caught(species.map((name, index) => [name, day(7, 11 + (index % 2))])) })).toMatchObject({ key: 'weekender', title: 'The Weekend Warrior' });
    // Five fish is too few to call it.
    expect(type({ tripCatches: caught(species.slice(0, 5).map((name, index) => [name, day(7, 11 + (index % 2))])) }).key).toBe('regular');
  });

  test('more likes handed out than fish caught: the hype machine', () => {
    expect(type({ likesGiven: 20, tripCatches: caught([['Carp', day(7, 6)], ['Catfish', day(7, 11)], ['Walleye', day(7, 12)]]) })).toMatchObject({ key: 'hype', title: 'The Hype Machine' });
  });

  test('all game and no fish: the dock gamer', () => {
    expect(type({ game: { total: 80, notable: [], derbyWins: [] } })).toMatchObject({ key: 'gamer', title: 'The Dock Gamer' });
  });

  test('a few fish, nothing else to say: the regular', () => {
    expect(type({ tripCatches: caught([['Carp', day(7, 6)], ['Catfish', day(7, 11)], ['Walleye', day(7, 12)]]) })).toMatchObject({ key: 'regular', title: 'The Regular' });
  });
});
