import React, { useMemo, useState } from 'react';
import { clockAt, feetText, tideAt, tideHeading } from '../utils/tides';

// One day's tide at a salt-water place, drawn (Water > Forecast, a place's own page): the
// water from midnight to midnight on the place's clock, between NOAA's published turns
// (`tideAt`), on the week's own scale so a big tide around a new or full moon stands taller
// than a small one at the quarter. The stretch each side of half tide, where the water runs
// hardest, is drawn bright and the slack either side of a turn dim: shown, never rated on
// (the owner's call). Outside the fishing day (half an hour either side of the daylight) is
// shaded. The highs and lows are said in words beside it (the day's "Tides" line), so the
// drawing is for the eye; a finger or a pointer on it reads the water at that moment.

const HOUR = 60 * 60 * 1000;
const WIDTH = 288; // twelve to the hour
const HEIGHT = 56;
const TOP = 7;
const BOTTOM = 6;
const STEP = 10 * 60 * 1000;
// The middle third of the time between two turns: about two thirds of the water moves in it.
const RUNNING = [1 / 3, 2 / 3];

export default function TideCurve({ tides, start, offset = 0, span, light, now = Date.now() }) {
  const [at, setAt] = useState(null);
  const end = start + 24 * HOUR;
  const x = (t) => ((t - start) / (24 * HOUR)) * WIDTH;
  const y = (feet) => {
    const range = span && span.high > span.low ? span.high - span.low : 1;
    return TOP + (1 - (feet - (span ? span.low : 0)) / range) * (HEIGHT - TOP - BOTTOM);
  };

  const drawn = useMemo(() => {
    const points = [];
    for (let t = start; t <= end; t += STEP) {
      const feet = tideAt(tides, t);
      if (feet !== null) points.push([t, feet]);
    }
    // The stretches where the water runs hardest, between each pair of turns.
    const running = [];
    for (let index = 1; index < (tides || []).length; index += 1) {
      const from = tides[index - 1].t;
      const to = tides[index].t;
      const a = Math.max(start, from + (to - from) * RUNNING[0]);
      const b = Math.min(end, from + (to - from) * RUNNING[1]);
      if (b <= a) continue;
      const part = [];
      for (let t = a; t < b; t += STEP) part.push([t, tideAt(tides, t)]);
      part.push([b, tideAt(tides, b)]);
      running.push(part);
    }
    return { points, running };
  }, [tides, start, end]);

  if (drawn.points.length < 2) return null;
  const line = (points) => points.map(([t, feet], index) => `${index ? 'L' : 'M'}${x(t).toFixed(1)} ${y(feet).toFixed(1)}`).join(' ');
  const base = HEIGHT - 1;
  const area = `${line(drawn.points)} L${x(drawn.points[drawn.points.length - 1][0]).toFixed(1)} ${base} L${x(drawn.points[0][0]).toFixed(1)} ${base} Z`;
  const turns = (tides || []).filter((tide) => tide.t >= start && tide.t < end);
  const dark = light ? [[start, Math.max(start, Math.min(end, light.from))], [Math.min(end, Math.max(start, light.to)), end]].filter(([a, b]) => b > a) : [];
  const nowShown = now >= start && now < end;

  function point(event) {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const t = start + share * 24 * HOUR;
    const feet = tideAt(tides, t);
    setAt(feet === null ? null : { t, feet });
  }
  const readout = at && { left: `${Math.min(82, Math.max(18, (x(at.t) / WIDTH) * 100))}%`, text: `${clockAt(at.t, offset)} · ${feetText(at.feet)} · ${tideHeading(tides, at.t)}` };

  return <div className="tide-curve" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)}>
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true" focusable="false">
      {dark.map(([a, b]) => <rect key={a} className="tide-curve-night" x={x(a)} y="0" width={x(b) - x(a)} height={HEIGHT} />)}
      {[6, 12, 18].map((hour) => <line key={hour} className="tide-curve-hour" x1={hour * 12} x2={hour * 12} y1="0" y2={HEIGHT} />)}
      <path className="tide-curve-water" d={area} />
      <path className="tide-curve-line" d={line(drawn.points)} />
      {drawn.running.map((part) => <path key={part[0][0]} className="tide-curve-running" d={line(part)} />)}
      {nowShown && <line className="tide-curve-now" x1={x(now)} x2={x(now)} y1="0" y2={HEIGHT} />}
      {turns.map((tide) => <circle key={tide.t} className={tide.high ? 'tide-curve-turn is-high' : 'tide-curve-turn'} cx={x(tide.t)} cy={y(tide.feet)} r="3" />)}
      {at && <line className="tide-curve-at" x1={x(at.t)} x2={x(at.t)} y1="0" y2={HEIGHT} />}
    </svg>
    <span className="tide-curve-hours" aria-hidden="true"><span style={{ left: '25%' }}>6a</span><span style={{ left: '50%' }}>noon</span><span style={{ left: '75%' }}>6p</span></span>
    {readout && <span className="tide-curve-readout" style={{ left: readout.left }}>{readout.text}</span>}
  </div>;
}
