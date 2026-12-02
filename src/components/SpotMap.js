import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { addMapLayers } from './WaypointLeafletMap';

// Close enough to recognise the cove or the stretch of river; the buttons go out from there.
const SPOT_ZOOM = 14;

// One pin on a small map: where a catch's photo says it was taken (components/SpotCaught.js,
// and the Log a catch form, which shows it to the poster before anything is posted). The
// same tiles as the waypoint maps. The pin stays in the middle: zooming is about it, and
// the map is only dragged where `canDrag` says — in the form it sits in a long scrolling
// sheet, and a map that swallowed every swipe that started on it would trap a thumb there.
export default function SpotMap({ spot, canDrag = false, label = 'Map of the spot' }) {
  const containerRef = useRef(null);
  const lat = Number(spot?.lat);
  const lng = Number(spot?.lng);

  useEffect(() => {
    if (!containerRef.current || !Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
    const map = L.map(containerRef.current, {
      center: [lat, lng], zoom: SPOT_ZOOM, dragging: canDrag,
      scrollWheelZoom: canDrag ? 'center' : false, touchZoom: 'center', doubleClickZoom: 'center', boxZoom: false, keyboard: false,
    });
    addMapLayers(map);
    // (The credits the tiles ask for, without the library's own name in front: on a map this
    // small that is the difference between one line and three.)
    map.attributionControl.setPrefix(false);
    L.marker([lat, lng], { interactive: false, keyboard: false, alt: '' }).addTo(map);
    // The sheet it sits in pops in at a scale: measured then, the map would be a size it isn't.
    const settle = setTimeout(() => map.invalidateSize(), 350);
    return () => { clearTimeout(settle); map.remove(); };
  }, [lat, lng, canDrag]);

  return <div className="spot-map" ref={containerRef} role="group" aria-label={label} data-testid="spot-map" />;
}
