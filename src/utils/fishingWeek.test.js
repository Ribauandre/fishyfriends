import {
  KINDS, LEVELS, RULES, SURE_DAYS, WEEK_DAYS, airText, answerText, compass, dateOf, dayAt, dayName, dayPlus, dayText, factsOf, kindOf, levelOf,
  limitsFor, listWords, measure, moonText, rainText, readDay, readWeek, thenText, wavesText, weekAnswer, windText,
} from './fishingWeek';
import { moonOfDay } from './moonPhases';
import { dayStart } from './tides';
import { CALM, localTime, makeForecast } from '../test-utils/forecastFixture';

const START = '2026-12-03';
const dawn = localTime(START, 6);
const place = (kind, more = {}) => ({ id: kind, name: `The ${kind}`, kind, lat: 40.4, lng: -74, ...more });
const week = (kind, days, options = {}) => readWeek(place(kind), makeForecast(days, { start: START, sea: ['surf', 'ocean', 'bay'].includes(kind), ...options }), { now: options.now ?? dawn });
const day = (kind, entry, options) => week(kind, [entry], options).days[0];
const levelFor = (kind, entry, options) => day(kind, entry, options).level;

describe('the kinds of water and the four verdicts', () => {
  test('five kinds, each saying whether it is salt, afloat, has waves or rises with rain', () => {
    expect(KINDS.map((kind) => kind.key)).toEqual(['surf', 'ocean', 'bay', 'lake', 'river']);
    expect(KINDS.filter((kind) => kind.salt).map((kind) => kind.key)).toEqual(['surf', 'ocean', 'bay']);
    expect(KINDS.filter((kind) => kind.afloat).map((kind) => kind.key)).toEqual(['ocean', 'bay', 'lake']);
    expect(KINDS.filter((kind) => kind.waves).map((kind) => kind.key)).toEqual(['surf', 'ocean']);
    expect(KINDS.filter((kind) => kind.rises).map((kind) => kind.key)).toEqual(['river']);
    expect(kindOf('pond')).toBeNull();
    for (const kind of KINDS) expect(kind.blurb.length).toBeGreaterThan(10);
  });

  test('good, fair, poor and stay home, best first', () => {
    expect(LEVELS.map((level) => level.label)).toEqual(['Good', 'Fair', 'Poor', 'Stay home']);
    expect(LEVELS.map((level) => level.rank)).toEqual([3, 2, 1, 0]);
    expect(levelOf('no').label).toBe('Stay home');
    expect(levelOf('great')).toBeNull();
  });
});

describe('what a stretch of hours comes to', () => {
  test('the wind is the average, the gust the strongest, the rain the total, as they are shown', () => {
    const m = measure([
      { ...CALM, wind: 9.4, gust: 14, rain: 0.004, temp: 44.4 },
      { ...CALM, wind: 12.2, gust: 26.6, rain: 0.11, temp: 51.6, chance: 70 },
      { ...CALM, wind: 14, gust: 20, rain: 0.2, temp: 48 },
    ]);
    expect(m).toMatchObject({ hours: 3, wind: 12, gust: 27, rain: 0.31, wetHours: 2, chance: 70, low: 44, high: 52, thunder: false, frozen: null, waves: null, sea: null });
  });

  test('which way it blows is the average of the hours as arrows: either side of north is north', () => {
    expect(measure([{ ...CALM, dir: 350 }, { ...CALM, dir: 10 }]).from).toBe('N');
    expect(measure([{ ...CALM, dir: 225, wind: 20 }, { ...CALM, dir: 90, wind: 2 }]).from).toBe('SW');
    expect(compass(44)).toBe('NE');
    expect(compass(-45)).toBe('NW');
    expect(compass(null)).toBe('');
  });

  test('waves are the biggest of the stretch, to the half foot, and the water its average', () => {
    const m = measure([{ ...CALM, waves: 2.2, period: 6, sea: 51.2 }, { ...CALM, waves: 3.3, period: 8, sea: 52.4 }]);
    expect(m).toMatchObject({ waves: 3.5, period: 7, sea: 52 });
  });

  test('thunder, snow, ice and fog are read off the sky codes', () => {
    expect(measure([{ ...CALM, code: 95 }]).thunder).toBe(true);
    expect(measure([{ ...CALM, code: 71 }, { ...CALM, code: 73 }]).frozen).toBe('snow');
    expect(measure([{ ...CALM, code: 71 }, { ...CALM, code: 3 }]).frozen).toBeNull();
    expect(measure([{ ...CALM, code: 66 }]).frozen).toBe('ice');
    expect(measure([{ ...CALM, code: 45 }, { ...CALM, code: 48 }, { ...CALM, code: 3 }]).fogHours).toBe(2);
  });

  test('no hours, nothing to say', () => {
    expect(measure([])).toBeNull();
    expect(measure(null)).toBeNull();
    expect(limitsFor('bay', null)).toEqual([]);
    expect(limitsFor('pond', measure([CALM]))).toEqual([]);
  });
});

