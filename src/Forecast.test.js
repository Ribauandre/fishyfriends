import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Forecast, { forgetForecast } from './Forecast';
import { useAuth } from './context/AuthContext';
import { fetchForecast, searchTowns } from './utils/fishingForecast';
import { localTime, makeForecast } from './test-utils/forecastFixture';

jest.mock('./context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('./utils/fishingForecast', () => ({
  ...jest.requireActual('./utils/fishingForecast'),
  fetchForecast: jest.fn(),
  searchTowns: jest.fn(),
}));
// The map is Leaflet's own business (components/PlacePicker.test.js): here it is a button to tap.
jest.mock('./components/PlacePicker', () => function PlacePicker({ value, onPick, goTo, around }) {
  return <div data-testid="picker" data-pin={value ? `${value.lat},${value.lng}` : ''} data-goto={goTo ? `${goTo.lat},${goTo.lng}` : ''} data-around={around.length}>
    <button type="button" onClick={() => onPick({ lat: 40.10349, lng: -74.03266 })}>tap the map</button>
  </div>;
});

const START = '2026-12-03'; // a Thursday
const NOW = localTime(START, 6);
const clock = () => NOW;
// A breeze that is fair in a boat and still good on foot; a dry gale that is a day at home for everybody.
const calm = {}; const breezy = { wind: 14, gust: 22 }; const blowing = { wind: 34, gust: 44 };

const PLACES = [
  { id: 'hook', name: 'Sandy Hook', kind: 'surf', lat: 40.45, lng: -73.985, position: 1, added_by: null, added_by_name: '' },
  { id: 'bay', name: 'Raritan Bay', kind: 'bay', lat: 40.48, lng: -74.15, position: 2, added_by: null, added_by_name: '' },
  { id: 'lake', name: 'Round Valley Reservoir', kind: 'lake', lat: 40.62, lng: -74.84, position: 5, added_by: null, added_by_name: '' },
  { id: 'river', name: 'South Branch Raritan', kind: 'river', lat: 40.696, lng: -74.872, position: 7, added_by: 'kev', added_by_name: 'Kev' },
];
// Thursday breezy, Friday calm, Saturday a blow, then four quiet days: Friday is everybody's day.
const WEEK = [breezy, calm, blowing, calm, calm, calm, calm, calm];
const weeks = (places, byId = {}) => new Map(places.map((place) => [place.id, makeForecast(byId[place.id] || WEEK, { start: START, sea: ['surf', 'ocean', 'bay'].includes(place.kind) })]));
const answerWith = (byId) => (places, { now }) => Promise.resolve({ byPlace: weeks(places, byId), at: now, seaFailed: false });

function makeBaseAuth(overrides = {}) {
  return {
    user: { id: 'me' }, isAdmin: false,
    listFishingPlaces: jest.fn(async () => PLACES),
    addFishingPlace: jest.fn(async (fields) => ({ error: null, place: { id: 'new', position: 1000, added_by: 'me', added_by_name: 'Robin', ...fields, lat: Math.round(fields.lat * 1000) / 1000, lng: Math.round(fields.lng * 1000) / 1000 } })),
    removeFishingPlace: jest.fn(async () => ({ error: null })),
    listCrewCatches: jest.fn(async () => []),
    ...overrides,
  };
}

