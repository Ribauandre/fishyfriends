import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import SpotMap from './SpotMap';
import { formatSpot } from '../utils/catchSpots';

// A pin and a padlock, drawn: small marks beside a word, never the word's stand-in.
function PinIcon() {
  return <svg className="spot-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
    <path d="M8 1.2a4.6 4.6 0 0 0-4.6 4.6c0 3.3 4.6 8.9 4.6 8.9s4.6-5.6 4.6-8.9A4.6 4.6 0 0 0 8 1.2Zm0 6.5a1.9 1.9 0 1 1 0-3.8 1.9 1.9 0 0 1 0 3.8Z" fill="currentColor" />
  </svg>;
}
function LockIcon() {
  return <svg className="spot-icon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
    <path d="M11.5 6.6V5a3.5 3.5 0 0 0-7 0v1.6H3.4v7.6h9.2V6.6h-1.1ZM6.1 5a1.9 1.9 0 0 1 3.8 0v1.6H6.1V5Z" fill="currentColor" />
  </svg>;
}

// "Spot caught" on a catch: where its photo says it was taken (migration 0050). It is here
// at all only if whoever posted the catch left it on, and for anybody else only if they
// shared it — a private spot is not sent to anyone but its poster, so there is nothing for
// this to hide. The label opens the spot on a map; its poster can make it private, share it,
// or take it off there, which acts on that place wherever they have posted it (one fish is
// logged to every board it counts on). A rough spot (migration 0056) says so on the label and
// is drawn as a circle, not a pin. `onChange` gets the change for the page to apply to
// the rows it is showing (applySpotChange).
export default function SpotCaught({ spot, title, onChange, className = '' }) {
  const { user, setCatchSpotPrivate, removeCatchSpot } = useAuth() || {};
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // What the box was just set to, while that is on its way: it ticks under the thumb at once
  // instead of sitting unchanged until the database answers, and goes back if the answer is no.
  const [asked, setAsked] = useState(null);
  if (!spot) return null;
  const mine = Boolean(user?.id) && spot.user_id === user.id;
  const place = formatSpot(spot);
  const rough = Boolean(spot.is_rough);

  function close() { setOpen(false); setError(''); }

  async function act(run) {
    if (busy) return;
    setBusy(true); setError('');
    const result = await run();
    setBusy(false);
    setAsked(null);
    if (!result || result.error) { setError(result?.error?.message || 'That didn\'t go through. Try again.'); return; }
    if (result.change?.removed) setOpen(false);
    onChange?.(result.change);
  }

  return <>
    <button type="button" className={`spot-caught ${spot.is_private ? 'is-private' : ''} ${className}`.trim()} onClick={(event) => { event.stopPropagation(); setOpen(true); }} aria-haspopup="dialog">
      <span className="spot-caught-label"><PinIcon />Spot caught</span>{rough && <span className="spot-caught-rough">Rough</span>}{spot.is_private && <span className="spot-caught-private"><LockIcon />Private</span>}
    </button>
    {open && createPortal(<div className="catch-modal-backdrop spot-sheet-backdrop" role="presentation" onClick={(event) => { event.stopPropagation(); close(); }}>
      <div className="catch-modal spot-sheet" role="dialog" aria-modal="true" aria-label={`Spot caught: ${title}`} onClick={(event) => event.stopPropagation()}>
        <div className="section-heading">
          <div><span className="eyebrow">{rough ? 'SPOT CAUGHT, ROUGHLY' : 'SPOT CAUGHT'}</span><h2>{title}</h2></div>
          <button className="modal-close" type="button" onClick={close} aria-label="Close the spot">×</button>
        </div>
        <SpotMap spot={spot} canDrag label={`Map of where ${title} was caught`} />
        <p className="spot-place">{place}</p>
        <p className="spot-note">{rough
          ? (mine
            ? (spot.is_private ? 'Rough: your photo was taken somewhere in this circle. Only you can see it.' : 'Rough: your photo was taken somewhere in this circle. The crew sees the circle, not the spot.')
            : 'Somewhere in this circle: the area was shared, not the spot.')
          : (mine
            ? (spot.is_private ? 'Read off your photo. Only you can see this spot.' : 'Read off your photo. The crew can see this spot on your catch.')
            : 'Read off the photo: where it was taken.')}</p>
        {mine && <div className="spot-owner">
          <label className="log-catch-option">
            <input type="checkbox" checked={asked === null ? Boolean(spot.is_private) : asked} disabled={busy} onChange={(event) => { const next = event.target.checked; setAsked(next); act(() => setCatchSpotPrivate(spot, next)); }} />
            <span><strong>Keep this spot private</strong><em>Only you see it, on every catch you posted from here.</em></span>
          </label>
          <div className="form-actions">
            <button className="button button-quiet" type="button" disabled={busy} onClick={() => act(() => removeCatchSpot(spot))}>Take the spot off</button>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>}
      </div>
    </div>, document.body)}
  </>;
}