describe('wind', () => {
  test('afloat, the Beaufort steps: 13 mph is fair, 19 poor, 25 stay home', () => {
    for (const kind of ['ocean', 'bay', 'lake']) {
      expect(levelFor(kind, { wind: 12, gust: 15 })).toBe('good');
      expect(levelFor(kind, { wind: 13, gust: 15 })).toBe('fair');
      expect(levelFor(kind, { wind: 18, gust: 20 })).toBe('fair');
      expect(levelFor(kind, { wind: 19, gust: 22 })).toBe('poor');
      expect(levelFor(kind, { wind: 25, gust: 27 })).toBe('no');
    }
    expect(RULES.windAfloat).toEqual([[25, 'no'], [19, 'poor'], [13, 'fair']]);
  });

  test('on foot there is a step more of it at each level', () => {
    for (const kind of ['surf', 'river']) {
      expect(levelFor(kind, { wind: 14, gust: 20 })).toBe('good');
      expect(levelFor(kind, { wind: 15, gust: 20 })).toBe('fair');
      expect(levelFor(kind, { wind: 22, gust: 25 })).toBe('poor');
      expect(levelFor(kind, { wind: 25, gust: 30 })).toBe('poor');
      expect(levelFor(kind, { wind: 32, gust: 36 })).toBe('no');
    }
  });

  test('a gust counts only where it is a wind in its own right: a 6 mph day with a 21 mph gust is a good day', () => {
    expect(levelFor('lake', { wind: 6, gust: 21 })).toBe('good');
    expect(levelFor('lake', { wind: 6, gust: 24 })).toBe('fair');
    expect(levelFor('bay', { wind: 10, gust: 29 })).toBe('poor'); // the small craft advisory's gust
    expect(levelFor('bay', { wind: 10, gust: 34 })).toBe('no'); // the marine weather statement's
    expect(levelFor('surf', { wind: 10, gust: 27 })).toBe('good');
    expect(levelFor('surf', { wind: 10, gust: 28 })).toBe('fair');
    expect(levelFor('surf', { wind: 10, gust: 34 })).toBe('poor');
    expect(levelFor('river', { wind: 10, gust: 39 })).toBe('no'); // a gale
  });

  test('a level is judged on the number shown: 12.4 mph is 12, and good', () => {
    expect(levelFor('bay', { wind: 12.4, gust: 14 })).toBe('good');
    expect(levelFor('bay', { wind: 12.6, gust: 14 })).toBe('fair');
  });
});

