import React from 'react';

// A day's rain, hour by hour (Water > Forecast, a place's own page): twenty-four bars from
// midnight to midnight on the place's clock, as tall as the hour is wet (drizzle, light,
// moderate, heavy: `strengthOf` in utils/rainTimes.js), snow in white, thunder in coral, the night shaded and
// 6, noon and 6 marked — the same width and hours as the tide curve under it, so the two read
// together. Drawn only on a day with rain; the words beside it say the same spells, so the
// drawing is for the eye (`aria-hidden`).

const WIDTH = 288; // twelve to the hour, like the tide curve
const HEIGHT = 30;
const HOUR = 60 * 60 * 1000;
const SHARE = [0, 0.28, 0.5, 0.75, 1];

export default function RainHours({ rain, start, light, now = Date.now() }) {
  if (!rain || !rain.hours?.length) return null;
  const x = (t) => ((t - start) / (24 * HOUR)) * WIDTH;
  const end = start + 24 * HOUR;
  const dark = light ? [[start, Math.max(start, Math.min(end, light.from))], [Math.min(end, Math.max(start, light.to)), end]].filter(([a, b]) => b > a) : [];
  const nowShown = now >= start && now < end;
  return <div className="rain-hours">
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true" focusable="false">
      {dark.map(([a, b]) => <rect key={a} className="rain-hours-night" x={x(a)} y="0" width={x(b) - x(a)} height={HEIGHT} />)}
      <line className="rain-hours-base" x1="0" x2={WIDTH} y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} />
      {[6, 12, 18].map((hour) => <line key={hour} className="rain-hours-hour" x1={hour * 12} x2={hour * 12} y1="0" y2={HEIGHT} />)}
      {rain.hours.map((hour) => {
        if (!hour.strength) return null;
        const tall = Math.max(3, SHARE[hour.strength] * (HEIGHT - 2));
        return <rect key={hour.from} className={`rain-hours-bar${hour.thunder ? ' is-thunder' : (hour.snow ? ' is-snow' : '')}${hour.past ? ' is-past' : ''}`} x={x(hour.from) + 1} y={HEIGHT - 1 - tall} width={WIDTH / 24 - 2} height={tall} rx="1" />;
      })}
      {nowShown && <line className="rain-hours-now" x1={x(now)} x2={x(now)} y1="0" y2={HEIGHT} />}
    </svg>
    <span className="tide-curve-hours" aria-hidden="true"><span style={{ left: '25%' }}>6a</span><span style={{ left: '50%' }}>noon</span><span style={{ left: '75%' }}>6p</span></span>
  </div>;
}

// The drop the list puts over a day with rain: filled for rain, an outline for a shower. A
// day of snow gets a snowflake instead: bold for snow, thin for flurries.
export function RainDrop({ mark, snow = false, size = 11 }) {
  if (!mark) return null;
  if (snow) return <svg className={`rain-drop is-snow is-${mark}`} viewBox="0 0 12 12" width={size} height={size} aria-hidden="true" focusable="false">
    <path d="M6 1v10M1.7 3.5l8.6 5M1.7 8.5l8.6-5M4.6 1.6L6 3l1.4-1.4M4.6 10.4L6 9l1.4 1.4" />
  </svg>;
  return <svg className={`rain-drop is-${mark}`} viewBox="0 0 10 12" width={size * (10 / 12)} height={size} aria-hidden="true" focusable="false">
    <path d="M5 1C5 1 1.5 5.4 1.5 7.8A3.5 3.5 0 0 0 8.5 7.8C8.5 5.4 5 1 5 1Z" />
  </svg>;
}
