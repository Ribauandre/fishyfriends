import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import MoonIcon from './MoonIcon';
import { hourText, weatherFacts, weatherLine, weatherWhen } from '../utils/catchWeather';

// A cloud, drawn: a small mark beside the words, never their stand-in.
function SkyIcon() {
  return <svg className="spot-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
    <path d="M4.4 12.6a3 3 0 0 1-.5-5.96 4.2 4.2 0 0 1 8.07.94 2.55 2.55 0 0 1-.42 5.02H4.4Z" fill="currentColor" />
  </svg>;
}

const longDate = (day) => { const [year, month, date] = String(day).split('-').map(Number); return new Date(year, month - 1, date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); };
// The first instant of that day on this reader's own clock (the catch's is near enough the
// same: the record holds no place to work its clock out from).
const startOf = (day) => { const [year, month, date] = String(day).split('-').map(Number); return new Date(year, month - 1, date).getTime(); };

// The weather a catch was caught in (migration 0052): looked up when it was logged, for where
// and when its photo was taken, and kept beside it. It is here only if the catch has a photo
// that said where, and its poster left the weather on. The label says the air and the sky;
// it opens the rest — wind, rain, the barometer and which way it was going, and that day's
// moon, which is worked out here and not kept. It holds no place, so everybody in the club
// sees it whatever was decided about the spot.
export default function CatchWeather({ weather, title, className = '' }) {
  const [open, setOpen] = useState(false);
  const [moon, setMoon] = useState(null);
  const day = weather?.day || '';
  // The moon's tables are fetched when a sheet is first opened, not with every page of catches.
  useEffect(() => {
    if (!open || !day) return undefined;
    let live = true;
    import('../utils/moonPhases').then((phases) => { if (live) setMoon(phases.moonOfDay(startOf(day))); }).catch(() => {});
    return () => { live = false; };
  }, [open, day]);
  const label = weather ? weatherLine(weather, { short: true }) : '';
  if (!label) return null;
  const when = weatherWhen(weather);

  return <>
    <button type="button" className={`catch-weather ${className}`.trim()} onClick={(event) => { event.stopPropagation(); setOpen(true); }} aria-haspopup="dialog" aria-label={`Weather ${when}: ${label}`}>
      <span className="catch-weather-label"><SkyIcon />{label}</span>
    </button>
    {open && createPortal(<div className="catch-modal-backdrop spot-sheet-backdrop" role="presentation" onClick={(event) => { event.stopPropagation(); setOpen(false); }}>
      <div className="catch-modal spot-sheet weather-sheet" role="dialog" aria-modal="true" aria-label={`Weather: ${title}`} onClick={(event) => event.stopPropagation()}>
        <div className="section-heading">
          <div><span className="eyebrow">WEATHER {when.toUpperCase()}</span><h2>{title}</h2></div>
          <button className="modal-close" type="button" onClick={() => setOpen(false)} aria-label="Close the weather">×</button>
        </div>
        <p className="spot-note">{longDate(weather.day)}{weather.hour !== null ? `, about ${hourText(weather.hour)}` : ''}. Looked up when the catch was logged, for where its photo was taken.</p>
        <dl className="weather-facts">
          {weatherFacts(weather).map((fact) => <div key={fact.name}><dt>{fact.name}</dt><dd>{fact.value}</dd></div>)}
          {moon && <div><dt>Moon</dt><dd><MoonIcon moon={moon} size={13} /> {moon.name}</dd></div>}
        </dl>
        <p className="weather-credit"><a className="forecast-credit" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather data by Open-Meteo.com</a></p>
      </div>
    </div>, document.body)}
  </>;
}