describe('waves', () => {
  test('by boat: 3 ft is fair, 4 poor, and 5 is the small craft advisory', () => {
    expect(levelFor('ocean', { waves: 2.4 })).toBe('good');
    expect(levelFor('ocean', { waves: 3 })).toBe('fair');
    expect(levelFor('ocean', { waves: 4 })).toBe('poor');
    expect(levelFor('ocean', { waves: 4.8 })).toBe('no');
    expect(RULES.seasOcean[0]).toEqual([5, 'no']);
  });

  test('from the beach: 3 ft is fair, 5 poor, and 8 is the high surf advisory', () => {
    expect(levelFor('surf', { waves: 2.5 })).toBe('good');
    expect(levelFor('surf', { waves: 3 })).toBe('fair');
    expect(levelFor('surf', { waves: 4.5 })).toBe('fair');
    expect(levelFor('surf', { waves: 5 })).toBe('poor');
    expect(levelFor('surf', { waves: 7.8 })).toBe('no');
  });

  test('a bay, a lake and a river are not read for the ocean outside them', () => {
    for (const kind of ['bay', 'lake', 'river']) expect(levelFor(kind, { waves: 9 })).toBe('good');
  });

  test('a surf place the wave forecast has nothing for is rated on what there is', () => {
    const read = readWeek(place('surf'), makeForecast([{ wind: 8 }], { start: START }), { now: dawn });
    expect(read.days[0].level).toBe('good');
    expect(read.days[0].facts.join(' ')).not.toMatch(/waves/i);
  });
});

describe('rain, thunder and cold', () => {
  test('thunderstorms are a day at home, on any water', () => {
    for (const kind of KINDS) {
      const read = day(kind.key, { code: 95, rain: 0.05 });
      expect(read.level).toBe('no');
      expect(read.why).toEqual(['thunderstorms']);
    }
  });

  test('a shower changes nothing; rain most of the day is fair; half an inch in a morning is poor', () => {
    expect(levelFor('lake', { hours: (hour) => (hour === 9 ? { rain: 0.08 } : {}) })).toBe('good');
    expect(levelFor('lake', { rain: 0.03 })).toBe('fair');
    expect(day('lake', { rain: 0.03 }).why).toEqual(['rain most of the time']);
    expect(levelFor('lake', { rain: 0.11 })).toBe('poor');
    // (eleven hours of daylight in December, a morning of five and an afternoon of six)
    expect(day('lake', { rain: 0.11 }).why).toEqual(['heavy rain (1.2 in)']);
  });

  test('freezing rain is poor, snow fair, a day that never thaws fair', () => {
    expect(levelFor('river', { code: 66 })).toBe('poor');
    expect(levelFor('river', { code: 73 })).toBe('fair');
    expect(levelFor('river', { temp: 28 })).toBe('fair');
    expect(day('river', { temp: 28 }).why).toEqual(['below freezing (28°F at best)']);
  });

  test('fog is a boat\'s problem, not a wader\'s', () => {
    expect(levelFor('bay', { code: 45 })).toBe('fair');
    expect(levelFor('ocean', { code: 48 })).toBe('fair');
    expect(levelFor('surf', { code: 45 })).toBe('good');
    expect(levelFor('river', { code: 45 })).toBe('good');
  });
});

