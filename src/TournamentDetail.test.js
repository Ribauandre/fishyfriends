import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import TournamentDetail from './TournamentDetail';
import { useAuth } from './context/AuthContext';
import { announceCatches } from './utils/catchEvents';
import Navbar from './components/Navbar';

jest.mock('./context/AuthContext', () => ({ useAuth: jest.fn() }));

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

// The header is rendered above the page, as in the app: its Log a catch is the only one.
function renderDetail(route = '/tournaments/t-1') {
  return render(<MemoryRouter initialEntries={[route]}>
    <Navbar />
    <Routes>
      <Route path="/tournaments/:tournamentId" element={<><TournamentDetail /><LocationProbe /></>} />
      <Route path="/tournaments" element={<LocationProbe />} />
    </Routes>
  </MemoryRouter>);
}

const baseTournament = { id: 't-1', name: 'Fall Fluke Classic', rules: 'Biggest fish wins.', unit: 'in', starts_on: '2020-01-01', ends_on: '2999-01-01', created_by: 'u1', created_by_name: 'Andre' };

function makeBaseAuth(overrides = {}) {
  return {
    user: { id: 'user-1' },
    isMember: true,
    profile: { display_name: 'Me', avatar_url: '' },
    listNotifications: jest.fn().mockResolvedValue([]),
    markNotificationRead: jest.fn(),
    markAllNotificationsRead: jest.fn(),
    customSpecies: [],
    personalBests: [],
    listTournaments: jest.fn().mockResolvedValue([baseTournament]),
    listTrips: jest.fn().mockResolvedValue([]),
    getTournament: jest.fn().mockResolvedValue(baseTournament),
    listTournamentEntries: jest.fn().mockResolvedValue([]),
    submitTournamentEntry: jest.fn(),
    deleteTournamentEntry: jest.fn(),
    deleteTournament: jest.fn(),
    listLikes: jest.fn().mockResolvedValue([]),
    likeTarget: jest.fn().mockResolvedValue({ error: null }),
    unlikeTarget: jest.fn().mockResolvedValue({ error: null }),
    listTournamentEntryComments: jest.fn().mockResolvedValue([]),
    addTournamentEntryComment: jest.fn(),
    deleteTournamentEntryComment: jest.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  useAuth.mockReturnValue(makeBaseAuth());
});

test('shows a loading state, then the tournament name and rules', async () => {
  renderDetail();
  expect(screen.getByText(/loading the tournament/i)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Fall Fluke Classic' })).toBeInTheDocument());
  expect(screen.getByText('Biggest fish wins.')).toBeInTheDocument();
});

test('shows a not-found state for a missing or removed tournament', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ getTournament: jest.fn().mockResolvedValue(null) }));
  renderDetail();
  expect(await screen.findByText(/doesn't exist/i)).toBeInTheDocument();
});

test('lists entries ranked by size, biggest first', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listTournamentEntries: jest.fn().mockResolvedValue([
      { id: 'e-1', tournament_id: 't-1', user_id: 'user-1', angler_name: 'Andre', species: 'Fluke', size: 20, caught_at: '2026-07-16', photo_url: '' },
      { id: 'e-2', tournament_id: 't-1', user_id: 'user-2', angler_name: 'Kevin', species: 'Fluke', size: 18.25, caught_at: '2026-08-02', photo_url: '' },
    ]),
  }));
  renderDetail();
  const rows = await screen.findAllByRole('button', { name: /Andre|Kevin/ });
  expect(rows[0]).toHaveTextContent('Andre');
  expect(rows[1]).toHaveTextContent('Kevin');
});

