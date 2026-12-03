import React from 'react';
import { render, screen } from '@testing-library/react';
import SpotMap from './SpotMap';

const spot = { lat: 40.4612, lng: -73.9977 };

test('one pin, on the same two layers as the waypoint maps', () => {
  const { container } = render(<SpotMap spot={spot} />);
  expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(1);
  const layers = [...container.querySelectorAll('.leaflet-layer')];
  expect(layers).toHaveLength(2);
  // (The base layer is the one darkened for the site; the seamarks keep their colours.)
  expect(layers[0]).toHaveClass('waypoint-base-tiles');
  expect(layers[1]).not.toHaveClass('waypoint-base-tiles');
  const tiles = [...container.querySelectorAll('.leaflet-tile')].map((tile) => tile.src);
  expect(tiles.some((src) => src.startsWith('https://tile.openstreetmap.org/'))).toBe(true);
  // Every tile comes from one of the two hosts the page's Content-Security-Policy allows.
  expect(tiles.every((src) => /^https:\/\/(tile\.openstreetmap\.org|tiles\.openseamap\.org)\//.test(src))).toBe(true);
});

test('credits the maps it is drawn from, without the library\'s name in front', () => {
  const { container } = render(<SpotMap spot={spot} />);
  const credit = container.querySelector('.leaflet-control-attribution');
  expect(credit).toHaveTextContent(/OpenStreetMap/);
  expect(credit).toHaveTextContent(/OpenSeaMap/);
  expect(credit).not.toHaveTextContent(/Leaflet/);
});

test('stays put unless it is told it may be dragged: in the form it sits in a scrolling sheet', () => {
  const still = render(<SpotMap spot={spot} />);
  expect(still.getByTestId('spot-map')).not.toHaveClass('leaflet-grab');
  still.unmount();
  const loose = render(<SpotMap spot={spot} canDrag />);
  expect(loose.getByTestId('spot-map')).toHaveClass('leaflet-grab');
});

test('is named for what it shows', () => {
  render(<SpotMap spot={spot} label="Map of where Kev's Fluke was caught" />);
  expect(screen.getByRole('group', { name: "Map of where Kev's Fluke was caught" })).toBeInTheDocument();
});

test('with nothing to show it draws no map, and does not throw', () => {
  for (const nothing of [null, undefined, {}, { lat: 'north', lng: 'west' }]) {
    const { container, unmount } = render(<SpotMap spot={nothing} />);
    expect(container.querySelector('.leaflet-container')).toBeNull();
    expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(0);
    unmount();
  }
});

test('a different spot is a different map', () => {
  const { container, rerender } = render(<SpotMap spot={spot} />);
  rerender(<SpotMap spot={{ lat: 41.0712, lng: -71.8571 }} />);
  expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(1);
  expect(container.querySelectorAll('.leaflet-container')).toHaveLength(1);
});

test('a rough spot is a circle a mile around, with no pin to say where inside it', () => {
  const { container } = render(<SpotMap spot={{ lat: 40.46, lng: -74, is_rough: true }} />);
  expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(0);
  expect(container.querySelectorAll('path.spot-map-rough')).toHaveLength(1);
});