// Where the app is, and the browser's own Back.
let whereabouts;
function Browser() {
  whereabouts = useLocation();
  return null;
}
function renderAt(path = '/forecast', auth = makeBaseAuth()) {
  useAuth.mockReturnValue(auth);
  const view = render(<MemoryRouter initialEntries={[path]}>
    <Browser />
    <Routes><Route path="/forecast/:placeId?" element={<Forecast clock={clock} />} /><Route path="/gauges" element={<p>the gauges</p>} /></Routes>
  </MemoryRouter>);
  return { ...view, auth };
}
const rowOf = (name) => screen.getAllByRole('link').find((link) => link.classList.contains('forecast-row') && within(link).queryByText(name));
const summary = () => document.querySelector('.gauge-summary').textContent;
const settled = () => waitFor(() => expect(summary()).toMatch(/looks best|No standout|A week to|nothing for these|isn't answering|No places/));

beforeEach(() => {
  forgetForecast();
  fetchForecast.mockReset().mockImplementation(answerWith({}));
  searchTowns.mockReset().mockResolvedValue([]);
  window.scrollTo = jest.fn();
});

describe('the list: which day to go, across the club\'s places', () => {
  test('the answer comes first, in a sentence', async () => {
    renderAt();
    expect(summary()).toBe('Pulling the club\'s places...');
    await settled();
    expect(summary()).toBe('Tomorrow looks best: good at all 4 places, with light wind and no rain to speak of. Sunday, Monday, Tuesday and Wednesday are as good. Saturday is the one to skip: wind.');
    expect(fetchForecast).toHaveBeenCalledTimes(1);
    expect(fetchForecast.mock.calls[0][0].map((place) => place.id)).toEqual(['hook', 'bay', 'lake', 'river']);
  });

  test('a row a place, in the club\'s order: its name, its kind of water, its best day', async () => {
    renderAt();
    await settled();
    const rows = within(screen.getByRole('list', { name: 'Places' })).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('.forecast-row-name strong').textContent)).toEqual(['Sandy Hook', 'Raritan Bay', 'Round Valley Reservoir', 'South Branch Raritan']);
    expect(rows.map((row) => row.querySelector('.forecast-row-name span').textContent)).toEqual(['Surf', 'Bay', 'Lake', 'River']);
    expect(rows.map((row) => row.querySelector('.forecast-row-best strong').textContent)).toEqual(['Tomorrow', 'Tomorrow', 'Tomorrow', 'Tomorrow']);
    // Seven days a row, the best one marked.
    for (const row of rows) {
      expect(row.querySelectorAll('.forecast-cell')).toHaveLength(7);
      expect(row.querySelectorAll('.forecast-cell.is-best')).toHaveLength(1);
    }
  });

  test('a day is a bar whose height is its verdict, and a cross for a day to stay home; four days off is drawn in outline', async () => {
    renderAt();
    await settled();
    const marks = [...rowOf('Raritan Bay').querySelectorAll('.day-mark')].map((mark) => mark.className.replace('day-mark ', ''));
    expect(marks).toEqual(['is-fair', 'is-good', 'is-no', 'is-good', 'is-good is-early', 'is-good is-early', 'is-good is-early']);
    expect(rowOf('Raritan Bay').querySelector('.day-mark.is-no svg')).not.toBeNull();
    // On foot, the same breeze is a good day.
    expect(rowOf('Sandy Hook').querySelector('.day-mark').className).toBe('day-mark is-good');
  });

  test('the bars are for the eye: a row is read out in words', async () => {
    renderAt();
    await settled();
    expect(rowOf('Raritan Bay')).toHaveAccessibleName('Raritan Bay, bay. Best day Tomorrow, good all day. Today fair, Tomorrow good, Saturday stay home, Sunday good, Monday good, Tuesday good, Wednesday good.');
    expect(rowOf('Raritan Bay').querySelector('.forecast-row-week')).toHaveAttribute('aria-hidden', 'true');
    expect(document.querySelector('.forecast-key')).toHaveAttribute('aria-hidden', 'true');
  });

  test('the days are named over the rows, from the places\' own today', async () => {
    renderAt();
    await settled();
    const head = document.querySelector('.forecast-list-head');
    expect([...head.querySelectorAll('.forecast-cell')].map((cell) => cell.textContent)).toEqual(['Thu3', 'Fri4', 'Sat5', 'Sun6', 'Mon7', 'Tue8', 'Wed9']);
  });

  test('what is usually around this month is said under the answer, and what the crew has been catching', async () => {
    const auth = makeBaseAuth({ listCrewCatches: jest.fn(async () => [
      { userId: 'a', species: 'Striped Bass', day: '2026-11-28', source: 'fish_year' }, { userId: 'a', species: 'Striped Bass', day: '2026-11-28', source: 'best' },
      { userId: 'b', species: 'Striped Bass', day: '2026-12-01', source: 'fish_year' }, { userId: 'b', species: 'Yellow Perch', day: '2026-11-14', source: 'fish_year' },
    ]) });
    renderAt('/forecast', auth);
    await settled();
    expect(document.querySelector('.forecast-season').textContent).toBe('Usually around in December: Striped Bass in the salt; Chain Pickerel, Yellow Perch and Trout in fresh water.');
    await waitFor(() => expect(document.querySelector('.forecast-crew').textContent).toBe('The crew\'s last 30 days: Striped Bass ×2, Yellow Perch ×1.'));
    // Thirty days back from today, asked once.
    expect(auth.listCrewCatches).toHaveBeenCalledTimes(1);
    expect(auth.listCrewCatches).toHaveBeenCalledWith('2026-11-03');
  });

  test('a crew log that can\'t be read costs its line and nothing else', async () => {
    renderAt('/forecast', makeBaseAuth({ listCrewCatches: jest.fn(async () => { throw new Error('nope'); }) }));
    await settled();
    expect(summary()).toMatch(/Tomorrow looks best/);
    expect(document.querySelector('.forecast-crew')).toBeNull();
  });

  test('says when it was read, and Refresh reads it again', async () => {
    renderAt();
    await settled();
    expect(screen.getByText(/^Read at \d+:\d\d/)).toBeInTheDocument();
    // Open-Meteo's name and a link stand beside its numbers, not only inside the sources.
    const credit = screen.getByRole('link', { name: 'Weather data by Open-Meteo.com' });
    expect(credit).toHaveAttribute('href', 'https://open-meteo.com/');
    expect(credit).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(fetchForecast).toHaveBeenCalledTimes(2));
  });
});

