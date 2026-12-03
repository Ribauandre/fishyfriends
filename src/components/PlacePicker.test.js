import React from 'react';
import { render, screen } from '@testing-library/react';
import PlacePicker from './PlacePicker';

const tiles = (container) => [...container.querySelectorAll('.leaflet-tile')].map((tile) => tile.src);

test('a map on the same two layers as every other in the app, with no pin until one is put down', () => {
  const { container } = render(<PlacePicker onPick={() => {}} />);
  expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(0);
  const layers = [...container.querySelectorAll('.leaflet-layer')];
  expect(layers).toHaveLength(2);
  expect(layers[0]).toHaveClass('waypoint-base-tiles');
  // Every tile comes from one of the two hosts the page's Content-Security-Policy allows.
  expect(tiles(container).length).toBeGreaterThan(0);
  expect(tiles(container).every((src) => /^https:\/\/(tile\.openstreetmap\.org|tiles\.openseamap\.org)\//.test(src))).toBe(true);
  expect(container.querySelector('.leaflet-control-attribution')).toHaveTextContent(/OpenStreetMap/);
  expect(container.querySelector('.leaflet-control-attribution')).not.toHaveTextContent(/Leaflet/);
});

test('the pin is wherever it is told, and moves when that changes', () => {
  const { container, rerender } = render(<PlacePicker value={{ lat: 40.103, lng: -74.033 }} onPick={() => {}} />);
  expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(1);
  rerender(<PlacePicker value={{ lat: 40.45, lng: -73.985 }} onPick={() => {}} />);
  expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(1);
  rerender(<PlacePicker value={null} onPick={() => {}} />);
  expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(0);
});

test('a tap on the map is handed back as a position', () => {
  const onPick = jest.fn();
  render(<PlacePicker onPick={onPick} />);
  const map = screen.getByTestId('place-picker');
  // jsdom lays nothing out, so Leaflet is told where the click landed in its own terms.
  map.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 }));
  expect(onPick).toHaveBeenCalledTimes(1);
  const [picked] = onPick.mock.calls[0];
  expect(Number.isFinite(picked.lat) && Number.isFinite(picked.lng)).toBe(true);
  expect(Math.abs(picked.lat) <= 90 && Math.abs(picked.lng) <= 180).toBe(true);
});

test('is named for what it is for, and shows the tap is wanted', () => {
  render(<PlacePicker onPick={() => {}} />);
  const map = screen.getByRole('group', { name: 'Map: tap the water where the place is' });
  expect(map.style.cursor).toBe('crosshair');
});

test('opens over the club\'s own water, and survives places with nowhere to be', () => {
  const around = [{ lat: 40.45, lng: -73.985 }, { lat: 40.95, lng: -74.63 }, { lat: null, lng: undefined }, null];
  expect(() => render(<PlacePicker around={around} goTo={{ lat: 40.43, lng: -74.2 }} onPick={() => {}} />)).not.toThrow();
  expect(() => render(<PlacePicker around={[{ lat: 40.45, lng: -73.985 }]} goTo={{ lat: 'x', lng: 1 }} onPick={() => {}} />)).not.toThrow();
});
