import React from 'react';
import { render as renderBare, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import FishingConditions, { forgetConditions } from './FishingConditions';
import { useAuth } from '../context/AuthContext';
import { fetchForecast } from '../utils/fishingForecast';
import { localTime, makeForecast } from '../test-utils/forecastFixture';

jest.mock('../context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../utils/fishingForecast', () => ({ ...jest.requireActual('../utils/fishingForecast'), fetchForecast: jest.fn() }));

// (The line is a link to the forecast page, so it is drawn inside a router.)
const render = (ui) => renderBare(<MemoryRouter>{ui}</MemoryRouter>);

function mockFetchSequence(...responses) {
  const fn = jest.fn();
  responses.forEach((response) => fn.mockResolvedValueOnce(response));
  global.fetch = fn;
  return fn;
}

beforeEach(() => {
  window.localStorage.clear();
  forgetConditions();
});

afterEach(() => {
  delete global.fetch;
  jest.restoreAllMocks();
});

test('renders nothing when the profile has no home water', () => {
  useAuth.mockReturnValue({ profile: { home_water: '' } });
  const { container } = render(<FishingConditions />);
  expect(container).toBeEmptyDOMElement();
});

test('renders nothing when the home water cannot be geocoded', async () => {
  useAuth.mockReturnValue({ profile: { home_water: 'the pond behind my house' } });
  mockFetchSequence({ ok: true, json: async () => ({ results: [] }) });
  const { container } = render(<FishingConditions />);
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
  expect(container).toBeEmptyDOMElement();
});

test('shows conditions once geocoding and the forecast both resolve', async () => {
  useAuth.mockReturnValue({ profile: { home_water: 'Raritan Bay' } });
  mockFetchSequence(
    { ok: true, json: async () => ({ results: [{ latitude: 40.47, longitude: -74.27, name: 'Raritan Bay', admin1: 'New Jersey' }] }) },
    { ok: true, json: async () => ({ current: { temperature_2m: 61.8, wind_speed_10m: 17.9, wind_direction_10m: 0, cloud_cover: 100, weather_code: 3 } }) },
  );
  render(<FishingConditions />);
  // One line — where, how warm, the sky, the wind — and the whole of it is the way to the week's forecast.
  const line = await screen.findByRole('link', { name: /the week ahead/i });
  expect(line).toHaveAttribute('href', '/forecast');
  expect(line).toHaveTextContent('RIGHT NOW · RARITAN BAY');
  expect(line).toHaveTextContent('62°F · Overcast · wind N 18 mph');
  // The moon and the cloud cover are the forecast page's to say.
  expect(line).not.toHaveTextContent(/moon|cloud/i);
});

test('caches a successful geocode so a second mount does not re-geocode', async () => {
  useAuth.mockReturnValue({ profile: { home_water: 'Raritan Bay' } });
  const fetchMock = mockFetchSequence(
    { ok: true, json: async () => ({ results: [{ latitude: 40.47, longitude: -74.27, name: 'Raritan Bay', admin1: 'New Jersey' }] }) },
    { ok: true, json: async () => ({ current: { temperature_2m: 61.8, wind_speed_10m: 17.9, wind_direction_10m: 0, cloud_cover: 100, weather_code: 3 } }) },
  );
  const { unmount } = render(<FishingConditions />);
  await screen.findByText(/62°F/);
  unmount();

  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ current: { temperature_2m: 70, wind_speed_10m: 5, wind_direction_10m: 0, cloud_cover: 10, weather_code: 0 } }) });
  render(<FishingConditions />);
  expect(await screen.findByText(/70°F/)).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(fetchMock.mock.calls[2][0]).toMatch(/api\.open-meteo\.com\/v1\/forecast/);
});