describe('a river is judged on the rain already down', () => {
  // Two days of forecast: the rain falls on the first, the read is of the second.
  const after = (firstDay, secondDay = {}) => readWeek(place('river'), makeForecast([firstDay, secondDay], { start: START }), { now: localTime(dayPlus(START, 1), 6) }).days[0];

  test('half an inch in the last day is fair, an inch poor, two flood water', () => {
    expect(after({ rain: 0.01 }).level).toBe('good');
    // (the rain stops at midnight: the read is of how much of it fell inside the last 24 hours)
    expect(after({ hours: (hour) => (hour >= 18 ? { rain: 0.1 } : {}) })).toMatchObject({ level: 'fair', why: ['up and off colour after 0.6 in of rain'] });
    // Rain from noon to midnight: all of it is inside the last day at eleven the next morning,
    // half of it by five in the afternoon. A river is read, like any water, a half at a time.
    const inch = after({ hours: (hour) => (hour >= 12 ? { rain: 0.1 } : {}) });
    expect(inch.am).toMatchObject({ level: 'poor', why: ['high and muddy after 1.2 in of rain'] });
    expect(inch).toMatchObject({ level: 'fair', when: 'afternoon', why: ['up and off colour after 0.6 in of rain'] });
    const flood = after({ hours: (hour) => (hour >= 12 ? { rain: 0.2 } : {}) });
    expect(flood.am).toMatchObject({ level: 'no', why: ['flood water after 2.4 in of rain'] });
    expect(flood).toMatchObject({ level: 'poor', when: 'afternoon', why: ['high and muddy after 1.2 in of rain'] });
    expect(flood.then).toEqual({ when: 'morning', level: 'no', why: ['flood water after 2.4 in of rain'] });
    expect(RULES.rise).toEqual([[2, 'no'], [1, 'poor'], [0.5, 'fair']]);
  });

  test('an inch the day before last is a river still on its way down', () => {
    const read = readWeek(place('river'), makeForecast([{ hours: (hour) => (hour < 12 ? { rain: 0.1 } : {}) }, {}, {}], { start: START }), { now: localTime(dayPlus(START, 1), 6) });
    expect(read.days[0]).toMatchObject({ level: 'fair', when: 'all day', why: ['still up after 1.2 in of rain'] });
    // By the day after that it is out of the count: the gauge is the one to ask.
    expect(read.days[1].level).toBe('good');
  });

  test('no other kind of water is read that way', () => {
    for (const kind of ['surf', 'ocean', 'bay', 'lake']) {
      expect(readWeek(place(kind), makeForecast([{ hours: (hour) => (hour >= 12 ? { rain: 0.2 } : {}) }, {}], { start: START }), { now: localTime(dayPlus(START, 1), 6) }).days[0].level).toBe('good');
    }
  });
});

