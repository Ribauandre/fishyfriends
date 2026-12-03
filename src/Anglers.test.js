import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Anglers from './Anglers';
import { useAuth } from './context/AuthContext';
import { announceCatches } from './utils/catchEvents';

jest.mock('./context/AuthContext', () => ({ useAuth: jest.fn() }));

function renderAnglers(route = '/anglers') {
  return render(<MemoryRouter initialEntries={[route]}><Anglers /></MemoryRouter>);
}

const roster = [
  { profile: { id: 'user-1', display_name: 'Andre', home_water: 'Raritan Bay', favorite_species: 'Striped Bass' }, personalBests: [{ id: 'pb-1', species: 'Striped Bass', size_label: '38 in', caught_at: '2026-06-12', photo_url: '' }] },
  { profile: { id: 'user-2', display_name: 'Kevin', home_water: 'Delaware River', favorite_species: 'Steelhead' }, personalBests: [{ id: 'pb-2', species: 'Steelhead', size_label: '30 in', caught_at: '2026-01-16', photo_url: '' }] },
];

function makeBaseAuth(overrides = {}) {
  return {
    user: { id: 'user-1' },
    listAnglers: jest.fn().mockResolvedValue(roster),
    deletePersonalBest: jest.fn(),
    uploadPersonalBest: jest.fn(),
    listFishYearCatches: jest.fn().mockResolvedValue([]),
    listComments: jest.fn().mockResolvedValue([]),
    addComment: jest.fn(),
    deleteComment: jest.fn(),
    listLikes: jest.fn().mockResolvedValue([]),
    likeTarget: jest.fn().mockResolvedValue({ error: null }),
    unlikeTarget: jest.fn().mockResolvedValue({ error: null }),
    ...overrides,
  };
}

beforeEach(() => {
  useAuth.mockReturnValue(makeBaseAuth());
});

test('shows a loading state, then every angler once the roster resolves', async () => {
  renderAnglers();
  expect(screen.getByText(/rounding up the crew/i)).toBeInTheDocument();
  expect(await screen.findByText('Andre')).toBeInTheDocument();
  expect(screen.getByText('Kevin')).toBeInTheDocument();
});

test('marks the current user\'s own card', async () => {
  renderAnglers();
  const card = (await screen.findByText('Andre')).closest('.angler-card');
  expect(card).toHaveClass('is-you');
  const othersCard = screen.getByText('Kevin').closest('.angler-card');
  expect(othersCard).not.toHaveClass('is-you');
});

test('search filters by angler name', async () => {
  renderAnglers();
  await screen.findByText('Andre');
  await userEvent.type(screen.getByPlaceholderText(/search by name/i), 'kevin');
  expect(screen.queryByText('Andre')).not.toBeInTheDocument();
  expect(screen.getByText('Kevin')).toBeInTheDocument();
});

test('search filters by home water', async () => {
  renderAnglers();
  await screen.findByText('Andre');
  await userEvent.type(screen.getByPlaceholderText(/search by name/i), 'delaware');
  expect(screen.getByText('Kevin')).toBeInTheDocument();
  expect(screen.queryByText('Andre')).not.toBeInTheDocument();
});

test('search filters by a personal best species', async () => {
  renderAnglers();
  await screen.findByText('Andre');
  await userEvent.type(screen.getByPlaceholderText(/search by name/i), 'steelhead');
  expect(screen.getByText('Kevin')).toBeInTheDocument();
  expect(screen.queryByText('Andre')).not.toBeInTheDocument();
});

test('shows a friendly message when nothing matches the search', async () => {
  renderAnglers();
  await screen.findByText('Andre');
  await userEvent.type(screen.getByPlaceholderText(/search by name/i), 'nobody has this water');
  expect(screen.getByText(/nobody matches that/i)).toBeInTheDocument();
});

async function expandCard(name) {
  await userEvent.click(screen.getByText(name).closest('.angler-card-head'));
}