// A home water that is one of the club's fishing places: Home doesn't guess where "Raritan Bay"
// is, it reads that place's own forecast and says whether today is worth it there.
describe('a home water on the club\'s list of places', () => {
  const places = [
    { id: 'p1', name: 'Sandy Hook', kind: 'surf', lat: 40.45, lng: -73.985 },
    { id: 'p2', name: 'Raritan Bay', kind: 'bay', lat: 40.48, lng: -74.15 },
  ];
  const START = '2026-12-03';
  const member = (homeWater, more = {}) => useAuth.mockReturnValue({ profile: { home_water: homeWater }, listFishingPlaces: jest.fn().mockResolvedValue(places), ...more });
  const forecastOf = (days) => ({ byPlace: new Map([['p2', makeForecast(days, { start: START, sea: true })]]), at: 0, seaFailed: false });

  test('says how today looks there, in the forecast page\'s words, and opens that place', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(localTime(START, 6));
    member('raritan bay');
    fetchForecast.mockResolvedValue(forecastOf([{ am: {}, pm: { wind: 22, gust: 30 } }, {}]));
    global.fetch = jest.fn();
    render(<FishingConditions />);
    const line = await screen.findByRole('link', { name: /its week/i });
    expect(line).toHaveAttribute('href', '/forecast/p2');
    expect(line).toHaveTextContent('TODAY · RARITAN BAY');
    expect(line).toHaveTextContent(/Good in the morning: .+\. \w[\w ]+ after midday: .*wind/);
    // Its own pin and its own forecast: the geocoder is never asked where the name might be.
    expect(fetchForecast).toHaveBeenCalledWith([places[1]], expect.any(Object));
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('after dark it is tomorrow\'s day that is read', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(localTime(START, 21));
    member('Raritan Bay');
    fetchForecast.mockResolvedValue(forecastOf([{}, {}, {}]));
    render(<FishingConditions />);
    const line = await screen.findByRole('link', { name: /its week/i });
    expect(line).toHaveTextContent('TOMORROW · RARITAN BAY');
    expect(line).toHaveTextContent(/^.*Good all day: /);
  });

  test('the answer is kept for the visit: coming back to Home doesn\'t ask again', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(localTime(START, 6));
    member('Raritan Bay');
    fetchForecast.mockResolvedValue(forecastOf([{}, {}]));
    const first = render(<FishingConditions />);
    await screen.findByRole('link', { name: /its week/i });
    first.unmount();
    render(<FishingConditions />);
    await screen.findByRole('link', { name: /its week/i });
    expect(fetchForecast).toHaveBeenCalledTimes(1);
    // An hour on, it is asked again.
    Date.now.mockReturnValue(localTime(START, 7.5));
    render(<FishingConditions />);
    await waitFor(() => expect(fetchForecast).toHaveBeenCalledTimes(2));
  });

  test('a forecast that can\'t be read falls back to right now at the place\'s own pin, still opening the place', async () => {
    member('Raritan Bay');
    fetchForecast.mockRejectedValue(new Error('down'));
    const fetchMock = mockFetchSequence({ ok: true, json: async () => ({ current: { temperature_2m: 44.2, wind_speed_10m: 9.1, wind_direction_10m: 315, cloud_cover: 20, weather_code: 1 } }) });
    render(<FishingConditions />);
    const line = await screen.findByRole('link', { name: /the week ahead/i });
    expect(line).toHaveAttribute('href', '/forecast/p2');
    expect(line).toHaveTextContent('RIGHT NOW · RARITAN BAY');
    expect(line).toHaveTextContent('44°F · Mostly clear · wind NW 9 mph');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/latitude=40\.48&longitude=-74\.15/);
  });

  test('a home water that isn\'t on the list is looked up as before', async () => {
    member('Barnegat Bay');
    mockFetchSequence(
      { ok: true, json: async () => ({ results: [{ latitude: 39.9, longitude: -74.1, name: 'Barnegat Bay', admin1: 'New Jersey' }] }) },
      { ok: true, json: async () => ({ current: { temperature_2m: 50, wind_speed_10m: 5, wind_direction_10m: 90, cloud_cover: 0, weather_code: 0 } }) },
    );
    render(<FishingConditions />);
    const line = await screen.findByRole('link', { name: /the week ahead/i });
    expect(line).toHaveAttribute('href', '/forecast');
    expect(line).toHaveTextContent('RIGHT NOW · BARNEGAT BAY');
    expect(fetchForecast).not.toHaveBeenCalled();
  });
});
