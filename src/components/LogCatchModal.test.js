import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import LogCatchModal from './LogCatchModal';
import { useAuth } from '../context/AuthContext';
import { jpegWithExif } from '../test-utils/photoBytes';
import { fetchCatchWeather } from '../utils/catchWeather';
import { onCatches } from '../utils/catchEvents';

jest.mock('../context/AuthContext', () => ({ useAuth: jest.fn() }));
// What Open-Meteo says of a place and a day is the fetcher's own business
// (utils/catchWeather.test.js): here it answers what a test tells it to, and nothing unless told.
jest.mock('../utils/catchWeather', () => ({ ...jest.requireActual('../utils/catchWeather'), fetchCatchWeather: jest.fn() }));

beforeEach(() => window.localStorage.clear());

const derby = { id: 't1', name: 'Fluke Derby', unit: 'in', starts_on: '2026-07-01', ends_on: '2026-07-31' };
const montauk = { id: 'trip-1', name: 'Montauk run', starts_on: '2026-07-10', ends_on: '2026-07-12', attendees: [{ user_id: 'me' }] };

function makeAuth(overrides = {}) {
  return {
    user: { id: 'me' },
    customSpecies: [],
    personalBests: [],
    listTournaments: jest.fn().mockResolvedValue([derby]),
    listTrips: jest.fn().mockResolvedValue([montauk]),
    logFishYearCatch: jest.fn().mockResolvedValue({ error: null, catchEntry: { id: 'fy-1' } }),
    uploadPersonalBest: jest.fn().mockResolvedValue({ error: null, bestEntry: { id: 'pb-1' } }),
    submitTournamentEntry: jest.fn().mockResolvedValue({ error: null, entry: { id: 'e-1' } }),
    logTripCatch: jest.fn().mockResolvedValue({ error: null, tripCatch: { id: 'c-1' } }),
    ...overrides,
  };
}

async function fillCatch({ date = '2026-07-11', species = 'Carp' } = {}) {
  const dateInput = document.querySelector('input[type="date"]');
  await userEvent.clear(dateInput);
  await userEvent.type(dateInput, date);
  if (!species) return;
  await userEvent.type(screen.getByRole('combobox'), species);
  await userEvent.click(screen.getByRole('option', { name: species }));
}

// The form says what it wrote, and what an Undo took back, to whatever page is listening
// (utils/catchEvents.js): here the test listens, as a page would.
let stopListening = () => {};
afterEach(() => { stopListening(); stopListening = () => {}; });
function renderModal(props = {}) {
  const onLogged = jest.fn();
  const onUndone = jest.fn();
  stopListening();
  stopListening = onCatches((kind, results) => (kind === 'logged' ? onLogged : onUndone)(results));
  render(<MemoryRouter><LogCatchModal onClose={jest.fn()} {...props} /></MemoryRouter>);
  return { onLogged, onUndone };
}

test('one fish, logged once, lands everywhere it was ticked', async () => {
  const auth = makeAuth();
  useAuth.mockReturnValue(auth);
  const { onLogged } = renderModal();
  await fillCatch();
  expect(screen.getByRole('checkbox', { name: /fish year 2026/i })).toBeChecked();
  await userEvent.click(screen.getByRole('checkbox', { name: /personal best/i }));
  await userEvent.click(await screen.findByRole('checkbox', { name: /fluke derby/i }));
  await userEvent.click(screen.getByRole('checkbox', { name: /montauk run/i }));
  await userEvent.type(screen.getByLabelText(/length/i), '22');
  await userEvent.type(screen.getByLabelText(/weight/i), '4.5');
  await userEvent.click(screen.getByRole('button', { name: /make it official/i }));

  const done = await screen.findByRole('dialog', { name: /catch logged/i });
  expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, month: 'July', species: 'Carp', caughtAt: '2026-07-11' }));
  expect(auth.uploadPersonalBest).toHaveBeenCalledWith(expect.objectContaining({ species: 'Carp', sizeLabel: '22 in · 4.5 lb', caughtAt: '2026-07-11' }));
  expect(auth.submitTournamentEntry).toHaveBeenCalledWith(expect.objectContaining({ tournamentId: 't1', size: 22 }));
  expect(auth.logTripCatch).toHaveBeenCalledWith(expect.objectContaining({ tripId: 'trip-1', lengthIn: 22 }));
  expect(within(done).getByRole('link', { name: /fish year 2026/i })).toHaveAttribute('href', '/fish-year?catch=fy-1');
  expect(within(done).getByRole('link', { name: /personal best/i })).toHaveAttribute('href', '/profile?best=pb-1');
  expect(within(done).getByRole('link', { name: /fluke derby/i })).toHaveAttribute('href', '/tournaments/t1?entry=e-1');
  expect(within(done).getByRole('link', { name: /montauk run/i })).toHaveAttribute('href', '/trips/trip-1');
  expect(onLogged.mock.calls[0][0].map((entry) => entry.key)).toEqual(['fishYear', 'personalBest', 'tournament:t1', 'trip:trip-1']);
});