test('personal bests are collapsed by default, with a count on the card header', async () => {
  renderAnglers();
  await screen.findByText('Andre');
  const andreCard = screen.getByText('Andre').closest('.angler-card');
  expect(andreCard.querySelector('.personal-best-tag')).not.toBeInTheDocument();
  expect(andreCard).toHaveTextContent('1 PB');
  expect(andreCard.querySelector('.angler-card-head')).toHaveAttribute('aria-expanded', 'false');
});

test('tapping a card expands it to show personal bests', async () => {
  renderAnglers();
  await screen.findByText('Andre');
  await expandCard('Andre');
  const andreCard = screen.getByText('Andre').closest('.angler-card');
  expect(within(andreCard).getByText('Striped Bass')).toBeInTheDocument();
  expect(screen.getAllByText(/personal best/i).length).toBeGreaterThan(0);
  expect(andreCard.querySelector('.angler-card-bests')).toHaveClass('reveal-in');
});

test('only the owner\'s personal best gets a Delete option', async () => {
  renderAnglers();
  await screen.findByText('Andre');
  await expandCard('Andre');
  await expandCard('Kevin');
  const menus = await screen.findAllByRole('button', { name: /more options/i });
  await userEvent.click(menus[0]); // Andre's own card — user-1 is viewing
  expect(screen.getByRole('menuitem', { name: /delete/i })).toBeInTheDocument();
  await userEvent.click(menus[0]); // close it
  await userEvent.click(menus[1]); // Kevin's card
  expect(screen.queryByRole('menuitem', { name: /delete/i })).not.toBeInTheDocument();
});

test('deleting a personal best removes it from the current user\'s card only', async () => {
  const deletePersonalBest = jest.fn().mockResolvedValue({ error: null });
  useAuth.mockReturnValue(makeBaseAuth({ deletePersonalBest }));
  renderAnglers();
  await screen.findByText('Andre');
  await expandCard('Andre');
  const menus = await screen.findAllByRole('button', { name: /more options/i });
  await userEvent.click(menus[0]);
  await userEvent.click(screen.getByRole('menuitem', { name: /delete/i }));
  expect(deletePersonalBest).toHaveBeenCalledWith('pb-1');
  await waitFor(() => expect(screen.getByText('Andre').closest('.angler-card')).toHaveTextContent(/no personal bests logged yet/i));
});

test('tapping a personal best photo opens a lightbox, and closing it works', async () => {
  const rosterWithPhoto = [
    { profile: { id: 'user-1', display_name: 'Andre', home_water: 'Raritan Bay' }, personalBests: [{ id: 'pb-1', species: 'Striped Bass', size_label: '38 in', caught_at: '2026-06-12', photo_url: 'https://example.com/bass.jpg' }] },
  ];
  useAuth.mockReturnValue(makeBaseAuth({ listAnglers: jest.fn().mockResolvedValue(rosterWithPhoto) }));
  renderAnglers();
  await screen.findByText('Andre');
  await expandCard('Andre');
  await userEvent.click(screen.getByRole('button', { name: /expand andre's striped bass photo/i }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /close expanded image/i }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('a ?best= query param auto-expands and highlights the matching card', async () => {
  renderAnglers('/anglers?best=pb-2');
  await screen.findByText('Andre');
  await waitFor(() => expect(document.querySelector('.angler-best.is-shared-highlight')).toBeInTheDocument());
  const kevinCard = screen.getByText('Kevin').closest('.angler-card');
  expect(kevinCard.querySelector('.angler-card-head')).toHaveAttribute('aria-expanded', 'true');
  expect(kevinCard.querySelector('.angler-best')).toHaveClass('is-shared-highlight');
  // Landing here from a notification/share link should open the comments on that specific
  // best, not just scroll to the card.
  expect(within(kevinCard.querySelector('.angler-best')).getByRole('button', { name: /hide comments/i })).toBeInTheDocument();
});

test('also passes a ?comment= query param through so the specific comment is highlighted', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listComments: jest.fn().mockResolvedValue([
      { id: 'c-1', user_id: 'user-3', author_name: 'Andre', body: 'Nice fish!' },
      { id: 'c-2', user_id: 'user-4', author_name: 'Sam', body: 'Beat that.' },
    ]),
  }));
  renderAnglers('/anglers?best=pb-2&comment=c-2');
  await screen.findByText('Andre');
  await waitFor(() => expect(screen.getByText('Beat that.').closest('.comment-row')).toHaveClass('is-shared-highlight'));
  expect(screen.getByText('Nice fish!').closest('.comment-row')).not.toHaveClass('is-shared-highlight');
});