describe('a day is its daylight, read in two halves', () => {
  test('the same all day is said once, with the day\'s own numbers', () => {
    const read = day('ocean', { wind: 9, gust: 14, dir: 315, waves: 2 });
    expect(read).toMatchObject({ day: START, level: 'good', when: 'all day', then: null });
    expect(read.over).toBeUndefined();
    expect(read.why).toEqual(['wind NW 9 mph', 'seas 2 ft', 'dry']);
    expect(read.facts).toEqual(['Wind NW 9 mph', 'Seas 2 ft at 7 s', 'Dry', '50°F']);
    expect(dayText(read)).toBe('Good all day: wind NW 9 mph, seas 2 ft and dry.');
  });

  test('a day is as good as its better half, and says what the other half does', () => {
    const read = day('bay', { am: { wind: 7, gust: 12, dir: 225 }, pm: { wind: 21, gust: 30, dir: 180 } });
    expect(read).toMatchObject({ level: 'good', when: 'morning', why: ['light wind', 'dry'] });
    expect(read.then).toEqual({ when: 'afternoon', level: 'poor', why: ['wind S 21 mph gusting to 30'] });
    expect(dayText(read)).toBe('Good in the morning: light wind and dry. Poor after midday: wind S 21 mph gusting to 30.');
    expect(thenText(read)).toBe('Poor after midday: wind S 21 mph gusting to 30');
    const late = day('bay', { am: { code: 95 }, pm: { wind: 9 } });
    expect(dayText(late)).toBe('Good in the afternoon: wind W 9 mph and dry. Stay home before midday: thunderstorms.');
  });

  test('the night is not the fishing day: a gale at 2 AM and a storm at 10 PM leave the daylight as it was', () => {
    const read = day('bay', { hours: (hour) => (hour < 5 || hour > 19 ? { wind: 40, gust: 60, code: 95 } : {}) });
    expect(read).toMatchObject({ level: 'good', when: 'all day' });
  });

  test('today is only what is left of it', () => {
    const windyMorning = { am: { wind: 22, gust: 30 }, pm: { wind: 8 } };
    // At 6 AM both halves are ahead; at 1 PM only the afternoon is.
    expect(day('bay', windyMorning)).toMatchObject({ level: 'good', when: 'afternoon' });
    const afterNoon = day('bay', windyMorning, { now: localTime(START, 13) });
    expect(afterNoon).toMatchObject({ level: 'good', when: 'afternoon', then: null });
    // Two hours of light left is still an afternoon; under two, today is over and the week starts tomorrow.
    expect(week('bay', [windyMorning, { wind: 5 }], { now: localTime(START, 15) }).days[0].day).toBe(START);
    const dusk = week('bay', [windyMorning, { wind: 5 }], { now: localTime(START, 15.2) });
    expect(dusk.today).toBe(START);
    expect(dusk.days.map((one) => one.day)).toEqual([dayPlus(START, 1)]);
  });

  test('a day with reasons says them in one order, a wind and its gusts as one', () => {
    const read = day('ocean', { wind: 20, gust: 31, dir: 0, waves: 4.2, rain: 0.2 });
    expect(read.level).toBe('poor');
    expect(read.why).toEqual(['wind N 20 mph gusting to 31', 'seas 4 ft', 'heavy rain (2.2 in)']);
  });

  // A day's own row lists its facts once, with what holds it there marked among them, so the
  // row needn't say "wind N 20 mph gusting to 31" over "Wind N 20 mph, gusts 31".
  test('a day\'s facts mark what holds it there; a reason no fact says keeps its own words', () => {
    const held = (read) => read.marked.filter((fact) => fact.held).map((fact) => fact.text);
    const rough = day('ocean', { wind: 20, gust: 31, dir: 0, waves: 4.2, rain: 0.2 });
    expect(rough.marked.map((fact) => fact.text)).toEqual(rough.facts);
    expect(held(rough)).toEqual(['Wind N 20 mph, gusts 31', 'Seas 4 ft at 7 s', 'Rain 2.2 in']);
    expect(rough.unsaid).toEqual([]);
    // A good day holds nothing back.
    const fine = day('lake', {});
    expect(fine.level).toBe('good');
    expect(held(fine)).toEqual([]);
    expect(fine.unsaid).toEqual([]);
    // Rain that is light but hardly stops is fair for its hours, which its amount doesn't say.
    const drizzle = day('lake', { rain: 0.03 });
    expect(drizzle.level).toBe('fair');
    expect(drizzle.unsaid).toEqual(['rain most of the time']);
    expect(held(drizzle)).toEqual([]);
    // Thunder and cold are in the facts as they stand.
    expect(held(day('lake', { code: 95, rain: 0.05 }))).toEqual(['Thunderstorms']);
    const frozen = day('river', { temp: 28 });
    expect(held(frozen)).toEqual(['28°F']);
    expect(frozen.unsaid).toEqual([]);
  });
});

