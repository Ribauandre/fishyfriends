import { PROFILE_PAGES, SECTIONS, pageFor, rememberPage, destinationFor, resetNavMemory } from './navSections';

const section = (key) => SECTIONS.find((candidate) => candidate.key === key);

beforeEach(() => resetNavMemory());

test('five tabs cover every page of the app', () => {
  expect(SECTIONS.map((candidate) => candidate.label)).toEqual(['Home', 'Compete', 'Plan', 'Water', 'Game']);
  const pages = SECTIONS.flatMap((candidate) => candidate.pages.map((page) => page.to));
  expect(pages.sort()).toEqual(['/anglers', '/fish-year', '/fishing-game', '/forecast', '/gauges', '/home', '/tournaments', '/trips', '/waypoints'].sort());
});

// Plan used to hold four pages: the two you plan a trip with, and the two you check before
// going anywhere. The second pair is its own tab now, and the roster, which had a tab to itself,
// sits with the boards it is read beside.
test('the forecast and the river gauges are Water, and the tab comes back to the one you were on', () => {
  expect(section('water').pages.map((page) => page.label)).toEqual(['Forecast', 'Gauges']);
  expect(section('plan').pages.map((page) => page.label)).toEqual(['Trips', 'Waypoints']);
  expect(destinationFor(section('water'), '/home')).toBe('/forecast');
  expect(pageFor('/gauges')).toMatchObject({ section: { key: 'water' }, page: { to: '/gauges' } });
  rememberPage('/gauges/01438500');
  expect(destinationFor(section('water'), '/home')).toBe('/gauges');
});

test('one place\'s forecast belongs to the forecast page', () => {
  expect(pageFor('/forecast')).toMatchObject({ section: { key: 'water' }, page: { to: '/forecast' } });
  expect(pageFor('/forecast/0b6f2c1e')).toMatchObject({ section: { key: 'water' }, page: { to: '/forecast' } });
  rememberPage('/forecast/0b6f2c1e');
  expect(destinationFor(section('water'), '/home')).toBe('/forecast');
  // From a place, the Water tab goes back up to the list.
  expect(destinationFor(section('water'), '/forecast/0b6f2c1e')).toBe('/forecast');
});

test('the crew\'s roster is a page of Compete, beside the boards', () => {
  expect(section('compete').pages.map((page) => page.label)).toEqual(['Fish Year', 'Tournaments', 'Crew']);
  expect(pageFor('/anglers')).toMatchObject({ section: { key: 'compete' }, page: { to: '/anglers', label: 'Crew' } });
  expect(section('crew')).toBeUndefined();
});

test('Profile is not in a tab, and has two pages of its own', () => {
  expect(pageFor('/profile')).toBeNull();
  expect(pageFor('/profile/account')).toBeNull();
  expect(PROFILE_PAGES.map((page) => page.to)).toEqual(['/profile', '/profile/account']);
});

test('a detail page belongs to the page above it', () => {
  expect(pageFor('/trips/abc')).toMatchObject({ section: { key: 'plan' }, page: { to: '/trips' } });
  expect(pageFor('/tournaments/t1')).toMatchObject({ section: { key: 'compete' }, page: { to: '/tournaments' } });
  expect(pageFor('/waypoints/m1')).toMatchObject({ section: { key: 'plan' }, page: { to: '/waypoints' } });
  expect(pageFor('/profile')).toBeNull();
  expect(pageFor('/tripsy')).toBeNull();
});

test('a tab opens the first page of its section until you have been somewhere else in it', () => {
  expect(destinationFor(section('plan'), '/home')).toBe('/trips');
  rememberPage('/waypoints/m1');
  expect(destinationFor(section('plan'), '/home')).toBe('/waypoints');
  rememberPage('/trips');
  expect(destinationFor(section('plan'), '/fish-year')).toBe('/trips');
});

test('tapping the tab you are in goes back up to that page', () => {
  rememberPage('/waypoints');
  expect(destinationFor(section('plan'), '/trips/abc')).toBe('/trips');
  expect(destinationFor(section('compete'), '/tournaments/t1')).toBe('/tournaments');
});