test('an entry logged with the header\'s Log a catch goes to submitTournamentEntry and onto the board', async () => {
  const submitTournamentEntry = jest.fn().mockResolvedValue({ error: null, entry: { id: 'e-new', tournament_id: 't-1', user_id: 'user-1', angler_name: 'Me', species: 'Carp', size: 12, caught_at: '2026-03-15', photo_url: '' } });
  useAuth.mockReturnValue(makeBaseAuth({ submitTournamentEntry }));
  renderDetail();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Fall Fluke Classic' })).toBeInTheDocument());
  // No button of its own: the header's Log a catch, with the running tournament ticked.
  expect(screen.queryByRole('button', { name: /log an entry/i })).not.toBeInTheDocument();
  await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Log a catch' }));
  await userEvent.click(await screen.findByRole('checkbox', { name: /fall fluke classic/i }));
  await userEvent.click(screen.getByRole('checkbox', { name: /fish year/i }));

  await userEvent.type(screen.getByRole('combobox'), 'Carp');
  await userEvent.click(screen.getByRole('option', { name: 'Carp' }));
  await userEvent.type(screen.getByLabelText(/length/i), '12');
  await userEvent.click(screen.getByRole('button', { name: /make it official/i }));

  await waitFor(() => expect(submitTournamentEntry).toHaveBeenCalledWith(expect.objectContaining({ tournamentId: 't-1', species: 'Carp', size: 12 })));
  expect(await screen.findByText('Carp')).toBeInTheDocument();
});

test('shows the server error message and keeps the modal open when logging fails', async () => {
  const submitTournamentEntry = jest.fn().mockResolvedValue({ error: new Error('Catch photos must be smaller than 5 MB.') });
  useAuth.mockReturnValue(makeBaseAuth({ submitTournamentEntry }));
  renderDetail();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Fall Fluke Classic' })).toBeInTheDocument());
  await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Log a catch' }));
  await userEvent.click(await screen.findByRole('checkbox', { name: /fall fluke classic/i }));
  await userEvent.click(screen.getByRole('checkbox', { name: /fish year/i }));
  await userEvent.type(screen.getByRole('combobox'), 'Carp');
  await userEvent.type(screen.getByLabelText(/length/i), '12');
  await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
  expect(await screen.findByText(/smaller than 5 mb/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /make it official/i })).toBeInTheDocument();
});

test('the delete-tournament link is only shown to the tournament\'s creator', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ user: { id: 'u1' } }));
  renderDetail();
  expect(await screen.findByRole('button', { name: /delete this tournament/i })).toBeInTheDocument();
});

test('a non-creator does not see the delete-tournament link', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ user: { id: 'someone-else' } }));
  renderDetail();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Fall Fluke Classic' })).toBeInTheDocument());
  expect(screen.queryByRole('button', { name: /delete this tournament/i })).not.toBeInTheDocument();
});

test('the delete-tournament button uses the site\'s danger button style, not a plain link', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ user: { id: 'u1' } }));
  renderDetail();
  expect(await screen.findByRole('button', { name: /delete this tournament/i })).toHaveClass('button', 'button-danger');
});

test('clicking delete this tournament opens an are-you-sure confirmation instead of deleting immediately', async () => {
  const deleteTournament = jest.fn().mockResolvedValue({ error: null });
  useAuth.mockReturnValue(makeBaseAuth({ user: { id: 'u1' }, deleteTournament }));
  renderDetail();
  await userEvent.click(await screen.findByRole('button', { name: /delete this tournament/i }));
  expect(screen.getByRole('heading', { name: /are you sure/i })).toBeInTheDocument();
  expect(deleteTournament).not.toHaveBeenCalled();
});

test('canceling the confirmation leaves the tournament in place', async () => {
  const deleteTournament = jest.fn().mockResolvedValue({ error: null });
  useAuth.mockReturnValue(makeBaseAuth({ user: { id: 'u1' }, deleteTournament }));
  renderDetail();
  await userEvent.click(await screen.findByRole('button', { name: /delete this tournament/i }));
  await userEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
  expect(screen.queryByRole('heading', { name: /are you sure/i })).not.toBeInTheDocument();
  expect(deleteTournament).not.toHaveBeenCalled();
});

test('confirming the deletion navigates back to the tournaments list', async () => {
  const deleteTournament = jest.fn().mockResolvedValue({ error: null });
  useAuth.mockReturnValue(makeBaseAuth({ user: { id: 'u1' }, deleteTournament }));
  renderDetail();
  await userEvent.click(await screen.findByRole('button', { name: /delete this tournament/i }));
  await userEvent.click(screen.getByRole('button', { name: /^delete tournament$/i }));
  expect(deleteTournament).toHaveBeenCalledWith('t-1');
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/tournaments'));
});