describe('salt water or fresh', () => {
  test('a club with both can ask about either, and the answer is that water\'s', async () => {
    fetchForecast.mockImplementation(answerWith({ lake: [calm, breezy, calm], river: [calm, breezy, calm] }));
    renderAt();
    await settled();
    const filter = screen.getByRole('group', { name: 'Which water' });
    expect(within(filter).getAllByRole('button').map((button) => button.textContent)).toEqual(['All 4', 'Salt water 2', 'Fresh water 2']);
    fireEvent.click(within(filter).getByRole('button', { name: /fresh water/i }));
    expect(within(screen.getByRole('list', { name: 'Places' })).getAllByRole('listitem')).toHaveLength(2);
    expect(summary()).toMatch(/^Today looks best: good at both places/);
    expect(document.querySelector('.forecast-season').textContent).toBe('Usually around in December: Chain Pickerel, Yellow Perch and Trout in fresh water.');
    fireEvent.click(within(filter).getByRole('button', { name: /salt water/i }));
    expect(summary()).toMatch(/^Tomorrow looks best: good at both places/);
    expect(document.querySelector('.forecast-season').textContent).toBe('Usually around in December: Striped Bass in the salt.');
    fireEvent.click(within(filter).getByRole('button', { name: /all/i }));
    expect(within(screen.getByRole('list', { name: 'Places' })).getAllByRole('listitem')).toHaveLength(4);
  });

  test('a club with one kind of water is not offered the choice', async () => {
    renderAt('/forecast', makeBaseAuth({ listFishingPlaces: jest.fn(async () => PLACES.slice(2)) }));
    await settled();
    expect(screen.queryByRole('group', { name: 'Which water' })).toBeNull();
    expect(summary()).toMatch(/good at both places/);
  });

  test('one place is named instead of counted', async () => {
    renderAt('/forecast', makeBaseAuth({ listFishingPlaces: jest.fn(async () => PLACES.slice(0, 1)) }));
    await settled();
    // (Today is good too, on foot; tomorrow is the calmer of them.)
    expect(summary()).toMatch(/^Tomorrow looks best: good at Sandy Hook, with light wind/);
  });
});

