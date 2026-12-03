import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import TripCatches from './TripCatches';
import { useAuth } from '../context/AuthContext';

jest.mock('../context/AuthContext', () => ({ useAuth: jest.fn() }));

// Spot caught on a trip's catches (components/SpotCaught.js). The rest of this section — the
// recap, logging, deleting — is covered with the trip's page (TripDetail.test.js).
const trip = { id: 'trip-1', name: 'Montauk run', starts_on: '2020-01-01', ends_on: '2999-01-01' };
const place = { lat: 41.0712, lng: -71.8571 };
const catches = () => [
  { id: 'c1', trip_id: 'trip-1', user_id: 'me', angler_name: 'Andre', species: 'Bluefish', length_in: 24, caught_at: '2026-07-11', photo_url: '', spot: { id: 's1', user_id: 'me', ...place, is_private: false } },
  { id: 'c2', trip_id: 'trip-1', user_id: 'me', angler_name: 'Andre', species: 'Fluke', length_in: 20, caught_at: '2026-07-11', photo_url: '', spot: { id: 's2', user_id: 'me', ...place, is_private: false } },
  { id: 'c3', trip_id: 'trip-1', user_id: 'kev', angler_name: 'Kevin', species: 'Sea Robin', length_in: null, caught_at: '2026-07-11', photo_url: '', spot: { id: 's3', user_id: 'kev', lat: 41.05, lng: -71.9, is_private: false } },
  { id: 'c4', trip_id: 'trip-1', user_id: 'kev', angler_name: 'Kevin', species: 'Porgy', length_in: 12, caught_at: '2026-07-12', photo_url: '' },
];

function makeAuth(overrides = {}) {
  return {
    user: { id: 'me' },
    listTripCatches: jest.fn().mockResolvedValue(catches()),
    deleteTripCatch: jest.fn().mockResolvedValue({ error: null }),
    setCatchSpotPrivate: jest.fn(async (spot, isPrivate) => ({ error: null, change: { userId: 'me', lat: spot.lat, lng: spot.lng, isPrivate } })),
    removeCatchSpot: jest.fn(async (spot) => ({ error: null, change: { userId: 'me', lat: spot.lat, lng: spot.lng, removed: true } })),
    ...overrides,
  };
}
const cardOf = (text) => screen.getByText(text).closest('li');
const labelOn = (text) => cardOf(text).querySelector('.spot-caught');
const renderCatches = () => render(<MemoryRouter><TripCatches trip={trip} canLog={false} isCreator={false} /></MemoryRouter>);

test('a trip catch with a spot wears the label; one without has none', async () => {
  useAuth.mockReturnValue(makeAuth());
  renderCatches();
  await screen.findByText('Bluefish · 24"');
  expect(labelOn('Bluefish · 24"')).toHaveTextContent(/^Spot caught$/);
  expect(labelOn('Sea Robin')).toBeInTheDocument();
  expect(labelOn('Porgy · 12"')).toBeNull();
});

test('the label opens the spot, and somebody else\'s is only to look at', async () => {
  useAuth.mockReturnValue(makeAuth());
  renderCatches();
  await screen.findByText('Sea Robin');
  await userEvent.click(labelOn('Sea Robin'));
  const dialog = screen.getByRole('dialog', { name: "Spot caught: Kevin's Sea Robin" });
  expect(dialog).toHaveTextContent('41.05000° N, 71.90000° W');
  expect(dialog.querySelector('input[type="checkbox"]')).toBeNull();
});

test('keeping my spot private marks both of my catches from that place, and not Kevin\'s', async () => {
  const auth = makeAuth();
  useAuth.mockReturnValue(auth);
  renderCatches();
  await screen.findByText('Bluefish · 24"');
  await userEvent.click(labelOn('Bluefish · 24"'));
  await userEvent.click(screen.getByRole('checkbox', { name: /keep this spot private/i }));

  expect(auth.setCatchSpotPrivate).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), true);
  await waitFor(() => expect(labelOn('Bluefish · 24"')).toHaveTextContent(/private/i));
  expect(labelOn('Fluke · 20"')).toHaveTextContent(/private/i);
  expect(labelOn('Sea Robin')).not.toHaveTextContent(/private/i);
});

test('taking it off removes the label and leaves the catch', async () => {
  useAuth.mockReturnValue(makeAuth());
  renderCatches();
  await screen.findByText('Fluke · 20"');
  await userEvent.click(labelOn('Fluke · 20"'));
  await userEvent.click(screen.getByRole('button', { name: /take the spot off/i }));
  await waitFor(() => expect(labelOn('Fluke · 20"')).toBeNull());
  expect(labelOn('Bluefish · 24"')).toBeNull();
  expect(cardOf('Fluke · 20"')).toBeInTheDocument();
  expect(labelOn('Sea Robin')).toBeInTheDocument();
});

test('a trip catch logged with its weather wears that too, with a spot or without one', async () => {
  const weather = { id: 'w1', user_id: 'kev', day: '2026-01-11', hour: 9, tempF: 38.2, highF: 41, lowF: 30, windMph: 12, gustMph: 20, windDir: 315, cloudPct: 100, code: 3, rainIn: 0, pressureHpa: 1021.4, pressureChange: 1.6 };
  const rows = catches();
  rows[2] = { ...rows[2], weather };
  rows[3] = { ...rows[3], weather: { ...weather, id: 'w2' } };
  useAuth.mockReturnValue(makeAuth({ listTripCatches: jest.fn().mockResolvedValue(rows) }));
  renderCatches();
  await screen.findByText('Sea Robin');
  const weatherOn = (text) => cardOf(text).querySelector('.catch-weather');
  expect(weatherOn('Sea Robin')).toHaveTextContent(/^38°F · Overcast$/);
  expect(labelOn('Sea Robin')).toBeInTheDocument();
  expect(weatherOn('Porgy · 12"')).toHaveTextContent(/^38°F · Overcast$/);
  expect(labelOn('Porgy · 12"')).toBeNull();
  expect(weatherOn('Bluefish · 24"')).toBeNull();
  await userEvent.click(weatherOn('Porgy · 12"'));
  expect(screen.getByRole('dialog', { name: "Weather: Kevin's Porgy" })).toHaveTextContent('NW 12 mph, gusts 20');
});
