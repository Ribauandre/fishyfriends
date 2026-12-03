import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { addMapLayers } from './WaypointLeafletMap';
import { cleanSpot } from '../utils/catchSpots';

// Somewhere to start when there is nothing better: the whole of the lower 48, the waypoint
// maps' own opening view.
const ANYWHERE = { lat: 39.5, lng: -98.35, zoom: 4 };

// Placing a catch's spot by hand, for a photo that doesn't say where it was taken (an iPhone
// keeps the date on a photo picked in a web page but takes the location off, whatever the
// picker was told). A sheet over the form with a map that can be dragged — the form's own
// map can't be, it sits in a scrolling sheet — and a pin that stays in the middle: the map is
// moved under it, which is what a thumb can do on a phone (a tap-to-drop pin lands under the
// thumb, where nobody can see it). "Use this spot" hands back the middle of the map.
// `start` is { lat, lng, zoom }: the spot already placed, the member's home water, or the
// club's first fishing place.
// `note` replaces the line over the map (the form says where the map was opened).
export default function SpotPicker({ start, note, onPick, onClose }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const from = start && cleanSpot(start.lat, start.lng) ? start : ANYWHERE;

  useEffect(() => {
    if (!containerRef.current) return undefined;
    const map = L.map(containerRef.current, { center: [Number(from.lat), Number(from.lng)], zoom: from.zoom || 13, boxZoom: false, keyboard: true });
    addMapLayers(map);
    map.attributionControl.setPrefix(false);
    mapRef.current = map;
    // (The sheet pops in at a scale: measured then, the map would be a size it isn't.)
    const settle = setTimeout(() => map.invalidateSize(), 350);
    return () => { clearTimeout(settle); map.remove(); mapRef.current = null; };
    // Where it starts is read once: a map that jumped back while being moved would be no use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function use() {
    const centre = mapRef.current?.getCenter();
    const spot = centre ? cleanSpot(centre.lat, centre.lng) : null;
    if (spot) onPick(spot);
  }

  return createPortal(<div className="catch-modal-backdrop spot-sheet-backdrop" role="presentation" onClick={(event) => { event.stopPropagation(); onClose(); }}>
    <div className="catch-modal spot-sheet spot-picker" role="dialog" aria-modal="true" aria-label="Place the spot caught" onClick={(event) => event.stopPropagation()}>
      <div className="section-heading">
        <div><span className="eyebrow">SPOT CAUGHT</span><h2>Where was it?</h2></div>
        <button className="modal-close" type="button" onClick={onClose} aria-label="Close without placing the spot">×</button>
      </div>
      <p className="spot-note">{note || 'Move the map until the pin sits where you caught it.'}</p>
      <div className="spot-picker-frame">
        <div className="spot-map spot-picker-map" ref={containerRef} role="group" aria-label="Map to place the spot on" data-testid="spot-picker-map" />
        <span className="spot-picker-pin" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="34" height="34" focusable="false"><path d="M8 1.2a4.6 4.6 0 0 0-4.6 4.6c0 3.3 4.6 8.9 4.6 8.9s4.6-5.6 4.6-8.9A4.6 4.6 0 0 0 8 1.2Zm0 6.5a1.9 1.9 0 1 1 0-3.8 1.9 1.9 0 0 1 0 3.8Z" fill="currentColor" /></svg>
        </span>
      </div>
      <div className="form-actions">
        <button className="button" type="button" onClick={use}>Use this spot</button>
        <button className="button button-quiet" type="button" onClick={onClose}>Cancel</button>
      </div>
    </div>
  </div>, document.body);
}