describe('a place\'s week', () => {
  const eight = [{}, { wind: 14 }, { wind: 5 }, { code: 95 }, { wind: 8 }, { wind: 20 }, {}, { wind: 26 }, {}];

  test('seven days from the place\'s own today, with the days four and more off marked as an early look', () => {
    const read = week('lake', eight);
    expect(read.days).toHaveLength(WEEK_DAYS);
    expect(read.days.map((one) => one.day)).toEqual([0, 1, 2, 3, 4, 5, 6].map((count) => dayPlus(START, count)));
    expect(read.days.map((one) => one.early)).toEqual([false, false, false, false, true, true, true]);
    expect(SURE_DAYS).toBe(4);
    expect(read.days.map((one) => one.level)).toEqual(['good', 'fair', 'good', 'no', 'good', 'poor', 'good']);
  });

  test('"today" is the place\'s, not the reader\'s: at 11 PM in New Jersey it is already tomorrow in UTC', () => {
    const read = readWeek(place('lake'), makeForecast(eight, { start: START }), { now: localTime(START, 23) });
    expect(read.today).toBe(START);
    expect(read.days[0].day).toBe(dayPlus(START, 1));
    expect(dayAt(localTime(START, 23), -18000)).toBe(START);
    expect(dayAt(localTime(START, 23), 0)).toBe(dayPlus(START, 1));
  });

  test('the pick is the best level; then a day that good all day; then the calmer; then the sooner', () => {
    expect(week('lake', eight).best.day).toBe(dayPlus(START, 2)); // 5 mph beats two days of 6
    expect(week('lake', [{ wind: 14 }, { wind: 20 }, { wind: 16 }]).best.day).toBe(START);
    expect(week('lake', [{ am: { wind: 5 }, pm: { wind: 14 } }, { wind: 9 }]).best.day).toBe(dayPlus(START, 1)); // all day beats a calmer morning
    expect(week('lake', [{}, {}, {}]).best.day).toBe(START); // nothing between them: the nearest
    expect(week('lake', [{ code: 95 }]).best).toMatchObject({ level: 'no' });
  });

  test('salt water has its water temperature now; fresh water has none to give', () => {
    expect(week('surf', [{ sea: 51.6 }]).sea).toBe(52);
    expect(week('bay', [{ sea: 49.2 }]).sea).toBe(49);
    expect(week('lake', [{ sea: 49.2 }]).sea).toBeNull();
  });

  test('an answer that starts before today (it does, for the rain) is read from today; one with no today, from the first day not over', () => {
    const fromBefore = readWeek(place('lake'), makeForecast([{ wind: 30 }, { wind: 30 }, {}, { wind: 14 }], { start: dayPlus(START, -2) }), { now: dawn });
    expect(fromBefore.days.map((one) => [one.day, one.level])).toEqual([[START, 'good'], [dayPlus(START, 1), 'fair']]);
    // A place whose answer skips its own today (it never has, but the page must not show last week).
    const gap = makeForecast([{ wind: 30 }, {}, {}], { start: dayPlus(START, -1) });
    gap.days.splice(1, 1);
    expect(readWeek(place('lake'), gap, { now: dawn }).days.map((one) => one.day)).toEqual([dayPlus(START, 1)]);
    expect(readWeek(place('lake'), makeForecast([{}], { start: dayPlus(START, -3) }), { now: dawn })).toBeNull();
  });

  test('nothing to read, nothing read', () => {
    expect(readWeek(place('lake'), null)).toBeNull();
    expect(readWeek(place('lake'), { offset: 0, days: [], hours: [] })).toBeNull();
    expect(readWeek(null, makeForecast([{}]))).toBeNull();
    expect(readDay('lake', makeForecast([{}]), 5)).toBeNull();
  });
});