describe('when there is nothing to show', () => {
  test('no places yet: says so, asks nothing, and offers the way to add one', async () => {
    renderAt('/forecast', makeBaseAuth({ listFishingPlaces: jest.fn(async () => []) }));
    await settled();
    expect(summary()).toBe('No places on the club\'s list yet. Add the first one below.');
    expect(fetchForecast).not.toHaveBeenCalled();
    expect(screen.queryByRole('list', { name: 'Places' })).toBeNull();
    expect(screen.getByRole('button', { name: /add a place/i })).toBeInTheDocument();
  });

  test('a forecast that can\'t be read says why, keeps the places, and can be tried again', async () => {
    fetchForecast.mockRejectedValueOnce(new Error('Couldn\'t reach the forecast. Check your connection and try again.'));
    renderAt();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Couldn\'t reach the forecast. Check your connection and try again.'));
    expect(summary()).toBe('The forecast isn\'t answering right now.');
    expect(within(screen.getByRole('list', { name: 'Places' })).getAllByRole('listitem')).toHaveLength(4);
    expect(rowOf('Sandy Hook')).toHaveAccessibleName('Sandy Hook, surf. No forecast for this place.');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(summary()).toMatch(/Tomorrow looks best/));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('if only the waves can\'t be read, the page says the surf is rated on wind and rain alone', async () => {
    fetchForecast.mockImplementation((places, { now }) => Promise.resolve({ byPlace: weeks(places), at: now, seaFailed: true }));
    renderAt();
    await settled();
    expect(screen.getByRole('alert')).toHaveTextContent(/wave forecast couldn't be read just now/);
    expect(summary()).toMatch(/looks best/);
  });

  test('a place the forecast has nothing for keeps its row, and the rest are answered for', async () => {
    fetchForecast.mockImplementation((places, { now }) => { const byPlace = weeks(places); byPlace.delete('lake'); return Promise.resolve({ byPlace, at: now, seaFailed: false }); });
    renderAt();
    await settled();
    expect(summary()).toMatch(/good at all 3 places/);
    expect(rowOf('Round Valley Reservoir')).toHaveAccessibleName('Round Valley Reservoir, lake. No forecast for this place.');
  });
});