// One press of "Make it official" is one fish: every row it writes carries the same id, so the
// fish can be found again in all of them (and taken off all of them at once).
describe('one fish, one id', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const tickEverything = async () => {
    await fillCatch();
    await userEvent.click(screen.getByRole('checkbox', { name: /personal best/i }));
    await userEvent.click(await screen.findByRole('checkbox', { name: /fluke derby/i }));
    await userEvent.click(screen.getByRole('checkbox', { name: /montauk run/i }));
    await userEvent.type(screen.getByLabelText(/length/i), '22');
  };

  test('every place gets the same id, and a second fish gets another', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    const first = render(<MemoryRouter><LogCatchModal onClose={jest.fn()} /></MemoryRouter>);
    await tickEverything();
    await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
    await screen.findByRole('dialog', { name: /catch logged/i });
    const id = auth.logFishYearCatch.mock.calls[0][0].fishId;
    expect(id).toMatch(UUID);
    expect(auth.uploadPersonalBest.mock.calls[0][0].fishId).toBe(id);
    expect(auth.submitTournamentEntry.mock.calls[0][0].fishId).toBe(id);
    expect(auth.logTripCatch.mock.calls[0][0].fishId).toBe(id);
    first.unmount();

    renderModal();
    await fillCatch({ date: '2026-07-12' });
    await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch.mock.calls[1][0].fishId).toMatch(UUID);
    expect(auth.logFishYearCatch.mock.calls[1][0].fishId).not.toBe(id);
  });

  test('a retry of the place that failed is still the same fish', async () => {
    const logTripCatch = jest.fn().mockResolvedValueOnce({ error: new Error('The trip is over.') }).mockResolvedValue({ error: null, tripCatch: { id: 'c-1' } });
    const auth = makeAuth({ logTripCatch });
    useAuth.mockReturnValue(auth);
    renderModal();
    await fillCatch();
    await userEvent.click(await screen.findByRole('checkbox', { name: /montauk run/i }));
    await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
    await screen.findByText(/the trip is over/i);
    await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(logTripCatch.mock.calls[1][0].fishId).toBe(auth.logFishYearCatch.mock.calls[0][0].fishId);
  });
});

// The fish is on four boards the moment the button is pressed, and the wrong species or the
// wrong photo is seen a second later. Undo takes back what that press wrote.
describe('undo, on the screen that says where it went', () => {
  const deleters = () => ({
    deleteFishYearCatch: jest.fn().mockResolvedValue({ error: null }), deletePersonalBest: jest.fn().mockResolvedValue({ error: null }),
    deleteTournamentEntry: jest.fn().mockResolvedValue({ error: null }), deleteTripCatch: jest.fn().mockResolvedValue({ error: null }),
  });
  const logEverywhere = async () => {
    await fillCatch();
    await userEvent.click(screen.getByRole('checkbox', { name: /personal best/i }));
    await userEvent.click(await screen.findByRole('checkbox', { name: /fluke derby/i }));
    await userEvent.click(screen.getByRole('checkbox', { name: /montauk run/i }));
    await userEvent.type(screen.getByLabelText(/length/i), '22');
    await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
    return screen.findByRole('dialog', { name: /catch logged/i });
  };

  test('takes the fish off every place it went, tells the page, and comes back to the form as it was', async () => {
    const auth = makeAuth(deleters());
    useAuth.mockReturnValue(auth);
    const { onLogged, onUndone } = renderModal();
    const done = await logEverywhere();
    expect(onUndone).not.toHaveBeenCalled();
    expect(onLogged).toHaveBeenCalledTimes(1);
    await userEvent.click(within(done).getByRole('button', { name: 'Undo' }));

    const form = await screen.findByRole('dialog', { name: /log a catch/i });
    expect(auth.deleteFishYearCatch).toHaveBeenCalledWith('fy-1');
    expect(auth.deletePersonalBest).toHaveBeenCalledWith('pb-1');
    expect(auth.deleteTournamentEntry).toHaveBeenCalledWith('e-1');
    expect(auth.deleteTripCatch).toHaveBeenCalledWith('c-1');
    expect(onUndone.mock.calls[0][0].map((entry) => entry.key)).toEqual(['fishYear', 'personalBest', 'tournament:t1', 'trip:trip-1']);
    // Nothing is retyped: the species, the size and every tick are where they were.
    expect(within(form).getByRole('status')).toHaveTextContent(/taken back from fish year 2026, personal best, fluke derby, montauk run/i);
    expect(screen.getByRole('combobox')).toHaveValue('Carp');
    expect(screen.getByLabelText(/length/i)).toHaveValue(22);
    for (const name of [/fish year 2026/i, /personal best/i, /fluke derby/i, /montauk run/i]) expect(screen.getByRole('checkbox', { name })).toBeChecked();
    expect(screen.queryByText(/already logged/i)).toBeNull();

    // Put right and made official again, it is a new fish with a new id.
    await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledTimes(2);
    expect(auth.logFishYearCatch.mock.calls[1][0].fishId).not.toBe(auth.logFishYearCatch.mock.calls[0][0].fishId);
  });

  test('a personal best that replaced an older one can\'t be brought back, so it stays and the form says so', async () => {
    const auth = makeAuth({ ...deleters(), personalBests: [{ id: 'pb-1', species: 'Carp', size_label: '18 in' }], uploadPersonalBest: jest.fn().mockResolvedValue({ error: null, bestEntry: { id: 'pb-1' }, replaced: true }) });
    useAuth.mockReturnValue(auth);
    renderModal();
    await fillCatch();
    await userEvent.click(screen.getByRole('checkbox', { name: /personal best/i }));
    await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: /catch logged/i })).getByRole('button', { name: 'Undo' }));

    const note = await screen.findByRole('status');
    expect(auth.deleteFishYearCatch).toHaveBeenCalledWith('fy-1');
    expect(auth.deletePersonalBest).not.toHaveBeenCalled();
    expect(note).toHaveTextContent(/taken back from fish year 2026\./i);
    expect(note).toHaveTextContent(/your personal best stays as it is/i);
    expect(screen.getByRole('checkbox', { name: /fish year 2026/i })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /personal best/i })).not.toBeChecked();
  });

  test('when that replaced best is all that was written there is nothing to undo, and no button', async () => {
    useAuth.mockReturnValue(makeAuth({ ...deleters(), uploadPersonalBest: jest.fn().mockResolvedValue({ error: null, bestEntry: { id: 'pb-1' }, replaced: true }) }));
    renderModal();
    await fillCatch();
    await userEvent.click(screen.getByRole('checkbox', { name: /fish year 2026/i }));
    await userEvent.click(screen.getByRole('checkbox', { name: /personal best/i }));
    await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
    const done = await screen.findByRole('dialog', { name: /catch logged/i });
    expect(within(done).queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(within(done).getByRole('button', { name: /done/i })).toBeInTheDocument();
  });

  test('a place it couldn\'t be taken back from is named, and the rest still are', async () => {
    const auth = makeAuth({ ...deleters(), deleteTripCatch: jest.fn().mockResolvedValue({ error: new Error('offline') }) });
    useAuth.mockReturnValue(auth);
    const { onUndone } = renderModal();
    await fillCatch();
    await userEvent.click(await screen.findByRole('checkbox', { name: /montauk run/i }));
    await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: /catch logged/i })).getByRole('button', { name: 'Undo' }));
    const note = await screen.findByRole('status');
    expect(note).toHaveTextContent(/taken back from fish year 2026\./i);
    expect(note).toHaveTextContent(/couldn't take it back from montauk run: delete it there/i);
    expect(onUndone.mock.calls[0][0].map((entry) => entry.key)).toEqual(['fishYear']);
    // What is still logged isn't offered again.
    expect(screen.getByRole('checkbox', { name: /montauk run/i })).not.toBeChecked();
  });
});