test('a failed deletion closes the confirmation instead of leaving it stuck on "Deleting..."', async () => {
  const deleteTournament = jest.fn().mockResolvedValue({ error: new Error('db is down') });
  useAuth.mockReturnValue(makeBaseAuth({ user: { id: 'u1' }, deleteTournament }));
  renderDetail();
  await userEvent.click(await screen.findByRole('button', { name: /delete this tournament/i }));
  await userEvent.click(screen.getByRole('button', { name: /^delete tournament$/i }));
  await waitFor(() => expect(screen.queryByRole('heading', { name: /are you sure/i })).not.toBeInTheDocument());
});

test('passes the ?entry= query param through so the linked entry is highlighted', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listTournamentEntries: jest.fn().mockResolvedValue([
      { id: 'e-1', tournament_id: 't-1', user_id: 'user-1', angler_name: 'Andre', species: 'Fluke', size: 20, caught_at: '2026-07-16', photo_url: '' },
    ]),
  }));
  renderDetail('/tournaments/t-1?entry=e-1');
  await waitFor(() => expect(document.querySelector('.leaderboard-entry.is-shared-highlight')).toBeInTheDocument());
  // Landing here from a notification/share link should open the entry's comments too, not
  // just scroll to and highlight the row.
  expect(screen.getByRole('button', { name: /hide comments/i })).toBeInTheDocument();
  expect(document.querySelector('.leaderboard-detail')).toHaveClass('reveal-in');
});

test('also passes a ?comment= query param through so the specific comment is highlighted', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listTournamentEntries: jest.fn().mockResolvedValue([
      { id: 'e-1', tournament_id: 't-1', user_id: 'user-1', angler_name: 'Andre', species: 'Fluke', size: 20, caught_at: '2026-07-16', photo_url: '' },
    ]),
    listTournamentEntryComments: jest.fn().mockResolvedValue([
      { id: 'c-1', user_id: 'user-2', author_name: 'Kevin', body: 'Great catch!' },
      { id: 'c-2', user_id: 'user-3', author_name: 'Sam', body: 'Huge!' },
    ]),
  }));
  renderDetail('/tournaments/t-1?entry=e-1&comment=c-2');
  await waitFor(() => expect(screen.getByText('Huge!').closest('.comment-row')).toHaveClass('is-shared-highlight'));
  expect(screen.getByText('Great catch!').closest('.comment-row')).not.toHaveClass('is-shared-highlight');
});