describe('said in words', () => {
  test('wind, with its gusts only when they are a different wind', () => {
    expect(windText(measure([{ ...CALM, wind: 2 }]))).toBe('Calm');
    expect(windText(measure([{ ...CALM, wind: 12, gust: 18, dir: 315 }]))).toBe('Wind NW 12 mph');
    expect(windText(measure([{ ...CALM, wind: 12, gust: 22, dir: 315 }]))).toBe('Wind NW 12 mph, gusts 22');
    expect(windText(measure([{ ...CALM, wind: 20, gust: 26, dir: 90 }]), 'lake')).toBe('Wind E 20 mph, gusts 26');
    expect(windText(null)).toBe('');
  });

  test('waves are waves from the beach and seas from a boat', () => {
    const m = measure([{ ...CALM, waves: 2.9, period: 8 }]);
    expect(wavesText(m, 'surf')).toBe('Waves 3 ft at 8 s');
    expect(wavesText(m, 'ocean')).toBe('Seas 3 ft at 8 s');
    expect(wavesText(m, 'bay')).toBe('');
    expect(wavesText(measure([{ ...CALM, waves: 0.4, period: 5 }]), 'surf')).toBe('Waves under 1 ft at 5 s');
  });

  test('rain and air', () => {
    expect(rainText(measure([CALM]))).toBe('Dry');
    expect(rainText(measure([{ ...CALM, rain: 0.05 }]))).toBe('A shower');
    expect(rainText(measure([{ ...CALM, rain: 0.27 }]))).toBe('Rain 0.27 in');
    expect(rainText(measure([{ ...CALM, rain: 1.26 }]))).toBe('Rain 1.3 in');
    expect(rainText(measure([{ ...CALM, code: 96 }]))).toBe('Thunderstorms');
    expect(rainText(measure([{ ...CALM, code: 67 }]))).toBe('Freezing rain');
    expect(airText(measure([{ ...CALM, temp: 44 }, { ...CALM, temp: 52 }]))).toBe('44 to 52°F');
    expect(factsOf(measure([{ ...CALM, wind: 8, waves: 2, period: 6 }]), 'surf')).toEqual(['Wind W 8 mph', 'Waves 2 ft at 6 s', 'Dry', '50°F']);
  });

  test('days are named from the place\'s today', () => {
    expect(dayName(START, START)).toBe('Today');
    expect(dayName(dayPlus(START, 1), START)).toBe('Tomorrow');
    expect(dayName(dayPlus(START, 2), START)).toBe('Saturday');
    expect(dayName(START, START, { short: true })).toBe('Thu');
    expect(dateOf('2026-12-09')).toBe(9);
    expect(dayPlus('2026-12-30', 3)).toBe('2027-01-02');
    expect(listWords(['a'])).toBe('a');
    expect(listWords(['a', 'b'])).toBe('a and b');
    expect(listWords(['a', '', 'b', 'c'])).toBe('a, b and c');
    expect(dayText({ over: true })).toBe('Over for today.');
  });
});

describe('the week across the club\'s places', () => {
  const reads = (...weeks) => weeks.map(([kind, days], index) => ({ place: place(kind, { id: `p${index}`, name: `Place ${index + 1}` }), week: week(kind, days) }));
  const calm = {}; const breezy = { wind: 15, gust: 22 }; const blowing = { wind: 28, gust: 40, rain: 0.1 };

  test('the pick is the day that is good at the most places, with its weather; the day to skip is named', () => {
    const answer = weekAnswer(reads(['lake', [breezy, calm, blowing]], ['bay', [calm, calm, blowing]], ['river', [breezy, calm, blowing]]), { today: START });
    expect(answer.best).toMatchObject({ day: dayPlus(START, 1), good: 3, rated: 3 });
    expect(answer.skip.day).toBe(dayPlus(START, 2));
    expect(answerText(answer)).toBe('Tomorrow looks best: good at all 3 places, with light wind and no rain to speak of. Saturday is the one to skip: wind and rain.');
  });

  test('other days as good are named too, and a pick four days off says to look again', () => {
    const answer = weekAnswer(reads(['lake', [calm, calm, breezy, calm]], ['bay', [calm, calm, breezy, calm]]), { today: START });
    expect(answerText(answer)).toBe('Today looks best: good at both places, with light wind and no rain to speak of. Tomorrow and Sunday are as good.');
    const far = weekAnswer(reads(['lake', [breezy, breezy, breezy, breezy, calm]]), { today: START });
    expect(answerText(far, { one: 'Round Valley' })).toBe('Monday looks best: good at Round Valley, with light wind and no rain to speak of. That is four or more days off, so look again nearer the day.');
  });

  test('between days that are as good, one that is good all day and one the forecast is surer of come first', () => {
    const halfDay = { am: {}, pm: breezy };
    expect(weekAnswer(reads(['lake', [halfDay, calm]], ['bay', [halfDay, calm]]), { today: START }).best.day).toBe(dayPlus(START, 1));
    expect(weekAnswer(reads(['lake', [breezy, calm, breezy, breezy, { wind: 3 }]]), { today: START }).best.day).toBe(dayPlus(START, 1));
  });

  test('a week with no good day says so, and a week with nothing fishable says that', () => {
    const fair = weekAnswer(reads(['lake', [breezy, blowing]], ['bay', [blowing, blowing]]), { today: START });
    expect(answerText(fair)).toBe('No standout day this week. Today is the best of it: fair at 1 of 2 places. Tomorrow is the one to skip: wind and rain.');
    const none = weekAnswer(reads(['lake', [blowing, blowing]]), { today: START });
    expect(answerText(none)).toMatch(/^A week to tie flies and respool: no day here is better than poor\./);
  });

  test('"some rain" is said when the pick is wet at half the places or more', () => {
    const showery = { rain: 0.02 };
    const answer = weekAnswer(reads(['lake', [showery, breezy]], ['river', [calm, breezy]]), { today: START });
    expect(answer.best.day).toBe(START);
    expect(answerText(answer)).toMatch(/good at 1 of 2 places, with light wind and some rain\./);
  });

  test('nothing rated, nothing said', () => {
    expect(weekAnswer([], { today: START })).toMatchObject({ best: null, days: [] });
    expect(weekAnswer([{ place: place('lake'), week: null }])).toMatchObject({ best: null });
    expect(answerText(weekAnswer([]))).toBe('');
    expect(answerText(null)).toBe('');
  });
});

