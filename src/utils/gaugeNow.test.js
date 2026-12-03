import { fetchGaugeRead } from './gaugeNow';
import { fetchMeasured, fetchNormals } from './riverGauges';

jest.mock('./riverGauges', () => ({ ...jest.requireActual('./riverGauges'), fetchMeasured: jest.fn(), fetchNormals: jest.fn() }));

const real = jest.requireActual('./riverGauges');
const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 3, 15);
const SITE = '01396500';
// Three days of flow coming down from 260 to 140, and a thermometer.
const record = () => ({
  flow: Array.from({ length: 73 }, (_, index) => ({ t: NOW - (72 - index) * HOUR, v: 260 - (120 * index) / 72 })),
  temp: Array.from({ length: 73 }, (_, index) => ({ t: NOW - (72 - index) * HOUR, v: 48 })),
});
const today = real.localDay(NOW);

beforeEach(() => {
  window.localStorage.clear();
  fetchMeasured.mockResolvedValue(new Map([[SITE, record()]]));
  fetchNormals.mockResolvedValue(new Map([[SITE, { [real.dayOfYear(today)]: [60, 90, 130, 190, 280] }]]));
});

test('reads one gauge the way the gauges page reads its list: the level against normal, which way it is going, the water', async () => {
  const read = await fetchGaugeRead(SITE, { now: NOW });
  expect(read.flow.v).toBeCloseTo(140);
  expect(read.temp.v).toBe(48);
  expect(read.level).toBe('normal');
  expect(read.trend.direction).toBe('dropping');
  // The last three days of flow and temperature, in one question, and flow's normals for today.
  expect(fetchMeasured).toHaveBeenCalledWith([SITE], [real.METRICS.flow, real.METRICS.temp], NOW - real.RECENT_HOURS * HOUR, NOW, expect.objectContaining({ now: NOW }));
  expect(fetchNormals).toHaveBeenCalledWith([SITE], real.METRICS.flow, today, today, expect.objectContaining({ storage: window.localStorage }));
});

test('without normals the river is still read, just not rated', async () => {
  fetchNormals.mockRejectedValue(new Error('down'));
  const read = await fetchGaugeRead(SITE, { now: NOW });
  expect(read.flow.v).toBeCloseTo(140);
  expect(read.level).toBeNull();
});

test('a gauge with nothing to say reads as not reporting', async () => {
  fetchMeasured.mockResolvedValue(new Map());
  const read = await fetchGaugeRead(SITE, { now: NOW });
  expect(read.flow).toBeNull();
});

test('a reading that can\'t be had at all is the caller\'s to handle', async () => {
  fetchMeasured.mockRejectedValue(new Error('down'));
  await expect(fetchGaugeRead(SITE, { now: NOW })).rejects.toThrow('down');
});