// Spot caught (components/SpotCaught.js): an entry whose photo said where it was taken.
describe('spot caught', () => {
  const place = { lat: 40.4612, lng: -73.9977 };
  const entries = () => [
    { id: 'e-1', tournament_id: 't-1', user_id: 'user-1', angler_name: 'Andre', species: 'Fluke', size: 24, caught_at: '2026-06-12', photo_url: '', spot: { id: 's1', user_id: 'user-1', ...place, is_private: false } },
    { id: 'e-2', tournament_id: 't-1', user_id: 'user-2', angler_name: 'Kevin', species: 'Fluke', size: 22, caught_at: '2026-06-13', photo_url: '' },
  ];
  const rowOf = (name) => screen.getByText(name).closest('.leaderboard-entry');
  const openRow = async (name) => userEvent.click((await screen.findByText(name)).closest('button'));

  test('the board is asked for with its spots', async () => {
    const auth = makeBaseAuth({ listTournamentEntries: jest.fn().mockResolvedValue(entries()) });
    useAuth.mockReturnValue(auth);
    renderDetail();
    await screen.findByText('Kevin');
    expect(auth.listTournamentEntries).toHaveBeenCalledWith('t-1', { spots: true });
  });

  test('an opened entry with a spot wears the label; one without has none', async () => {
    useAuth.mockReturnValue(makeBaseAuth({ listTournamentEntries: jest.fn().mockResolvedValue(entries()) }));
    renderDetail();
    await openRow('Andre');
    await openRow('Kevin');
    expect(rowOf('Andre').querySelector('.spot-caught')).toHaveTextContent(/^Spot caught$/);
    expect(rowOf('Kevin').querySelector('.spot-caught')).toBeNull();
  });

  test('its poster can keep it private from here, and the entry says so', async () => {
    const setCatchSpotPrivate = jest.fn(async (spot, isPrivate) => ({ error: null, change: { userId: 'user-1', lat: spot.lat, lng: spot.lng, isPrivate } }));
    useAuth.mockReturnValue(makeBaseAuth({ listTournamentEntries: jest.fn().mockResolvedValue(entries()), setCatchSpotPrivate }));
    renderDetail();
    await openRow('Andre');
    await userEvent.click(rowOf('Andre').querySelector('.spot-caught'));
    expect(screen.getByRole('dialog', { name: "Spot caught: Andre's Fluke" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /keep this spot private/i }));

    expect(setCatchSpotPrivate).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), true);
    await waitFor(() => expect(rowOf('Andre').querySelector('.spot-caught')).toHaveTextContent(/private/i));
  });

  test('an entry logged with its weather wears that too, and it opens', async () => {
    const weather = { id: 'w1', user_id: 'kev', day: '2026-01-11', hour: 9, tempF: 38.2, highF: 41, lowF: 30, windMph: 12, gustMph: 20, windDir: 315, cloudPct: 100, code: 3, rainIn: 0, pressureHpa: 1021.4, pressureChange: 1.6 };
    const rows = entries();
    rows[0] = { ...rows[0], weather };
    rows[1] = { ...rows[1], weather: { ...weather, id: 'w2' } };
    useAuth.mockReturnValue(makeBaseAuth({ listTournamentEntries: jest.fn().mockResolvedValue(rows) }));
    renderDetail();
    await openRow('Andre');
    await openRow('Kevin');
    expect(rowOf('Andre').querySelector('.catch-weather')).toHaveTextContent(/^38°F · Overcast$/);
    expect(rowOf('Andre').querySelector('.spot-caught')).toHaveTextContent(/^Spot caught$/);
    // Kevin's has the weather and no spot.
    expect(rowOf('Kevin').querySelector('.catch-weather')).toHaveTextContent(/^38°F · Overcast$/);
    expect(rowOf('Kevin').querySelector('.spot-caught')).toBeNull();
    await userEvent.click(rowOf('Kevin').querySelector('.catch-weather'));
    expect(screen.getByRole('dialog', { name: "Weather: Kevin's Fluke" })).toBeInTheDocument();
  });
});

test('an entry logged from the header goes straight on the board in its place, and Undo takes it off', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ listTournamentEntries: jest.fn().mockResolvedValue([{ id: 'e-1', tournament_id: 't-1', user_id: 'u2', angler_name: 'Kevin', species: 'Fluke', size: 20, photo_url: '' }]) }));
  renderDetail();
  await screen.findByText('Kevin');
  const entry = { id: 'e-9', tournament_id: 't-1', user_id: 'user-1', angler_name: 'Andre', species: 'Fluke', size: 24, photo_url: '' };
  act(() => announceCatches('logged', [{ key: 'tournament:t-1', label: 'Fall Fluke Classic', result: { entry } }, { key: 'tournament:other', label: 'Another', result: { entry: { ...entry, id: 'e-10' } } }]));
  await screen.findByText('Andre');
  // Biggest first: 24 inches goes above 20, and the other tournament's entry isn't here at all.
  const names = [...document.querySelectorAll('.tournament-entry-row, .leaderboard-row, tr, li')].map((node) => node.textContent).filter((text) => /Andre|Kevin/.test(text));
  expect(names.findIndex((text) => text.includes('Andre'))).toBeLessThan(names.findIndex((text) => text.includes('Kevin')));
  act(() => announceCatches('undone', [{ key: 'tournament:t-1', label: 'Fall Fluke Classic', result: { entry } }]));
  await waitFor(() => expect(screen.queryByText('Andre')).toBeNull());
  expect(screen.getByText('Kevin')).toBeInTheDocument();
});