test('only tournaments and trips running on the catch date are offered', async () => {
  useAuth.mockReturnValue(makeAuth());
  renderModal();
  await fillCatch({ date: '2026-07-20' });
  expect(await screen.findByRole('checkbox', { name: /fluke derby/i })).toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: /montauk run/i })).not.toBeInTheDocument();
  await fillCatch({ date: '2025-12-30', species: null });
  expect(screen.getByRole('checkbox', { name: /fish year 2026/i })).toBeDisabled();
  expect(screen.getByText(/only 2026 catches count/i)).toBeInTheDocument();
});

test('when one place fails, the rest stay logged and a retry only sends what failed', async () => {
  const submitTournamentEntry = jest.fn()
    .mockResolvedValueOnce({ error: new Error('Network hiccup.') })
    .mockResolvedValueOnce({ error: null, entry: { id: 'e-1' } });
  const auth = makeAuth({ submitTournamentEntry });
  useAuth.mockReturnValue(auth);
  renderModal();
  await fillCatch();
  await userEvent.click(await screen.findByRole('checkbox', { name: /fluke derby/i }));
  await userEvent.type(screen.getByLabelText(/length/i), '22');
  await userEvent.click(screen.getByRole('button', { name: /make it official/i }));

  expect(await screen.findByText('Fluke Derby: Network hiccup.')).toBeInTheDocument();
  expect(screen.getByText(/already logged: fish year 2026/i)).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: /fish year 2026/i })).not.toBeChecked();

  await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
  await screen.findByRole('dialog', { name: /catch logged/i });
  expect(auth.logFishYearCatch).toHaveBeenCalledTimes(1);
  expect(submitTournamentEntry).toHaveBeenCalledTimes(2);
});

test('a tournament measured in pounds asks for the weight before sending anything', async () => {
  const auth = makeAuth({ listTournaments: jest.fn().mockResolvedValue([{ ...derby, unit: 'lb' }]) });
  useAuth.mockReturnValue(auth);
  renderModal();
  await fillCatch();
  await userEvent.click(await screen.findByRole('checkbox', { name: /fluke derby/i }));
  await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
  expect(screen.getByText(/measured in pounds — add the weight/i)).toBeInTheDocument();
  expect(auth.submitTournamentEntry).not.toHaveBeenCalled();
});

