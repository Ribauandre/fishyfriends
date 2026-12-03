import { forgetPlaceWeeks, readPlaceWeek } from './placeWeek';
import { fetchForecast } from './fishingForecast';
import { localTime, makeForecast } from '../test-utils/forecastFixture';

jest.mock('./fishingForecast', () => ({ ...jest.requireActual('./fishingForecast'), fetchForecast: jest.fn() }));

const START = '2026-12-03';
const river = { id: 'p1', name: 'South Branch Raritan', kind: 'river', lat: 40.696, lng: -74.872 };
const answer = (days) => fetchForecast.mockResolvedValue({ byPlace: new Map([['p1', makeForecast(days, { start: START })]]), at: 0, seaFailed: false });

beforeEach(() => forgetPlaceWeeks());

test('reads a place\'s first day and the pick of its week, in the forecast page\'s words', async () => {
  answer([{ wind: 22, gust: 30 }, {}, {}]);
  const read = await readPlaceWeek(river, localTime(START, 6));
  expect(read.today).toMatchObject({ when: 'Today' });
  expect(read.today.text).toMatch(/wind/);
  expect(read.best).toEqual({ when: 'Tomorrow', text: expect.stringMatching(/^Good all day: /), level: 'good' });
  expect(fetchForecast).toHaveBeenCalledWith([river], expect.objectContaining({ now: localTime(START, 6) }));
});

test('after dark the first day is tomorrow', async () => {
  answer([{}, {}, {}]);
  expect((await readPlaceWeek(river, localTime(START, 21))).today.when).toBe('Tomorrow');
});

test('is kept for an hour, then asked again', async () => {
  answer([{}, {}]);
  await readPlaceWeek(river, localTime(START, 6));
  await readPlaceWeek(river, localTime(START, 6.9));
  expect(fetchForecast).toHaveBeenCalledTimes(1);
  await readPlaceWeek(river, localTime(START, 7.1));
  expect(fetchForecast).toHaveBeenCalledTimes(2);
});

test('a forecast with nothing in it for the place is no read, and isn\'t kept as one', async () => {
  fetchForecast.mockResolvedValue({ byPlace: new Map(), at: 0, seaFailed: false });
  expect(await readPlaceWeek(river, localTime(START, 6))).toBeNull();
  answer([{}, {}]);
  expect(await readPlaceWeek(river, localTime(START, 6))).not.toBeNull();
});

test('a forecast that fails is the caller\'s to handle', async () => {
  fetchForecast.mockRejectedValue(new Error('down'));
  await expect(readPlaceWeek(river, localTime(START, 6))).rejects.toThrow('down');
});