test('logging and the species checklist live on Profile now; Crew links there', async () => {
  renderAnglers();
  await screen.findByText('Andre');
  expect(screen.queryByRole('button', { name: /log a personal best/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /species checklist/i })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /your personal bests/i })).toHaveAttribute('href', '/profile#personal-bests');
});

// Spot caught (components/SpotCaught.js): a personal best whose photo said where it was taken.
describe('spot caught', () => {
  const place = { lat: 40.4612, lng: -73.9977 };
  const spotted = () => [
    { profile: { id: 'user-1', display_name: 'Andre', home_water: 'Raritan Bay', favorite_species: '' }, personalBests: [
      { id: 'pb-1', user_id: 'user-1', species: 'Striped Bass', size_label: '38 in', caught_at: '2026-06-12', photo_url: '', spot: { id: 's1', user_id: 'user-1', ...place, is_private: false } },
      { id: 'pb-3', user_id: 'user-1', species: 'Bluefish', size_label: '30 in', caught_at: '2026-06-12', photo_url: '', spot: { id: 's3', user_id: 'user-1', ...place, is_private: false } },
    ] },
    { profile: { id: 'user-2', display_name: 'Kevin', home_water: 'Delaware River', favorite_species: '' }, personalBests: [
      { id: 'pb-2', user_id: 'user-2', species: 'Steelhead', size_label: '30 in', caught_at: '2026-01-16', photo_url: '', spot: { id: 's2', user_id: 'user-2', lat: 41.5, lng: -75.1, is_private: false } },
      { id: 'pb-4', user_id: 'user-2', species: 'Walleye', size_label: '24 in', caught_at: '2026-02-16', photo_url: '' },
    ] },
  ];
  const bestOf = (species) => screen.getByText(species).closest('.angler-best');
  const labelOn = (species) => bestOf(species).querySelector('.spot-caught');
  const openCard = async (name) => userEvent.click((await screen.findByText(name)).closest('button'));

  test('the roster is asked for with its spots', async () => {
    const auth = makeBaseAuth({ listAnglers: jest.fn().mockResolvedValue(spotted()) });
    useAuth.mockReturnValue(auth);
    renderAnglers();
    await screen.findByText('Kevin');
    expect(auth.listAnglers).toHaveBeenCalledWith({ spots: true });
  });

  test('a best with a spot wears the label, and opens it; one without has none', async () => {
    useAuth.mockReturnValue(makeBaseAuth({ listAnglers: jest.fn().mockResolvedValue(spotted()) }));
    renderAnglers();
    await openCard('Kevin');
    expect(labelOn('Steelhead')).toHaveTextContent(/^Spot caught$/);
    expect(labelOn('Walleye')).toBeNull();
    await userEvent.click(labelOn('Steelhead'));
    const dialog = screen.getByRole('dialog', { name: "Spot caught: Kevin's Steelhead" });
    expect(dialog).toHaveTextContent('41.50000° N, 75.10000° W');
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  test('a best logged with its weather wears that too, with a spot or without one', async () => {
    const weather = { id: 'w1', user_id: 'kev', day: '2026-01-11', hour: 9, tempF: 38.2, highF: 41, lowF: 30, windMph: 12, gustMph: 20, windDir: 315, cloudPct: 100, code: 3, rainIn: 0, pressureHpa: 1021.4, pressureChange: 1.6 };
    const roster = spotted();
    roster[1].personalBests[0] = { ...roster[1].personalBests[0], weather };
    roster[1].personalBests[1] = { ...roster[1].personalBests[1], weather: { ...weather, id: 'w2' } };
    useAuth.mockReturnValue(makeBaseAuth({ listAnglers: jest.fn().mockResolvedValue(roster) }));
    renderAnglers();
    await openCard('Kevin');
    const weatherOn = (species) => bestOf(species).querySelector('.catch-weather');
    expect(weatherOn('Steelhead')).toHaveTextContent(/^38°F · Overcast$/);
    expect(labelOn('Steelhead')).toHaveTextContent(/^Spot caught$/);
    expect(weatherOn('Walleye')).toHaveTextContent(/^38°F · Overcast$/);
    expect(labelOn('Walleye')).toBeNull();
    await userEvent.click(weatherOn('Walleye'));
    expect(screen.getByRole('dialog', { name: "Weather: Kevin's Walleye" })).toBeInTheDocument();
  });

  test('keeping my spot private marks each of my bests from that place', async () => {
    const setCatchSpotPrivate = jest.fn(async (spot, isPrivate) => ({ error: null, change: { userId: 'user-1', lat: spot.lat, lng: spot.lng, isPrivate } }));
    useAuth.mockReturnValue(makeBaseAuth({ listAnglers: jest.fn().mockResolvedValue(spotted()), setCatchSpotPrivate }));
    renderAnglers();
    await openCard('Andre');
    await openCard('Kevin');
    await userEvent.click(labelOn('Striped Bass'));
    await userEvent.click(screen.getByRole('checkbox', { name: /keep this spot private/i }));

    await waitFor(() => expect(labelOn('Striped Bass')).toHaveTextContent(/private/i));
    expect(labelOn('Bluefish')).toHaveTextContent(/private/i);
    expect(labelOn('Steelhead')).not.toHaveTextContent(/private/i);
  });

  test('taking it off removes the label from my bests there, and leaves the bests', async () => {
    const removeCatchSpot = jest.fn(async (spot) => ({ error: null, change: { userId: 'user-1', lat: spot.lat, lng: spot.lng, removed: true } }));
    useAuth.mockReturnValue(makeBaseAuth({ listAnglers: jest.fn().mockResolvedValue(spotted()), removeCatchSpot }));
    renderAnglers();
    await openCard('Andre');
    await userEvent.click(labelOn('Bluefish'));
    await userEvent.click(screen.getByRole('button', { name: /take the spot off/i }));

    await waitFor(() => expect(labelOn('Bluefish')).toBeNull());
    expect(labelOn('Striped Bass')).toBeNull();
    expect(bestOf('Striped Bass')).toBeInTheDocument();
  });
});

test('a personal best logged from the header goes into your own row, in the place of the one it replaced', async () => {
  renderAnglers();
  const mine = () => screen.getByText('Andre').closest('.angler-card').querySelector('.angler-best-count').textContent;
  const kevins = () => screen.getByText('Kevin').closest('.angler-card').querySelector('.angler-best-count').textContent;
  await screen.findByText('Andre');
  expect(mine()).toBe('1 PB');
  const said = (bestEntry) => [{ key: 'personalBest', label: 'Personal best', result: { bestEntry } }];
  act(() => announceCatches('logged', said({ id: 'pb-9', user_id: 'user-1', species: 'Fluke', size_label: '22 in', caught_at: '2026-07-01', photo_url: '' })));
  await waitFor(() => expect(mine()).toBe('2 PBs'));
  // The same best written over (a bigger striper): still two, not three.
  act(() => announceCatches('logged', said({ id: 'pb-1', user_id: 'user-1', species: 'Striped Bass', size_label: '41 in', caught_at: '2026-07-02', photo_url: '' })));
  expect(mine()).toBe('2 PBs');
  act(() => announceCatches('undone', said({ id: 'pb-9' })));
  await waitFor(() => expect(mine()).toBe('1 PB'));
  // Nobody else's row is touched.
  expect(kevins()).toBe('1 PB');
});