test('ticking personal best says which best it replaces', async () => {
  useAuth.mockReturnValue(makeAuth({ personalBests: [{ id: 'pb-0', species: 'Carp', size_label: '19 in' }] }));
  renderModal();
  await fillCatch();
  await userEvent.click(screen.getByRole('checkbox', { name: /personal best/i }));
  expect(screen.getByText('Replaces your Carp best (19 in)')).toBeInTheDocument();
});

// --- Spot caught: a photo that says where it was taken -----------------------------------------
// Real files through the real readers: a JPEG with an EXIF block as a phone writes one
// (test-utils/photoBytes.js). Nothing about reading the photo is mocked.
describe('a photo that says where it was taken', () => {
  const photoAt = (lat, lng, name = 'fish.jpg') => new File([jpegWithExif({ lat, lng, date: '2026:07:11 09:30:00' })], name, { type: 'image/jpeg' });
  const photoNowhere = () => new File([jpegWithExif({ date: '2026:07:11 09:30:00' })], 'screenshot.jpg', { type: 'image/jpeg' });
  const pickPhoto = (file) => userEvent.upload(screen.getByLabelText('Photo'), file);
  const spotBlock = () => screen.findByRole('group', { name: 'Spot caught' });
  const submit = () => userEvent.click(screen.getByRole('button', { name: /make it official/i }));

  test('offers that as the catch\'s spot, on a map, shared with the crew unless said otherwise', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    expect(screen.queryByRole('group', { name: 'Spot caught' })).not.toBeInTheDocument();
    const file = photoAt(40.4612, -73.9977);
    await pickPhoto(file);

    const block = await spotBlock();
    expect(within(block).getByText('40.46120° N, 73.99770° W')).toBeInTheDocument();
    // The poster is shown where it is before anything is posted: one pin, on a map.
    expect(within(block).getByRole('group', { name: 'Map of where this photo was taken' }).querySelectorAll('.leaflet-marker-icon')).toHaveLength(1);
    expect(within(block).getByText(/your photo says where it was taken\. the crew will see this spot on your catch\./i)).toBeInTheDocument();
    expect(within(block).getByRole('checkbox', { name: /keep this spot private/i })).not.toBeChecked();
    // (The date came off the same photo.)
    expect(document.querySelector('input[type="date"]')).toHaveValue('2026-07-11');

    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ file, spot: { lat: 40.4612, lng: -73.9977, isPrivate: false, isRough: false } }));
  });

  test('ticking the box keeps it private, on every place the fish is logged', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    const block = await spotBlock();
    await userEvent.click(within(block).getByRole('checkbox', { name: /keep this spot private/i }));
    expect(within(block).getByText(/only you will see this spot on your catch\./i)).toBeInTheDocument();
    expect(within(block).queryByText(/the crew will see/i)).not.toBeInTheDocument();

    await fillCatch();
    await userEvent.click(screen.getByRole('checkbox', { name: /personal best/i }));
    await userEvent.click(await screen.findByRole('checkbox', { name: /fluke derby/i }));
    await userEvent.click(screen.getByRole('checkbox', { name: /montauk run/i }));
    await userEvent.type(screen.getByLabelText(/length/i), '22');
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });

    const spot = { lat: 40.4612, lng: -73.9977, isPrivate: true, isRough: false };
    for (const writer of [auth.logFishYearCatch, auth.uploadPersonalBest, auth.submitTournamentEntry, auth.logTripCatch]) {
      expect(writer).toHaveBeenCalledWith(expect.objectContaining({ spot }));
    }
  });

  test('the box starts where it was last left on this device', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    const first = render(<MemoryRouter><LogCatchModal onClose={jest.fn()} /></MemoryRouter>);
    await pickPhoto(photoAt(40.4612, -73.9977));
    await userEvent.click(within(await spotBlock()).getByRole('checkbox', { name: /keep this spot private/i }));
    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    first.unmount();

    // The next fish: private without being asked again...
    const second = render(<MemoryRouter><LogCatchModal onClose={jest.fn()} /></MemoryRouter>);
    await pickPhoto(photoAt(41.0712, -71.8571));
    const again = within(await spotBlock()).getByRole('checkbox', { name: /keep this spot private/i });
    expect(again).toBeChecked();
    // ...until it is shared once, which is remembered the same way.
    await userEvent.click(again);
    await fillCatch({ species: 'Bluegill' });
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenLastCalledWith(expect.objectContaining({ spot: { lat: 41.0712, lng: -71.8571, isPrivate: false, isRough: false } }));
    second.unmount();

    render(<MemoryRouter><LogCatchModal onClose={jest.fn()} /></MemoryRouter>);
    await pickPhoto(photoAt(41.0712, -71.8571));
    expect(within(await spotBlock()).getByRole('checkbox', { name: /keep this spot private/i })).not.toBeChecked();
  });

  test('it can go up rough: the form shows the circle the crew will see, and only the rough area is handed over', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    const block = await spotBlock();
    const rough = within(block).getByRole('checkbox', { name: /only show the rough area/i });
    expect(rough).not.toBeChecked();
    await userEvent.click(rough);
    expect(within(block).getByText('Within a mile of 40.46° N, 74.00° W')).toBeInTheDocument();
    expect(within(block).queryByText('40.46120° N, 73.99770° W')).not.toBeInTheDocument();
    const map = within(block).getByRole('group', { name: 'Map of the area this photo was taken in' });
    expect(map.querySelectorAll('.leaflet-marker-icon')).toHaveLength(0);
    expect(within(block).getByText(/the crew will see this circle on your catch, not the spot\./i)).toBeInTheDocument();

    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ spot: { lat: 40.4612, lng: -73.9977, isPrivate: false, isRough: true } }));
  });

  test('the rough box starts where it was last left on this device', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    const first = render(<MemoryRouter><LogCatchModal onClose={jest.fn()} /></MemoryRouter>);
    await pickPhoto(photoAt(40.4612, -73.9977));
    await userEvent.click(within(await spotBlock()).getByRole('checkbox', { name: /only show the rough area/i }));
    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    first.unmount();

    render(<MemoryRouter><LogCatchModal onClose={jest.fn()} /></MemoryRouter>);
    await pickPhoto(photoAt(41.0712, -71.8571));
    expect(within(await spotBlock()).getByRole('checkbox', { name: /only show the rough area/i })).toBeChecked();
  });

  test('ticking the box without posting changes nothing for next time', async () => {
    useAuth.mockReturnValue(makeAuth());
    const first = render(<MemoryRouter><LogCatchModal onClose={jest.fn()} /></MemoryRouter>);
    await pickPhoto(photoAt(40.4612, -73.9977));
    await userEvent.click(within(await spotBlock()).getByRole('checkbox', { name: /keep this spot private/i }));
    first.unmount();

    render(<MemoryRouter><LogCatchModal onClose={jest.fn()} /></MemoryRouter>);
    await pickPhoto(photoAt(40.4612, -73.9977));
    expect(within(await spotBlock()).getByRole('checkbox', { name: /keep this spot private/i })).not.toBeChecked();
  });

  test('the spot can be left off the catch altogether, and put back', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    const block = await spotBlock();
    await userEvent.click(within(block).getByRole('button', { name: /leave the spot off this catch/i }));

    expect(within(block).getByText(/left off: this catch goes up with no spot\./i)).toBeInTheDocument();
    expect(within(block).queryByText('40.46120° N, 73.99770° W')).not.toBeInTheDocument();
    expect(within(block).queryByTestId('spot-map')).not.toBeInTheDocument();
    expect(within(block).queryByRole('checkbox')).not.toBeInTheDocument();

    await userEvent.click(within(block).getByRole('button', { name: /put it back/i }));
    expect(within(block).getByText('40.46120° N, 73.99770° W')).toBeInTheDocument();
    await userEvent.click(within(block).getByRole('button', { name: /leave the spot off this catch/i }));

    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ spot: null }));
  });

  test('a photo that doesn\'t say where offers to place the spot by hand, and sends nothing unless it is', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoNowhere());
    // (The date still comes off it, which is how we know it has been read.)
    await waitFor(() => expect(screen.getByText(/grabbed from the photo/i)).toBeInTheDocument());
    const offer = await spotBlock();
    expect(within(offer).getByText(/your photo doesn't say where it was taken/i)).toBeInTheDocument();
    expect(within(offer).getByRole('button', { name: 'Place the spot on a map' })).toBeInTheDocument();
    expect(within(offer).queryByRole('group', { name: /map of/i })).not.toBeInTheDocument();

    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ spot: null }));
  });

  test('with no photo at all there is no spot to send', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ file: null, spot: null }));
  });

  test('another photo brings its own spot, or takes the last one away', async () => {
    useAuth.mockReturnValue(makeAuth());
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977, 'first.jpg'));
    expect(within(await spotBlock()).getByText('40.46120° N, 73.99770° W')).toBeInTheDocument();
    await userEvent.click(within(await spotBlock()).getByRole('button', { name: /leave the spot off this catch/i }));

    // A new photo is a new question: its spot is offered, not left off because the last one was.
    await pickPhoto(photoAt(41.0712, -71.8571, 'second.jpg'));
    await waitFor(async () => expect(within(await spotBlock()).getByText('41.07120° N, 71.85710° W')).toBeInTheDocument());
    expect(screen.queryByText('40.46120° N, 73.99770° W')).not.toBeInTheDocument();

    await pickPhoto(photoNowhere());
    await waitFor(async () => expect(within(await spotBlock()).getByRole('button', { name: 'Place the spot on a map' })).toBeInTheDocument());
    expect(screen.queryByText('41.07120° N, 71.85710° W')).not.toBeInTheDocument();
  });

  test('placed by hand: the map opens on the home water, the pin is where the map is left, and the same boxes apply', async () => {
    const places = [{ id: 'p1', name: 'Barnegat Bay', lat: 39.8, lng: -74.1 }, { id: 'p2', name: 'Raritan Bay', lat: 40.48, lng: -74.2 }];
    const auth = makeAuth({ profile: { home_water: 'raritan bay' }, listFishingPlaces: jest.fn().mockResolvedValue(places) });
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoNowhere());
    await userEvent.click(within(await spotBlock()).getByRole('button', { name: 'Place the spot on a map' }));
    const picker = await screen.findByRole('dialog', { name: 'Place the spot caught' });
    await userEvent.click(within(picker).getByRole('button', { name: 'Use this spot' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Place the spot caught' })).not.toBeInTheDocument());

    const block = await spotBlock();
    expect(within(block).getByText('40.48000° N, 74.20000° W')).toBeInTheDocument();
    expect(within(block).getByText(/you placed this pin\. the crew will see this spot on your catch\./i)).toBeInTheDocument();
    await userEvent.click(within(block).getByRole('checkbox', { name: /only show the rough area/i }));
    expect(within(block).getByRole('button', { name: 'Move the pin' })).toBeInTheDocument();

    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ spot: { lat: 40.48, lng: -74.2, isPrivate: false, isRough: true } }));
  });

  test('closing the map without using it places nothing', async () => {
    const auth = makeAuth({ listFishingPlaces: jest.fn().mockResolvedValue([]) });
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoNowhere());
    await userEvent.click(within(await spotBlock()).getByRole('button', { name: 'Place the spot on a map' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Place the spot caught' })).getByRole('button', { name: 'Cancel' }));
    expect(within(await spotBlock()).getByRole('button', { name: 'Place the spot on a map' })).toBeInTheDocument();
    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ spot: null }));
  });

  describe('where I am now', () => {
    function giveLocation(answer) {
      const getCurrentPosition = jest.fn((ok, fail) => answer(ok, fail));
      Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
      return getCurrentPosition;
    }
    afterEach(() => { delete navigator.geolocation; });

    test('asks the phone only when pressed, and opens the map there to be checked', async () => {
      const ask = giveLocation((ok) => ok({ coords: { latitude: 40.4612345, longitude: -73.9977123 } }));
      const auth = makeAuth();
      useAuth.mockReturnValue(auth);
      renderModal();
      await pickPhoto(photoNowhere());
      const offer = await spotBlock();
      expect(ask).not.toHaveBeenCalled();
      await userEvent.click(within(offer).getByRole('button', { name: 'Use where I am now' }));
      expect(ask).toHaveBeenCalledTimes(1);
      const picker = await screen.findByRole('dialog', { name: 'Place the spot caught' });
      expect(within(picker).getByText(/where you are now/i)).toBeInTheDocument();
      await userEvent.click(within(picker).getByRole('button', { name: 'Use this spot' }));
      const block = await spotBlock();
      expect(within(block).getByText(/you placed this pin/i)).toBeInTheDocument();
      await fillCatch();
      await submit();
      await screen.findByRole('dialog', { name: /catch logged/i });
      expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ spot: expect.objectContaining({ lat: expect.any(Number), lng: expect.any(Number) }) }));
    });

    test('a refusal says how to allow it, and leaves the map as the way on', async () => {
      giveLocation((ok, fail) => fail({ code: 1 }));
      const auth = makeAuth();
      useAuth.mockReturnValue(auth);
      renderModal();
      await pickPhoto(photoNowhere());
      await userEvent.click(within(await spotBlock()).getByRole('button', { name: 'Use where I am now' }));
      expect(await within(await spotBlock()).findByText(/isn't letting this site see where you are/i)).toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Place the spot caught' })).not.toBeInTheDocument();
      expect(within(await spotBlock()).getByRole('button', { name: 'Place the spot on a map' })).toBeInTheDocument();
      await fillCatch();
      await submit();
      await screen.findByRole('dialog', { name: /catch logged/i });
      expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ spot: null }));
    });

    test('a browser with no location offers only the map', async () => {
      useAuth.mockReturnValue(makeAuth());
      renderModal();
      await pickPhoto(photoNowhere());
      const offer = await spotBlock();
      expect(within(offer).queryByRole('button', { name: 'Use where I am now' })).not.toBeInTheDocument();
      expect(within(offer).getByRole('button', { name: 'Place the spot on a map' })).toBeInTheDocument();
    });
  });

  test('a spot read off the photo can be moved too', async () => {
    useAuth.mockReturnValue(makeAuth());
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    await userEvent.click(within(await spotBlock()).getByRole('button', { name: 'Not right? Move the pin' }));
    const picker = await screen.findByRole('dialog', { name: 'Place the spot caught' });
    await userEvent.click(within(picker).getByRole('button', { name: 'Use this spot' }));
    expect(within(await spotBlock()).getByText(/you placed this pin/i)).toBeInTheDocument();
    expect(within(await spotBlock()).getByText('40.46120° N, 73.99770° W')).toBeInTheDocument();
  });

  test('a retry after one place failed sends the same spot to what is left', async () => {
    const submitTournamentEntry = jest.fn()
      .mockResolvedValueOnce({ error: new Error('Network hiccup.') })
      .mockResolvedValueOnce({ error: null, entry: { id: 'e-1' } });
    const auth = makeAuth({ submitTournamentEntry });
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    await userEvent.click(within(await spotBlock()).getByRole('checkbox', { name: /keep this spot private/i }));
    await fillCatch();
    await userEvent.click(await screen.findByRole('checkbox', { name: /fluke derby/i }));
    await userEvent.type(screen.getByLabelText(/length/i), '22');
    await submit();
    expect(await screen.findByText('Fluke Derby: Network hiccup.')).toBeInTheDocument();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });

    const spot = { lat: 40.4612, lng: -73.9977, isPrivate: true, isRough: false };
    expect(submitTournamentEntry).toHaveBeenNthCalledWith(1, expect.objectContaining({ spot }));
    expect(submitTournamentEntry).toHaveBeenNthCalledWith(2, expect.objectContaining({ spot }));
  });

  test('if the catch went in but its spot couldn\'t be saved, the form says so', async () => {
    const auth = makeAuth({ logFishYearCatch: jest.fn().mockResolvedValue({ error: null, catchEntry: { id: 'fy-1' }, spotFailed: true }) });
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    await spotBlock();
    await fillCatch();
    await submit();
    const done = await screen.findByRole('dialog', { name: /catch logged/i });
    expect(within(done).getByText(/the catch is in, but its spot couldn't be saved with it\./i)).toBeInTheDocument();
  });

  test('and says nothing of the kind when it was', async () => {
    useAuth.mockReturnValue(makeAuth());
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    await spotBlock();
    await fillCatch();
    await submit();
    const done = await screen.findByRole('dialog', { name: /catch logged/i });
    expect(within(done).queryByText(/couldn't be saved/i)).not.toBeInTheDocument();
  });
});

// --- The weather where the photo was taken -----------------------------------------------------
describe('the weather where a photo was taken', () => {
  const photoAt = (lat, lng, name = 'fish.jpg') => new File([jpegWithExif({ lat, lng, date: '2026:07:11 09:30:00' })], name, { type: 'image/jpeg' });
  const photoNowhere = () => new File([jpegWithExif({ date: '2026:07:11 09:30:00' })], 'screenshot.jpg', { type: 'image/jpeg' });
  const pickPhoto = (file) => userEvent.upload(screen.getByLabelText('Photo'), file);
  const submit = () => userEvent.click(screen.getByRole('button', { name: /make it official/i }));
  const atNine = { day: '2026-07-11', hour: 9, tempF: 71.4, highF: 77, lowF: 68.1, windMph: 18, gustMph: 22.1, windDir: 337, cloudPct: 0, code: 0, rainIn: 0, pressureHpa: 1017.3, pressureChange: -1.2 };
  const allDay = { ...atNine, hour: null, tempF: null, windMph: 21, code: 3, pressureChange: null };
  // The hour's weather for the photo's own day, the whole day's for any other.
  const answering = () => fetchCatchWeather.mockImplementation(async ({ date, hour }) => (!date ? null : (hour === null || hour === undefined ? { ...allDay, day: date } : { ...atNine, day: date, hour })));
  const block = (name) => screen.findByRole('group', { name });

  test('is looked up for the photo\'s place, day and hour, and shown under the date before anything is posted', async () => {
    answering();
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    expect(screen.queryByRole('group', { name: /^Weather/ })).not.toBeInTheDocument();
    const file = photoAt(40.4612, -73.9977);
    await pickPhoto(file);

    const weather = await block('Weather at 9 AM');
    expect(fetchCatchWeather).toHaveBeenLastCalledWith({ lat: 40.4612, lng: -73.9977, date: '2026-07-11', hour: 9 });
    expect(within(weather).getByText('71°F · Wind NNW 18 mph · Clear')).toBeInTheDocument();
    expect(within(weather).getByText('Looked up for where the photo was taken. The crew will see it on your catch.')).toBeInTheDocument();
    // Whose numbers they are, beside them.
    expect(within(weather).getByRole('link', { name: 'Weather data by Open-Meteo.com' })).toHaveAttribute('href', 'https://open-meteo.com/');
    expect(auth.logFishYearCatch).not.toHaveBeenCalled();

    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ file, caughtAt: '2026-07-11', weather: atNine }));
  });

  test('a catch date that isn\'t the photo\'s gets that whole day\'s weather, and says so', async () => {
    answering();
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    await block('Weather at 9 AM');

    await fillCatch({ date: '2026-07-10' });
    const weather = await block('Weather that day');
    expect(fetchCatchWeather).toHaveBeenLastCalledWith({ lat: 40.4612, lng: -73.9977, date: '2026-07-10', hour: null });
    expect(within(weather).getByText('68 to 77°F · Wind NNW up to 21 mph · Overcast')).toBeInTheDocument();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ caughtAt: '2026-07-10', weather: { ...allDay, day: '2026-07-10' } }));
  });

  test('the same weather goes to every place the fish is logged', async () => {
    answering();
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    await block('Weather at 9 AM');
    await fillCatch();
    await userEvent.click(screen.getByRole('checkbox', { name: /personal best/i }));
    await userEvent.click(await screen.findByRole('checkbox', { name: /fluke derby/i }));
    await userEvent.click(screen.getByRole('checkbox', { name: /montauk run/i }));
    await userEvent.type(screen.getByLabelText(/length/i), '22');
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    for (const writer of [auth.logFishYearCatch, auth.uploadPersonalBest, auth.submitTournamentEntry, auth.logTripCatch]) expect(writer).toHaveBeenCalledWith(expect.objectContaining({ weather: atNine }));
  });

  test('it goes on the catch whatever is decided about the spot, and the form says which of the two the crew sees', async () => {
    answering();
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    const weather = await block('Weather at 9 AM');
    await userEvent.click(screen.getByRole('checkbox', { name: /keep this spot private/i }));
    expect(within(weather).getByText('Looked up for where the photo was taken. The crew will see it on your catch: the weather, not the spot.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /leave the spot off this catch/i }));
    expect(within(weather).getByText(/the weather, not the spot\./)).toBeInTheDocument();

    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ spot: null, weather: atNine }));
  });

  test('can be left off the catch, and put back', async () => {
    answering();
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    const weather = await block('Weather at 9 AM');
    await userEvent.click(within(weather).getByRole('button', { name: /leave the weather off this catch/i }));
    expect(within(weather).getByText(/left off: this catch goes up with no weather\./i)).toBeInTheDocument();
    expect(within(weather).queryByText(/71°F/)).not.toBeInTheDocument();
    await userEvent.click(within(weather).getByRole('button', { name: /put it back/i }));
    expect(within(weather).getByText('71°F · Wind NNW 18 mph · Clear')).toBeInTheDocument();
    await userEvent.click(within(weather).getByRole('button', { name: /leave the weather off this catch/i }));

    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ weather: null, spot: { lat: 40.4612, lng: -73.9977, isPrivate: false, isRough: false } }));
  });

  test('when none can be found the form says so, and the catch goes up without', async () => {
    fetchCatchWeather.mockResolvedValue(null);
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    const weather = await block('Weather that day');
    expect(await within(weather).findByText('No weather could be found for that day, so none goes on this catch.')).toBeInTheDocument();
    expect(within(weather).queryByRole('button')).not.toBeInTheDocument();
    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ weather: null }));
  });

  test('a lookup that fails is no weather, never a catch that can\'t be logged', async () => {
    fetchCatchWeather.mockRejectedValue(new Error('offline'));
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    expect(await screen.findByText('No weather could be found for that day, so none goes on this catch.')).toBeInTheDocument();
    await fillCatch();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ weather: null }));
  });

  test('a photo that doesn\'t say where is asked about nothing, and so is a catch with no photo', async () => {
    answering();
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoNowhere());
    await waitFor(() => expect(document.querySelector('input[type="date"]')).toHaveValue('2026-07-11'));
    await fillCatch();
    expect(screen.queryByRole('group', { name: /^Weather/ })).not.toBeInTheDocument();
    expect(fetchCatchWeather).not.toHaveBeenCalled();
    await submit();
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ weather: null }));
  });

  test('another photo brings its own weather, and one that doesn\'t say where takes the last away', async () => {
    answering();
    useAuth.mockReturnValue(makeAuth());
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    await block('Weather at 9 AM');
    await pickPhoto(photoAt(39.8055, -74.0946, 'second.jpg'));
    await waitFor(() => expect(fetchCatchWeather).toHaveBeenLastCalledWith({ lat: 39.8055, lng: -74.0946, date: '2026-07-11', hour: 9 }));
    await pickPhoto(photoNowhere());
    await waitFor(() => expect(screen.queryByRole('group', { name: /^Weather/ })).not.toBeInTheDocument());
  });

  test('a catch posted while the weather is still on its way waits for it', async () => {
    let arrive;
    fetchCatchWeather.mockImplementation(({ date }) => (date === '2026-07-11' ? new Promise((resolve) => { arrive = resolve; }) : Promise.resolve(null)));
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    await fillCatch();
    expect(await screen.findByText('Looking up the weather where the photo was taken...')).toBeInTheDocument();
    await submit();
    expect(auth.logFishYearCatch).not.toHaveBeenCalled();
    arrive(atNine);
    await screen.findByRole('dialog', { name: /catch logged/i });
    expect(auth.logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({ weather: atNine }));
  });

  test('if the catch went in but the weather couldn\'t be saved, the form says so', async () => {
    answering();
    useAuth.mockReturnValue(makeAuth({ logFishYearCatch: jest.fn().mockResolvedValue({ error: null, catchEntry: { id: 'fy-1' }, weatherFailed: true }) }));
    renderModal();
    await pickPhoto(photoAt(40.4612, -73.9977));
    await block('Weather at 9 AM');
    await fillCatch();
    await submit();
    const done = await screen.findByRole('dialog', { name: /catch logged/i });
    expect(within(done).getByText(/the catch is in, but the weather couldn't be saved with it\./i)).toBeInTheDocument();
  });
});
