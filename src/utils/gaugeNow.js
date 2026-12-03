import { METRICS, RECENT_HOURS, dayOfYear, fetchMeasured, fetchNormals, localDay } from './riverGauges';
import { readGauge } from './riverRead';

// One gauge, read the way the gauges page reads its whole list (Water > Gauges): its last three
// days of flow and water temperature and flow's normals for today, turned into the same read
// (`readGauge`: level against normal, which way it is going, the water's temperature). For a
// river's forecast page, which is rated on the rain and wants to say what the river itself is
// doing. The normals are an addition: without them the river is still read, just not rated.
const HOUR = 60 * 60 * 1000;
const EVERY = 15 * 60 * 1000;
const storage = () => { try { return window.localStorage; } catch (problem) { return undefined; } };

export async function fetchGaugeRead(siteNo, { now = Date.now(), ...options } = {}) {
  const today = localDay(now);
  const [measured, normals] = await Promise.all([
    fetchMeasured([siteNo], [METRICS.flow, METRICS.temp], now - RECENT_HOURS * HOUR, now, { ...options, now, every: EVERY }),
    fetchNormals([siteNo], METRICS.flow, today, today, { ...options, now, storage: storage() }).catch(() => new Map()),
  ]);
  return readGauge({ record: measured.get(siteNo), normalsForDay: normals.get(siteNo)?.[dayOfYear(today)], now });
}