describe('the week\'s moon, in a sentence', () => {
  const NJ = -18000;
  const moons = (start, count = 7) => Array.from({ length: count }, (unused, index) => { const one = dayPlus(start, index); return { day: one, moon: moonOfDay(dayStart(one, NJ)) }; });

  test('a phase in the week is named with its day, on the place\'s own calendar', () => {
    // The new moon of 9 December 2026 is at 00:52 UT: still Tuesday the 8th in New Jersey.
    expect(moonText(moons('2026-12-03'), '2026-12-03')).toBe('New moon on Tuesday.');
    expect(moonText(moons('2026-12-08'), '2026-12-08')).toBe('New moon today.');
    expect(moonText(moons('2026-12-07'), '2026-12-07')).toBe('New moon tomorrow.');
  });

  test('where salt water is being asked about, a new or a full moon says what it does to the tides, and a quarter does not', () => {
    expect(moonText(moons('2026-12-03'), '2026-12-03', { salt: true })).toBe('New moon on Tuesday. Tides run biggest in the days around it.');
    // The full moon of 24 December is at 01:28 UT: Wednesday the 23rd in New Jersey.
    expect(moonText(moons('2026-12-18'), '2026-12-18', { salt: true })).toBe('Full moon on Wednesday. Tides run biggest in the days around it.');
    // The first quarter of 17 December is at 05:42 UT: just after midnight on Thursday the 17th.
    expect(moonText(moons('2026-12-11', 7), '2026-12-11', { salt: true })).toBe('First quarter on Thursday.');
  });

  test('a week with no phase in it says what the moon is all week', () => {
    expect(moonText(moons('2026-12-10', 7), '2026-12-10', { salt: true })).toBe('Waxing crescent moon all week.');
  });

  test('two phases in one week are both named', () => {
    // Last quarter on Tuesday the 1st (06:08 UT, 1:08 AM), new moon on Tuesday the 8th (7:52 PM): eight days hold both.
    expect(moonText(moons('2026-12-01', 8), '2026-12-01')).toBe('Last quarter today and new moon on Tuesday.');
  });

  test('nothing to say with no days, or days with no moon worked out', () => {
    expect(moonText([], '2026-12-03')).toBe('');
    expect(moonText(null, '2026-12-03')).toBe('');
    expect(moonText([{ day: '2026-12-03', moon: null }], '2026-12-03')).toBe('');
  });
});
