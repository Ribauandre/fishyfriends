import { hourText, rainOfDay, rainWhenText, strengthOf } from './rainTimes';
import { localTime, makeForecast } from '../test-utils/forecastFixture';
import { readWeek } from './fishingWeek';

const START = '2026-12-03';
const OFFSET = -18000;
// The fishing day of the fixture: sun up at 7, down at 4:30, half an hour either side.
const LIGHT = { from: localTime(START, 6.5), to: localTime(START, 17) };
const midnight = localTime(START, 0);
// A day drawn by the hour: `byHour` is the rain stamped at each local hour (Open-Meteo's
// "preceding hour sum": the 10 o'clock figure fell from 9 to 10).
const dayWith = (byHour, extra = {}) => makeForecast([{ hours: (hour) => ({ rain: byHour[hour] || 0, ...(extra[hour] || {}) }) }, {}], { start: START }).hours;
const read = (byHour, extra, options) => rainOfDay(dayWith(byHour, extra), midnight, LIGHT, options);

describe('when it rains', () => {
  test('a dry day has nothing to say and no drop', () => {
    const rain = read({});
    expect(rain.mark).toBeNull();
    expect(rain.hours).toHaveLength(24);
    expect(rainWhenText(rain, OFFSET)).toBe('');
  });

  test('a spell of rain is said from the hour it starts to the hour it stops, read as the hour before each figure', () => {
    const rain = read({ 10: 0.05, 11: 0.15, 12: 0.32, 13: 0.18 });
    expect(rain.mark).toBe('rain');
    expect(rain.spells).toHaveLength(1);
    expect(rain.total).toBe(0.7);
    expect(rainWhenText(rain, OFFSET)).toBe('Rain 9 AM to 1 PM, 0.7 in');
    // As hard as each hour is: light, moderate, heavy.
    expect(rain.hours.slice(9, 13).map((hour) => hour.strength)).toEqual([2, 3, 4, 3]);
  });

  test('one dry hour between two wet ones is still one spell; two make two', () => {
    expect(read({ 9: 0.1, 11: 0.1 }).spells).toHaveLength(1);
    expect(rainWhenText(read({ 8: 0.02, 15: 0.02, 16: 0.02 }), OFFSET)).toBe('Showers 7 to 8 AM and 2 to 4 PM');
  });

  test('a little rain is a shower, said without an amount; a tenth of an inch is rain', () => {
    const shower = read({ 15: 0.03 });
    expect(shower.mark).toBe('shower');
    expect(rainWhenText(shower, OFFSET)).toBe('A shower 2 to 3 PM');
    expect(read({ 15: 0.1 }).mark).toBe('rain');
  });

  test('rain through most of the fishing day is said so, rather than hour by hour', () => {
    const byHour = {}; for (let hour = 7; hour <= 17; hour += 1) byHour[hour] = 0.05;
    expect(rainWhenText(read(byHour), OFFSET)).toBe('Rain most of the day, 0.55 in');
  });

  test('rain only in the dark is no drop, and the day says it is dry while you fish', () => {
    const rain = read({ 2: 0.2, 3: 0.2 });
    expect(rain.mark).toBeNull();
    expect(rain.night).toBe(0.4);
    expect(rainWhenText(rain, OFFSET)).toBe('Dry while you fish; rain after dark');
  });

  test('thunder and snow are named for what they are', () => {
    expect(rainWhenText(read({ 14: 0.3 }, { 14: { code: 95 } }), OFFSET)).toBe('Thunderstorms 1 to 2 PM, 0.3 in');
    expect(rainWhenText(read({ 9: 0.1, 10: 0.1 }, { 9: { code: 73 }, 10: { code: 73 } }), OFFSET)).toBe('Snow 8 to 10 AM, 0.2 in');
  });

  test('what has already fallen today is past, and the rest of the day is what counts', () => {
    const rain = read({ 8: 0.2, 15: 0.02 }, {}, { now: localTime(START, 12) });
    expect(rain.hours[7].past).toBe(true);
    expect(rain.mark).toBe('shower');
    expect(rainWhenText(rain, OFFSET)).toBe('A shower 2 to 3 PM');
  });

  test('the chance is the highest the forecast gives for any hour of the fishing day', () => {
    expect(read({ 12: 0.1 }, { 12: { chance: 80 }, 3: { chance: 95 } }).chance).toBe(80);
  });

  test('hours are said as the page says them', () => {
    expect(hourText(localTime(START, 0), OFFSET)).toBe('midnight');
    expect(hourText(localTime(START, 12), OFFSET)).toBe('noon');
    expect(hourText(localTime(START, 15), OFFSET)).toBe('3 PM');
    expect(rainWhenText(read({ 12: 0.2, 13: 0.2 }), OFFSET)).toBe('Rain 11 AM to 1 PM, 0.4 in');
    expect(rainWhenText(read({ 11: 0.2, 12: 0.2 }), OFFSET)).toBe('Rain 10 AM to noon, 0.4 in');
  });

  test('strength steps', () => {
    expect([0, 0.01, 0.04, 0.1, 0.3].map(strengthOf)).toEqual([0, 1, 2, 3, 4]);
  });

  test('every day of a week carries its rain, and the rating is the rules\' alone', () => {
    const wet = { hours: (hour) => ({ rain: hour >= 9 && hour <= 12 ? 0.05 : 0 }) };
    const week = readWeek({ kind: 'lake' }, makeForecast([{}, wet, {}, {}, {}, {}, {}, {}], { start: START }), { now: localTime(START, 6) });
    expect(week.days.map((day) => day.rain.mark)).toEqual([null, 'rain', null, null, null, null, null]);
    expect(week.days[1].level).toBe('good');
  });
});
