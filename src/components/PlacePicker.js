import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { addMapLayers } from './WaypointLeafletMap';

// Where a fishing place is, for the forecast page's "Add a place": a map to tap. A place
// search only knows towns and parks — not Round Valley Reservoir, not Manasquan Inlet — so
// the pin is put down by hand, on the water. `value` is the pin ({ lat, lng } or null),
// `onPick` gets a tap, `around` is the club's other places (the map opens on them, so the
// member starts over their own water rather than over Kansas), and `goTo` moves the map to
// a town that was searched for ({ lat, lng }; a new object each time it should move).
//
// The same two layers as every map in the app (addMapLayers; both hosts are in the page's
// Content-Security-Policy), and like them a thin wrapper round a Leaflet instance that owns
// its own DOM node.
//
// Nothing on it is animated. The form it sits in closes the moment a place is added, and a
// map taken away in the middle of a zoom or a glide to a town finishes that animation on
// panes that are gone ("Cannot read properties of undefined (reading '_leaflet_pos')": the
// browser check caught it, Jest's jsdom never would). Moving at once is also the site's way.
const WIDE = { center: [39.5, -98.35], zoom: 4 };

export default function PlacePicker({ value = null, onPick, around = [], goTo = null, label = 'Map: tap the water where the place is' }) {
  const node = useRef(null);
  const map = useRef(null);
  const pin = useRef(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const aroundRef = useRef(around);

  useEffect(() => {
    if (!node.current || map.current) return undefined;
    const made = L.map(node.current, { center: WIDE.center, zoom: WIDE.zoom, zoomControl: true, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, inertia: false });
    addMapLayers(made);
    made.attributionControl.setPrefix(false);
    const spots = (aroundRef.current || []).filter((place) => Number.isFinite(Number(place?.lat)) && Number.isFinite(Number(place?.lng))).map((place) => [Number(place.lat), Number(place.lng)]);
    if (spots.length === 1) made.setView(spots[0], 9);
    else if (spots.length > 1) made.fitBounds(L.latLngBounds(spots), { padding: [30, 30], maxZoom: 10, animate: false });
    made.on('click', (event) => onPickRef.current?.({ lat: event.latlng.lat, lng: event.latlng.lng }));
    made.getContainer().style.cursor = 'crosshair';
    map.current = made;
    // It is opened inside a section that has just been laid out: measured again once it has settled.
    const settle = setTimeout(() => made.invalidateSize(), 350);
    return () => { clearTimeout(settle); made.remove(); map.current = null; pin.current = null; };
  }, []);

  const lat = value ? Number(value.lat) : null;
  const lng = value ? Number(value.lng) : null;
  useEffect(() => {
    const made = map.current;
    if (!made) return;
    if (pin.current) { pin.current.remove(); pin.current = null; }
    if (lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)) pin.current = L.marker([lat, lng], { interactive: false, keyboard: false }).addTo(made);
  }, [lat, lng]);

  useEffect(() => {
    const made = map.current;
    if (made && goTo && Number.isFinite(Number(goTo.lat)) && Number.isFinite(Number(goTo.lng))) made.setView([Number(goTo.lat), Number(goTo.lng)], 11, { animate: false });
  }, [goTo]);

  return <div className="place-picker" ref={node} role="group" aria-label={label} data-testid="place-picker" />;
}
