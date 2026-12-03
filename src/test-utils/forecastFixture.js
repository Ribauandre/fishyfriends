// A made-up forecast for tests, in the shape utils/fishingForecast.js hands the page: one
// place's `{ offset, days, hours }`, every hour of every day written out.
//
// `days` is one entry a day. An entry is the numbers every hour of that day carries
// ({ wind, gust, dir, rain, chance, code, temp, waves, period, sea }: anything left out is a
// mild, dry, calm hour), or `{ am, pm }` for a morning and an afternoon that differ (the
// afternoon starts at noon), or `{ hours: (hour) => numbers }` for a day drawn by the hour.
// `rain` is inches in EACH hour. The first entry is the day `start` names, at a place
// `offset` seconds from UTC whose sun rises at `sunrise` and sets at `sunset` (local hours).
export const CALM = { wind: 6, gust: 12, dir: 270, rain: 0, chance: 0, code: 1, temp: 50 };

export function makeForecast(days, { start = '2026-12-03', offset = -18000, sunrise = 7, sunset = 16.5, sea = false } = {}) {
  const [year, month, date] = start.split('-').map(Number);
  const pad = (value) => String(value).padStart(2, '0');
  const at = (index, hour) => Date.UTC(year, month - 1, date + index, 0, Math.round(hour * 60)) - offset * 1000;
  const label = (index) => { const day = new Date(Date.UTC(year, month - 1, date + index)); return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`; };
  const hours = [];
  days.forEach((entry, index) => {
    for (let hour = 0; hour < 24; hour += 1) {
      const given = entry.hours ? entry.hours(hour) : (entry.am || entry.pm ? (hour < 12 ? entry.am : entry.pm) : entry);
      hours.push({ t: at(index, hour), ...CALM, ...(sea ? { waves: 1, period: 7, sea: 52 } : {}), ...(given || {}) });
    }
  });
  return { offset, hasSea: sea, hours, days: days.map((entry, index) => ({ day: label(index), sunrise: at(index, sunrise), sunset: at(index, sunset) })) };
}

// The instant of a local hour on a day of a forecast made above ("2026-12-03", 9 → 9 AM there).
export function localTime(day, hour, offset = -18000) {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date, 0, Math.round(hour * 60)) - offset * 1000;
}