describe('a place\'s own page', () => {
  async function open(name, auth) {
    const view = renderAt('/forecast', auth);
    await settled();
    fireEvent.click(rowOf(name));
    await screen.findByRole('heading', { level: 1, name });
    return view;
  }

  test('opens from its row, at the top, with its name focused, and asks the forecast nothing more', async () => {
    await open('Raritan Bay');
    expect(whereabouts.pathname).toBe('/forecast/bay');
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    expect(screen.getByRole('heading', { level: 1, name: 'Raritan Bay' })).toHaveFocus();
    expect(fetchForecast).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^Bays, inlets and back waters\. Water 52°F\. Read at/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Weather data by Open-Meteo.com' })).toHaveAttribute('href', 'https://open-meteo.com/');
  });

  test('the best day, and why', async () => {
    await open('Raritan Bay');
    const read = screen.getByRole('region', { name: 'The best day' });
    expect(within(read).getByRole('heading', { level: 2 })).toHaveTextContent('Best day: Tomorrow');
    expect(read).toHaveTextContent('Good all day: light wind and dry.');
    expect(read).toHaveTextContent('Rated for a small boat or a kayak. From the bank you can fish through more wind than this allows.');
  });

  test('the week a day to a line: the verdict, what holds it there, the numbers', async () => {
    fetchForecast.mockImplementation(answerWith({ bay: [{ am: {}, pm: { wind: 21, gust: 30, dir: 180 } }, calm, blowing, calm, calm, calm, calm] }));
    await open('Raritan Bay');
    const days = within(screen.getByRole('region', { name: 'The week, day by day' })).getAllByRole('listitem');
    expect(days).toHaveLength(7);
    expect(days[0]).toHaveTextContent('Today');
    expect(days[0]).toHaveTextContent('Good in the morning');
    expect(days[0]).toHaveTextContent('Poor after midday: wind S 21 mph gusting to 30.');
    expect(days[1]).toHaveTextContent('TomorrowFri 4');
    expect(days[1]).toHaveClass('is-best');
    expect(days[1].querySelector('.forecast-day-facts').textContent).toBe('Wind W 6 mph · Dry · 50°F');
    expect(days[2]).toHaveTextContent('Stay home all day');
    expect(days[2].querySelector('.forecast-day-why').textContent).toBe('Wind W 34 mph gusting to 44.');
    expect(days[4]).toHaveTextContent('Good all day · early look');
    expect(days[3]).not.toHaveTextContent('early look');
  });

  test('a beach has its waves, and the Weather Service\'s own forecast a tap away', async () => {
    await open('Sandy Hook');
    const days = within(screen.getByRole('region', { name: 'The week, day by day' })).getAllByRole('listitem');
    expect(days[1].querySelector('.forecast-day-facts').textContent).toBe('Wind W 6 mph · Waves 1 ft at 7 s · Dry · 50°F');
    const out = screen.getByRole('link', { name: /Weather Service's forecast for this spot/ });
    expect(out).toHaveAttribute('href', 'https://forecast.weather.gov/MapClick.php?lat=40.45&lon=-73.985');
    expect(out).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('region', { name: 'The best day' })).not.toHaveTextContent(/small boat/);
  });

  test('a river says it is rated on the rain, and sends its reader to the gauges', async () => {
    await open('South Branch Raritan');
    const read = screen.getByRole('region', { name: 'The best day' });
    expect(read).toHaveTextContent('Rated on the rain, which is all a forecast knows of a river.');
    expect(within(read).getByRole('link', { name: 'The gauges' })).toHaveAttribute('href', '/gauges');
    expect(screen.queryByRole('link', { name: /Weather Service/ })).toBeNull();
  });

  test('the fish usually around, each with its art, where to look, and what the crew has logged', async () => {
    const auth = makeBaseAuth({ listCrewCatches: jest.fn(async () => [{ userId: 'a', species: 'Striped Bass', day: '2026-11-28', source: 'fish_year' }, { userId: 'b', species: 'Striped Bass', day: '2026-12-01', source: 'trip' }]) });
    await open('Sandy Hook', auth);
    const around = screen.getByRole('region', { name: 'Fish usually around' });
    expect(within(around).getByRole('heading')).toHaveTextContent('Usually around in December');
    const fish = within(around).getAllByRole('listitem');
    expect(fish).toHaveLength(1);
    expect(fish[0]).toHaveTextContent('Striped Bass');
    expect(fish[0]).toHaveTextContent('Back bays, rivers and inlets from March; along the beaches on the fall run, into December.');
    await waitFor(() => expect(fish[0]).toHaveTextContent('The crew logged 2 in the last 30 days.'));
    expect(fish[0].querySelector('img')).not.toBeNull();
    expect(around).toHaveTextContent('When they are around, not when they may be kept: check the state\'s seasons and limits.');
  });

  test('a place outside the calendar\'s waters is told there is no calendar for it', async () => {
    const far = [{ ...PLACES[0], id: 'keys', name: 'Islamorada', lat: 24.92, lng: -80.63 }];
    renderAt('/forecast/keys', makeBaseAuth({ listFishingPlaces: jest.fn(async () => far) }));
    await screen.findByRole('heading', { level: 1, name: 'Islamorada' });
    expect(screen.getByRole('region', { name: 'Fish usually around' })).toHaveTextContent('The calendar is for New Jersey and the waters beside it.');
  });

  test('"All places" steps back to the list it was opened from, which is where it was left and asks nothing', async () => {
    window.scrollY = 480;
    await open('Round Valley Reservoir');
    fireEvent.click(screen.getAllByRole('link', { name: '← All places' })[0]);
    await waitFor(() => expect(whereabouts.pathname).toBe('/forecast'));
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 480);
    expect(rowOf('Round Valley Reservoir')).toHaveFocus();
    expect(fetchForecast).toHaveBeenCalledTimes(1);
    window.scrollY = 0;
  });

  test('opened by its address it reads the forecast itself, and "All places" is an ordinary link', async () => {
    renderAt('/forecast/lake');
    await screen.findByRole('heading', { level: 1, name: 'Round Valley Reservoir' });
    await waitFor(() => expect(screen.getByRole('region', { name: 'The best day' })).toHaveTextContent('Best day: Tomorrow'));
    expect(fetchForecast).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByRole('link', { name: '← All places' })[0]);
    await waitFor(() => expect(whereabouts.pathname).toBe('/forecast'));
    expect(screen.getByRole('heading', { level: 1, name: 'When to fish' })).toBeInTheDocument();
  });

  test('an address for a place that isn\'t on the list says so', async () => {
    renderAt('/forecast/gone');
    expect(await screen.findByRole('heading', { level: 1, name: 'Not on the list' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← All places' })).toHaveAttribute('href', '/forecast');
  });

  test('a week with no day worth going says so rather than naming a best of a bad lot', async () => {
    fetchForecast.mockImplementation(answerWith({ bay: [blowing, blowing, blowing] }));
    await open('Raritan Bay');
    expect(within(screen.getByRole('region', { name: 'The best day' })).getByRole('heading', { level: 2 })).toHaveTextContent('No good day this week');
  });
});

describe('adding a place', () => {
  async function openForm(auth) {
    const view = renderAt('/forecast', auth);
    await settled();
    fireEvent.click(screen.getByRole('button', { name: /add a place/i }));
    return view;
  }
  const form = () => screen.getByRole('region', { name: 'Add a place' });

  test('a name, a kind of water and a pin: each is asked for by name before anything is sent', async () => {
    const { auth } = await openForm();
    const submit = within(form()).getByRole('button', { name: /add to the club's list/i });
    fireEvent.click(submit);
    expect(within(form()).getByRole('alert')).toHaveTextContent('Give the place a name.');
    fireEvent.change(within(form()).getByLabelText('What to call it'), { target: { value: 'Manasquan Inlet' } });
    fireEvent.click(submit);
    expect(within(form()).getByRole('alert')).toHaveTextContent('Say what kind of water it is.');
    fireEvent.click(within(form()).getByRole('radio', { name: /^Surf/ }));
    fireEvent.click(submit);
    expect(within(form()).getByRole('alert')).toHaveTextContent('Put the pin on the map where the place is.');
    expect(auth.addFishingPlace).not.toHaveBeenCalled();
    expect(within(form()).getByLabelText('What to call it')).toHaveAttribute('maxLength', '80');
  });

  test('the five kinds of water are offered with what each means', async () => {
    await openForm();
    expect(within(form()).getAllByRole('radio').map((radio) => radio.closest('label').textContent)).toEqual([
      'SurfA beach or a jetty facing the ocean', 'OceanBy boat, outside the inlet', 'BayBays, inlets and back waters', 'LakeLakes, ponds and reservoirs', 'RiverRivers and streams',
    ]);
  });

  test('a tap on the map puts the pin down; the place goes onto the list and the forecast is read for it', async () => {
    const { auth } = await openForm();
    expect(screen.getByTestId('picker')).toHaveAttribute('data-around', '4'); // the map opens over the club's own water
    fireEvent.change(within(form()).getByLabelText('What to call it'), { target: { value: 'Manasquan Inlet' } });
    fireEvent.click(within(form()).getByRole('radio', { name: /^Surf/ }));
    expect(form()).toHaveTextContent('No pin yet.');
    fireEvent.click(screen.getByRole('button', { name: 'tap the map' }));
    expect(form()).toHaveTextContent('Pin at 40.103° N, 74.033° W. Tap again to move it.');
    fireEvent.click(within(form()).getByRole('button', { name: /add to the club's list/i }));
    await waitFor(() => expect(auth.addFishingPlace).toHaveBeenCalledWith({ name: 'Manasquan Inlet', kind: 'surf', lat: 40.10349, lng: -74.03266 }));
    await waitFor(() => expect(rowOf('Manasquan Inlet')).toBeTruthy());
    expect(screen.queryByRole('region', { name: 'Add a place' })).toBeNull();
    await waitFor(() => expect(fetchForecast).toHaveBeenCalledTimes(2));
    expect(fetchForecast.mock.calls[1][0].map((place) => place.id)).toEqual(['hook', 'bay', 'lake', 'river', 'new']);
    await waitFor(() => expect(summary()).toMatch(/good at all 5 places/));
  });

  test('a town or a ZIP code moves the map there and drops the pin, for somebody who can\'t tap a map', async () => {
    searchTowns.mockResolvedValue([{ id: '1', name: 'Keyport', region: 'New Jersey, US', lat: 40.433, lng: -74.2 }, { id: '2', name: 'Keyport', region: 'Washington, US', lat: 47.702, lng: -122.621 }]);
    await openForm();
    fireEvent.change(within(form()).getByLabelText('Town or ZIP'), { target: { value: 'Keyport' } });
    fireEvent.click(within(form()).getByRole('button', { name: 'Find' }));
    const found = await within(form()).findByRole('list', { name: 'Towns found' });
    expect(searchTowns).toHaveBeenCalledWith('Keyport');
    fireEvent.click(within(found).getByRole('button', { name: 'Keyport, New Jersey, US' }));
    expect(screen.getByTestId('picker')).toHaveAttribute('data-goto', '40.433,-74.2');
    expect(screen.getByTestId('picker')).toHaveAttribute('data-pin', '40.433,-74.2');
    expect(within(form()).queryByRole('list', { name: 'Towns found' })).toBeNull();
  });

  test('a search that finds nothing, or can\'t be made, says so', async () => {
    await openForm();
    fireEvent.change(within(form()).getByLabelText('Town or ZIP'), { target: { value: 'zzzz' } });
    fireEvent.click(within(form()).getByRole('button', { name: 'Find' }));
    expect(await within(form()).findByText('Nothing by that name. Try the nearest town.')).toBeInTheDocument();
    searchTowns.mockRejectedValueOnce(new Error('Couldn\'t reach the forecast. Check your connection and try again.'));
    fireEvent.click(within(form()).getByRole('button', { name: 'Find' }));
    expect(await within(form()).findByRole('alert')).toHaveTextContent('Couldn\'t reach the forecast.');
  });

  test('what the database refuses is said in the form, and the form stays as it was', async () => {
    const { auth } = await openForm(makeBaseAuth({ addFishingPlace: jest.fn(async () => ({ error: new Error('That place is already on the club\'s list.') })) }));
    fireEvent.change(within(form()).getByLabelText('What to call it'), { target: { value: 'Sandy Hook' } });
    fireEvent.click(within(form()).getByRole('radio', { name: /^Surf/ }));
    fireEvent.click(screen.getByRole('button', { name: 'tap the map' }));
    fireEvent.click(within(form()).getByRole('button', { name: /add to the club's list/i }));
    expect(await within(form()).findByRole('alert')).toHaveTextContent('That place is already on the club\'s list.');
    expect(auth.addFishingPlace).toHaveBeenCalledTimes(1);
    expect(within(form()).getByLabelText('What to call it')).toHaveValue('Sandy Hook');
    expect(fetchForecast).toHaveBeenCalledTimes(1);
  });

  test('closing the form throws away what was typed', async () => {
    await openForm();
    fireEvent.change(within(form()).getByLabelText('What to call it'), { target: { value: 'Half a name' } });
    fireEvent.click(within(form()).getByRole('button', { name: 'Never mind' }));
    fireEvent.click(screen.getByRole('button', { name: /add a place/i }));
    expect(within(form()).getByLabelText('What to call it')).toHaveValue('');
  });
});

describe('removing a place', () => {
  test('whoever added a place can remove it, after being asked; the page goes back to the list without it', async () => {
    const auth = makeBaseAuth({ user: { id: 'kev' } });
    renderAt('/forecast', auth);
    await settled();
    fireEvent.click(rowOf('South Branch Raritan'));
    await screen.findByRole('heading', { level: 1, name: 'South Branch Raritan' });
    expect(screen.getByText('Added by Kev')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(auth.removeFishingPlace).not.toHaveBeenCalled();
    expect(screen.getByText(/Remove it for the whole club\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));
    await waitFor(() => expect(auth.removeFishingPlace).toHaveBeenCalledWith('river'));
    await waitFor(() => expect(whereabouts.pathname).toBe('/forecast'));
    expect(rowOf('South Branch Raritan')).toBeUndefined();
    expect(within(screen.getByRole('list', { name: 'Places' })).getAllByRole('listitem')).toHaveLength(3);
  });

  test('nobody else is offered it, but the admin is, for any place', async () => {
    const first = renderAt('/forecast/river');
    await screen.findByRole('heading', { level: 1, name: 'South Branch Raritan' });
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    first.unmount();
    renderAt('/forecast/hook', makeBaseAuth({ isAdmin: true }));
    await screen.findByRole('heading', { level: 1, name: 'Sandy Hook' });
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });

  test('a removal the database refuses is said beside the button, and the place stays', async () => {
    const auth = makeBaseAuth({ isAdmin: true, removeFishingPlace: jest.fn(async () => ({ error: new Error('Only whoever added a place, or the admin, can remove it.') })) });
    renderAt('/forecast/hook', auth);
    await screen.findByRole('heading', { level: 1, name: 'Sandy Hook' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only whoever added a place, or the admin, can remove it.');
    expect(whereabouts.pathname).toBe('/forecast/hook');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });
});

describe('how often it asks', () => {
  test('coming back to the page inside the hour asks nothing; after an hour it reads again by itself', async () => {
    const first = renderAt();
    await settled();
    first.unmount();
    renderAt();
    await settled();
    expect(fetchForecast).toHaveBeenCalledTimes(1);
  });

  test('a page left open reads the forecast again once it is an hour old', async () => {
    jest.useFakeTimers();
    try {
      let now = NOW;
      useAuth.mockReturnValue(makeBaseAuth());
      const tick = () => now;
      render(<MemoryRouter initialEntries={['/forecast']}><Routes><Route path="/forecast/:placeId?" element={<Forecast clock={tick} />} /></Routes></MemoryRouter>);
      await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
      expect(fetchForecast).toHaveBeenCalledTimes(1);
      now += 59 * 60 * 1000;
      await act(async () => { jest.advanceTimersByTime(60 * 1000); await Promise.resolve(); });
      expect(fetchForecast).toHaveBeenCalledTimes(1);
      now += 2 * 60 * 1000;
      await act(async () => { jest.advanceTimersByTime(60 * 1000); await Promise.resolve(); await Promise.resolve(); });
      expect(fetchForecast).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('where it comes from', () => {
  test('a row under the list opens to the two things read from Open-Meteo and the rules worked out on the page, with their own numbers', async () => {
    renderAt();
    await settled();
    const sources = screen.getByRole('region', { name: 'How this is worked out' });
    expect(sources).toHaveTextContent('Weather data by Open-Meteo.com · a new forecast after an hour');
    fireEvent.click(within(sources).getByRole('button', { name: /how this is worked out/i }));
    expect(within(sources).getByRole('link', { name: 'Open-Meteo: Weather Forecast API' })).toHaveAttribute('href', 'https://open-meteo.com/en/docs');
    expect(within(sources).getByRole('link', { name: 'Open-Meteo: Marine Weather API' })).toHaveAttribute('href', 'https://open-meteo.com/en/docs/marine-weather-api');
    expect(sources).toHaveTextContent('an average of 13 mph is fair (whitecaps fairly frequent), 19 poor (many of them), 25 stay home');
    expect(sources).toHaveTextContent('By boat: 3 ft fair, 4 poor, 5 stay home');
    expect(sources).toHaveTextContent('From the beach: 3 ft fair, 5 poor');
    expect(sources).toHaveTextContent('0.5 in in a day is taken as enough to bring a stream up and colour it, 1 in as enough to put it out for the day, 2 in as flood water');
    expect(within(sources).getByRole('link', { name: 'National Weather Service: marine criteria' })).toHaveAttribute('href', 'https://www.weather.gov/phi/criteria-marine');
    expect(within(sources).getByRole('link', { name: /On The Water/ })).toBeInTheDocument();
    expect(sources).toHaveTextContent('A forecast, not a promise.');
    for (const link of within(sources).getAllByRole('link')) { expect(link).toHaveAttribute('target', '_blank'); expect(link).toHaveAttribute('rel', 'noopener noreferrer'); }
  });
});
