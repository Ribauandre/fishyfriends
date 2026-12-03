import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import FishYear from './FishYear';
import { useAuth } from './context/AuthContext';
import Navbar from './components/Navbar';
import { announceCatches } from './utils/catchEvents';

jest.mock('./context/AuthContext', () => ({ useAuth: jest.fn() }));

// The board opens on the month it is; `today` says which that is (the page's own is the viewer's date).
// The header is rendered above it, as in the app: its Log a catch is the only one, and the page
// has none of its own.
function renderFishYear(route = '/fish-year', today) {
  return render(<MemoryRouter initialEntries={[route]}><Navbar /><FishYear {...(today ? { today } : {})} /></MemoryRouter>);
}
const headerLogButton = () => within(screen.getByRole('banner')).getByRole('button', { name: 'Log a catch' });

// Opens every month that has catches, whatever month the test happens to run in.
async function openEveryMonth() {
  for (const header of document.querySelectorAll('.month-card-header[aria-expanded="false"]')) await userEvent.click(header);
}

function makeBaseAuth() {
  return {
    user: { id: 'user-1' },
    isMember: true,
    profile: { display_name: 'Me', avatar_url: '' },
    listNotifications: jest.fn().mockResolvedValue([]),
    markNotificationRead: jest.fn(),
    markAllNotificationsRead: jest.fn(),
    customSpecies: [],
    personalBests: [],
    listTournaments: jest.fn().mockResolvedValue([]),
    listTrips: jest.fn().mockResolvedValue([]),
    listFishYearCatches: jest.fn().mockResolvedValue([]),
    logFishYearCatch: jest.fn(),
    deleteFishYearCatch: jest.fn(),
    listLikes: jest.fn().mockResolvedValue([]),
    likeTarget: jest.fn().mockResolvedValue({ error: null }),
    unlikeTarget: jest.fn().mockResolvedValue({ error: null }),
    listFishYearComments: jest.fn().mockResolvedValue([]),
    addFishYearComment: jest.fn(),
    deleteFishYearComment: jest.fn(),
  };
}
beforeEach(() => {
  useAuth.mockReturnValue(makeBaseAuth());
});

test('shows a loading state, then the board once catches resolve', async () => {
  renderFishYear();
  expect(screen.getByText(/loading the board/i)).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
});

test('marks a month as caught only for the current user\'s own catches', async () => {
  useAuth.mockReturnValue({
    ...makeBaseAuth(),
    listFishYearCatches: jest.fn().mockResolvedValue([
      { id: 'fy-1', user_id: 'user-1', month: 'March', species: 'Bass', angler_name: 'Me', caught_at: '2026-03-01', photo_url: '' },
      { id: 'fy-2', user_id: 'someone-else', month: 'June', species: 'Trout', angler_name: 'Kevin', caught_at: '2026-06-01', photo_url: '' },
    ]),
  });
  renderFishYear();
  await waitFor(() => expect(screen.getByText('1 of 12 months caught')).toBeInTheDocument());
  // March (mine) is caught; June (someone else's) should not count toward my personal board.
  expect(screen.getByText('Mar').closest('.year-month')).toHaveClass('is-caught');
  expect(screen.getByText('Jun').closest('.year-month')).toHaveClass('is-missing');
});

test('the page has no Log a catch of its own; the header\'s opens the form with fields in Photo, Date, Species order', async () => {
  renderFishYear();
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
  expect(screen.getAllByRole('button', { name: /log a catch/i })).toHaveLength(1);
  await userEvent.click(headerLogButton());
  const labels = screen.getAllByText(/^(Photo|Date|Species)$/).map((el) => el.textContent);
  expect(labels).toEqual(['Photo', 'Date', 'Species']);
});

test('submitting logs the catch with the month derived from the date, and adds it to the board', async () => {
  const logFishYearCatch = jest.fn().mockResolvedValue({ error: null, catchEntry: { id: 'fy-new', user_id: 'user-1', month: 'March', species: 'Carp', angler_name: 'Me', caught_at: '2026-03-15', photo_url: '' } });
  useAuth.mockReturnValue({ ...makeBaseAuth(), logFishYearCatch });
  renderFishYear();
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
  await userEvent.click(headerLogButton());

  const dateInput = document.querySelector('.catch-modal input[type="date"]');
  await userEvent.clear(dateInput);
  await userEvent.type(dateInput, '2026-03-15');
  await userEvent.type(screen.getByRole('combobox'), 'Carp');
  await userEvent.click(screen.getByRole('option', { name: 'Carp' }));
  await userEvent.click(screen.getByRole('button', { name: /make it official/i }));

  await waitFor(() => expect(logFishYearCatch).toHaveBeenCalledWith(expect.objectContaining({
    year: 2026,
    month: 'March',
    species: 'Carp',
    caughtAt: '2026-03-15',
  })));
  await waitFor(() => expect(screen.queryByRole('button', { name: /make it official/i })).not.toBeInTheDocument());
  expect(screen.getByRole('dialog', { name: /catch logged/i })).toHaveTextContent(/fish year 2026/i);
  await userEvent.click(screen.getByRole('button', { name: /^done/i }));
  // The month it landed in opens on the board, so the fish is seen to have arrived.
  expect(screen.getByText('March').closest('.month-card-header')).toHaveAttribute('aria-expanded', 'true');
  expect(document.querySelector('.catch-card-species')).toHaveTextContent('Carp');
});

test('shows the server error message and keeps the modal open when logging fails', async () => {
  const logFishYearCatch = jest.fn().mockResolvedValue({ error: new Error('Catch photos must be smaller than 5 MB.') });
  useAuth.mockReturnValue({ ...makeBaseAuth(), logFishYearCatch });
  renderFishYear();
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
  await userEvent.click(headerLogButton());
  await userEvent.type(screen.getByRole('combobox'), 'Carp');
  await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
  expect(await screen.findByText(/smaller than 5 mb/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /make it official/i })).toBeInTheDocument();
});

test('a rapid double-tap on the submit button only logs the catch once', async () => {
  let resolveLog;
  const logFishYearCatch = jest.fn(() => new Promise((resolve) => { resolveLog = resolve; }));
  useAuth.mockReturnValue({ ...makeBaseAuth(), logFishYearCatch });
  renderFishYear();
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
  await userEvent.click(headerLogButton());
  await userEvent.type(screen.getByRole('combobox'), 'Carp');
  await userEvent.click(screen.getByRole('option', { name: 'Carp' }));

  const submitButton = screen.getByRole('button', { name: /make it official/i });
  userEvent.click(submitButton);
  userEvent.click(submitButton);
  expect(logFishYearCatch).toHaveBeenCalledTimes(1);

  resolveLog({ error: null, catchEntry: { id: 'fy-new', user_id: 'user-1', month: 'March', species: 'Carp', angler_name: 'Me', caught_at: '2026-03-15', photo_url: '' } });
  await waitFor(() => expect(screen.queryByRole('button', { name: /make it official/i })).not.toBeInTheDocument());
});

test('bulks multiple catches from the same angler in one month into a single expandable entry', async () => {
  useAuth.mockReturnValue({
    ...makeBaseAuth(),
    listFishYearCatches: jest.fn().mockResolvedValue([
      { id: 'fy-1', user_id: 'user-2', month: 'January', species: 'Bass', angler_name: 'Kevin', caught_at: '2026-01-05', photo_url: '' },
      { id: 'fy-2', user_id: 'user-2', month: 'January', species: 'Trout', angler_name: 'Kevin', caught_at: '2026-01-12', photo_url: '' },
    ]),
  });
  renderFishYear();
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
  await openEveryMonth();
  expect(screen.getByText('2 fish logged this month')).toBeInTheDocument();
  expect(screen.queryByText('Bass')).not.toBeInTheDocument();
  expect(screen.queryByText('Trout')).not.toBeInTheDocument();
});

test('tapping the bulked entry expands it to show each individual catch', async () => {
  useAuth.mockReturnValue({
    ...makeBaseAuth(),
    listFishYearCatches: jest.fn().mockResolvedValue([
      { id: 'fy-1', user_id: 'user-2', month: 'January', species: 'Bass', angler_name: 'Kevin', caught_at: '2026-01-05', photo_url: '' },
      { id: 'fy-2', user_id: 'user-2', month: 'January', species: 'Trout', angler_name: 'Kevin', caught_at: '2026-01-12', photo_url: '' },
    ]),
  });
  renderFishYear();
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
  await openEveryMonth();
  const groupToggle = screen.getByRole('button', { name: /2 fish logged this month/i });
  expect(groupToggle).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(groupToggle);
  expect(groupToggle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Bass')).toBeInTheDocument();
  expect(screen.getByText('Trout')).toBeInTheDocument();
});

test('does not bulk catches from different anglers logged in the same month', async () => {
  useAuth.mockReturnValue({
    ...makeBaseAuth(),
    listFishYearCatches: jest.fn().mockResolvedValue([
      { id: 'fy-1', user_id: 'user-2', month: 'January', species: 'Bass', angler_name: 'Kevin', caught_at: '2026-01-05', photo_url: '' },
      { id: 'fy-2', user_id: 'user-3', month: 'January', species: 'Trout', angler_name: 'Sam', caught_at: '2026-01-12', photo_url: '' },
    ]),
  });
  renderFishYear();
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
  await openEveryMonth();
  expect(screen.getByText('Bass')).toBeInTheDocument();
  expect(screen.getByText('Trout')).toBeInTheDocument();
  expect(screen.queryByText(/fish logged this month/i)).not.toBeInTheDocument();
});

test('a ?catch= deep link into a bulked entry auto-expands the group and highlights that catch', async () => {
  useAuth.mockReturnValue({
    ...makeBaseAuth(),
    listFishYearCatches: jest.fn().mockResolvedValue([
      { id: 'fy-1', user_id: 'user-2', month: 'March', species: 'Bass', angler_name: 'Kevin', caught_at: '2026-03-05', photo_url: '' },
      { id: 'fy-2', user_id: 'user-2', month: 'March', species: 'Trout', angler_name: 'Kevin', caught_at: '2026-03-12', photo_url: '' },
    ]),
  });
  renderFishYear('/fish-year?catch=fy-2');
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
  expect(screen.getByText('Bass')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText('Trout').closest('.catch-card')).toHaveClass('is-shared-highlight'));
  expect(screen.getByText('Bass').closest('.catch-card')).not.toHaveClass('is-shared-highlight');
});

test('passes the ?catch= query param through so the linked catch is highlighted and its comments open', async () => {
  useAuth.mockReturnValue({
    ...makeBaseAuth(),
    listFishYearCatches: jest.fn().mockResolvedValue([
      { id: 'fy-1', user_id: 'user-1', month: 'March', species: 'Bass', angler_name: 'Me', caught_at: '2026-03-01', photo_url: '' },
    ]),
  });
  renderFishYear('/fish-year?catch=fy-1');
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
  await waitFor(() => expect(document.querySelector('.catch-card.is-shared-highlight')).toBeInTheDocument());
  // A notification/share link about this specific catch should land on its comments open,
  // not just scrolled to the card — otherwise "take me to the comment" only gets you halfway.
  expect(screen.getByRole('button', { name: /hide comments/i })).toBeInTheDocument();
});

test('also passes a ?comment= query param through so the specific comment is highlighted', async () => {
  useAuth.mockReturnValue({
    ...makeBaseAuth(),
    listFishYearCatches: jest.fn().mockResolvedValue([
      { id: 'fy-1', user_id: 'user-1', month: 'March', species: 'Bass', angler_name: 'Me', caught_at: '2026-03-01', photo_url: '' },
    ]),
    listFishYearComments: jest.fn().mockResolvedValue([
      { id: 'c-1', user_id: 'user-2', author_name: 'Kevin', body: 'Nice bass!' },
      { id: 'c-2', user_id: 'user-3', author_name: 'Sam', body: 'Wow!' },
    ]),
  });
  renderFishYear('/fish-year?catch=fy-1&comment=c-2');
  await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByText('Wow!').closest('.comment-row')).toHaveClass('is-shared-highlight'));
  expect(screen.getByText('Nice bass!').closest('.comment-row')).not.toHaveClass('is-shared-highlight');
});

describe('streak badge', () => {
  afterEach(() => { jest.useRealTimers(); });

  test('shows no badge when the best streak is under 2 months', async () => {
    useAuth.mockReturnValue({
      ...makeBaseAuth(),
      listFishYearCatches: jest.fn().mockResolvedValue([
        { id: 'fy-1', user_id: 'user-1', month: 'March', species: 'Bass', angler_name: 'Me', caught_at: '2026-03-01', photo_url: '' },
      ]),
    });
    renderFishYear();
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    expect(document.querySelector('.personal-year-board .status-badge')).not.toBeInTheDocument();
  });

  test('shows a muted "best streak" badge once that run has ended', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-09-15'));
    useAuth.mockReturnValue({
      ...makeBaseAuth(),
      listFishYearCatches: jest.fn().mockResolvedValue([
        { id: 'fy-1', user_id: 'user-1', month: 'January', species: 'Bass', angler_name: 'Me', caught_at: '2026-01-05', photo_url: '' },
        { id: 'fy-2', user_id: 'user-1', month: 'February', species: 'Trout', angler_name: 'Me', caught_at: '2026-02-05', photo_url: '' },
        { id: 'fy-3', user_id: 'user-1', month: 'March', species: 'Carp', angler_name: 'Me', caught_at: '2026-03-05', photo_url: '' },
      ]),
    });
    renderFishYear();
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    expect(screen.getByText('BEST STREAK: 3')).toBeInTheDocument();
  });

  test('shows an active mint "N-month streak" badge when the current streak matches the best', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-09-15'));
    useAuth.mockReturnValue({
      ...makeBaseAuth(),
      listFishYearCatches: jest.fn().mockResolvedValue([
        { id: 'fy-1', user_id: 'user-1', month: 'July', species: 'Bass', angler_name: 'Me', caught_at: '2026-07-05', photo_url: '' },
        { id: 'fy-2', user_id: 'user-1', month: 'August', species: 'Trout', angler_name: 'Me', caught_at: '2026-08-05', photo_url: '' },
        { id: 'fy-3', user_id: 'user-1', month: 'September', species: 'Carp', angler_name: 'Me', caught_at: '2026-09-05', photo_url: '' },
      ]),
    });
    renderFishYear();
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    const badge = screen.getByText('3-MONTH STREAK');
    expect(badge).toBeInTheDocument();
    expect(badge).not.toHaveClass('status-badge-muted');
  });
});

describe('the board\'s months', () => {
  const crew = [
    { id: 'fy-1', user_id: 'user-2', month: 'January', species: 'Bass', angler_name: 'Kevin', caught_at: '2026-01-05', photo_url: '' },
    { id: 'fy-2', user_id: 'user-3', month: 'December', species: 'Tautog', angler_name: 'Sam', caught_at: '2026-12-01', photo_url: '' },
  ];
  const header = (month) => screen.getByText(month).closest('.month-card-header');

  test('the month it is opens by itself; the rest wait for a tap', async () => {
    useAuth.mockReturnValue({ ...makeBaseAuth(), listFishYearCatches: jest.fn().mockResolvedValue(crew) });
    renderFishYear('/fish-year', '2026-12-03');
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    expect(header('December')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Tautog')).toBeInTheDocument();
    expect(header('January')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Bass')).not.toBeInTheDocument();
    await userEvent.click(header('January'));
    expect(screen.getByText('Bass')).toBeInTheDocument();
  });

  test('the board runs from the month it is back to January, with the months still to come after', async () => {
    useAuth.mockReturnValue({ ...makeBaseAuth(), listFishYearCatches: jest.fn().mockResolvedValue(crew) });
    const names = () => [...document.querySelectorAll('.month-card .month-name strong')].map((node) => node.textContent);
    const first = renderFishYear('/fish-year', '2026-12-03');
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    expect(names()).toEqual(['December', 'November', 'October', 'September', 'August', 'July', 'June', 'May', 'April', 'March', 'February', 'January']);
    first.unmount();
    renderFishYear('/fish-year', '2026-03-10');
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    expect(names()).toEqual(['March', 'February', 'January', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
    // Each still wears its own number.
    expect(screen.getByText('March').closest('.month-card-header')).toHaveTextContent('03');
  });

  // A fish logged once can also be a personal best, a tournament entry and a trip's catch.
  // Deleting it from the board asks about the rest rather than leaving three more to find.
  test('deleting a catch of yours that counts elsewhere asks first, and "everywhere" takes it off the others', async () => {
    const mine = { id: 'fy-9', user_id: 'user-1', month: 'December', species: 'Striped Bass', angler_name: 'Me', caught_at: '2026-12-01', photo_url: '', fish_id: 'fish-9' };
    const deleteFishYearCatch = jest.fn().mockResolvedValue({ error: null });
    const removeFishPlace = jest.fn().mockResolvedValue({ error: null });
    const listFishPlaces = jest.fn().mockResolvedValue([
      { kind: 'fishYear', id: 'fy-9', label: 'Fish Year 2026' }, { kind: 'personalBest', id: 'pb-9', label: 'Personal bests' }, { kind: 'trip', id: 'c-9', label: 'Montauk run' },
    ]);
    useAuth.mockReturnValue({ ...makeBaseAuth(), listFishYearCatches: jest.fn().mockResolvedValue([mine]), deleteFishYearCatch, listFishPlaces, removeFishPlace });
    renderFishYear('/fish-year', '2026-12-03');
    const card = (await screen.findByText('Striped Bass', { selector: '.catch-card-species' })).closest('.catch-card');
    await userEvent.click(within(card).getByRole('button', { name: /more options/i }));
    await userEvent.click(within(card).getByRole('menuitem', { name: 'Delete' }));

    const dialog = await screen.findByRole('dialog', { name: /delete this catch/i });
    expect(deleteFishYearCatch).not.toHaveBeenCalled();
    expect(within(dialog).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Personal bests', 'Montauk run']);
    await userEvent.click(within(dialog).getByRole('button', { name: /delete it everywhere/i }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /delete this catch/i })).toBeNull());
    expect(deleteFishYearCatch).toHaveBeenCalledWith('fy-9');
    expect(removeFishPlace.mock.calls.map(([place]) => place.id)).toEqual(['pb-9', 'c-9']);
    expect(document.querySelector('.catch-card-species')).toBeNull();
  });

  test('a catch that counts nowhere else is deleted as before, with no question', async () => {
    const mine = { id: 'fy-9', user_id: 'user-1', month: 'December', species: 'Striped Bass', angler_name: 'Me', caught_at: '2026-12-01', photo_url: '', fish_id: 'fish-9' };
    const deleteFishYearCatch = jest.fn().mockResolvedValue({ error: null });
    useAuth.mockReturnValue({ ...makeBaseAuth(), listFishYearCatches: jest.fn().mockResolvedValue([mine]), deleteFishYearCatch, listFishPlaces: jest.fn().mockResolvedValue([{ kind: 'fishYear', id: 'fy-9', label: 'Fish Year 2026' }]), removeFishPlace: jest.fn() });
    renderFishYear('/fish-year', '2026-12-03');
    const card = (await screen.findByText('Striped Bass', { selector: '.catch-card-species' })).closest('.catch-card');
    await userEvent.click(within(card).getByRole('button', { name: /more options/i }));
    await userEvent.click(within(card).getByRole('menuitem', { name: 'Delete' }));
    await waitFor(() => expect(deleteFishYearCatch).toHaveBeenCalledWith('fy-9'));
    expect(screen.queryByRole('dialog', { name: /delete this catch/i })).toBeNull();
    await waitFor(() => expect(document.querySelector('.catch-card-species')).toBeNull());
  });

  test('a month nobody has caught in is one plain line, with nothing to open', async () => {
    useAuth.mockReturnValue({ ...makeBaseAuth(), listFishYearCatches: jest.fn().mockResolvedValue(crew) });
    renderFishYear('/fish-year', '2026-02-10');
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    // February is the month it is, and it is empty: no panel, no button, no empty-state picture.
    expect(header('February').tagName).toBe('DIV');
    expect(header('February')).toHaveTextContent('Waiting for a catch');
    expect(document.querySelector('.month-card-detail')).toBeNull();
    expect(screen.queryByText(/break the ice/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { expanded: false }).filter((button) => button.classList.contains('month-card-header'))).toHaveLength(2);
  });

  test('says "1 catch logged", and how many anglers are in, once', async () => {
    useAuth.mockReturnValue({ ...makeBaseAuth(), listFishYearCatches: jest.fn().mockResolvedValue([...crew, { id: 'fy-3', user_id: 'user-3', month: 'December', species: 'Cod', angler_name: 'Sam', caught_at: '2026-12-02', photo_url: '' }]) });
    renderFishYear('/fish-year', '2026-12-03');
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    expect(header('January')).toHaveTextContent('1 catch logged');
    expect(header('December')).toHaveTextContent('2 catches logged');
    expect(screen.getByText('2 ANGLERS IN')).toBeInTheDocument();
    expect(screen.queryByText(/months complete|months ahead|active anglers/i)).not.toBeInTheDocument();
    // The rule is said in the page's first lines and not again in a strip at the bottom.
    expect(screen.getAllByText(/no photo, it didn't happen/i)).toHaveLength(1);
    expect(screen.queryByText(/rules/i)).not.toBeInTheDocument();
  });
});

describe('the season in a line, under the angler\'s own months', () => {
  afterEach(() => {
    delete navigator.share;
    delete navigator.clipboard;
  });

  test('is not there until the user has logged a catch', async () => {
    renderFishYear();
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    expect(document.querySelector('.year-board-season')).toBeNull();
    expect(screen.queryByRole('button', { name: /^share/i })).not.toBeInTheDocument();
  });

  test('says how many fish and which species most, for the current user only, beside the months caught', async () => {
    useAuth.mockReturnValue({
      ...makeBaseAuth(),
      listFishYearCatches: jest.fn().mockResolvedValue([
        { id: 'fy-1', user_id: 'user-1', month: 'January', species: 'Bass', angler_name: 'Me', caught_at: '2026-01-05', photo_url: '' },
        { id: 'fy-2', user_id: 'user-1', month: 'January', species: 'Bass', angler_name: 'Me', caught_at: '2026-01-20', photo_url: '' },
        { id: 'fy-3', user_id: 'user-1', month: 'February', species: 'Trout', angler_name: 'Me', caught_at: '2026-02-05', photo_url: '' },
        { id: 'fy-4', user_id: 'user-2', month: 'March', species: 'Carp', angler_name: 'Kevin', caught_at: '2026-03-05', photo_url: '' },
      ]),
    });
    renderFishYear();
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    const footer = document.querySelector('.year-board-footer');
    expect(footer).toHaveTextContent('2 of 12 months caught');
    expect(footer.querySelector('.year-board-season')).toHaveTextContent('3 catches · top species Bass');
    // Said once: the months caught and the streak are not repeated in a second box.
    expect(screen.getAllByText(/months caught/i)).toHaveLength(1);
    expect(screen.queryByText(/recap/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/streak/i)).toHaveLength(1);
  });

  test('one fish is "1 catch"', async () => {
    useAuth.mockReturnValue({ ...makeBaseAuth(), listFishYearCatches: jest.fn().mockResolvedValue([{ id: 'fy-1', user_id: 'user-1', month: 'January', species: 'Bass', angler_name: 'Me', caught_at: '2026-01-05', photo_url: '' }]) });
    renderFishYear();
    await waitFor(() => expect(document.querySelector('.year-board-season')).toHaveTextContent('1 catch · top species Bass'));
  });

  test('shares via the Web Share API when available', async () => {
    navigator.share = jest.fn().mockResolvedValue(undefined);
    useAuth.mockReturnValue({
      ...makeBaseAuth(),
      listFishYearCatches: jest.fn().mockResolvedValue([
        { id: 'fy-1', user_id: 'user-1', month: 'January', species: 'Bass', angler_name: 'Me', caught_at: '2026-01-05', photo_url: '' },
      ]),
    });
    renderFishYear();
    await userEvent.click(await screen.findByRole('button', { name: /^share/i }));
    expect(navigator.share).toHaveBeenCalledWith(expect.objectContaining({ title: '2026 Fish Year recap' }));
  });

  test('falls back to copying to the clipboard when Web Share is unavailable', async () => {
    navigator.clipboard = { writeText: jest.fn().mockResolvedValue(undefined) };
    useAuth.mockReturnValue({
      ...makeBaseAuth(),
      listFishYearCatches: jest.fn().mockResolvedValue([
        { id: 'fy-1', user_id: 'user-1', month: 'January', species: 'Bass', angler_name: 'Me', caught_at: '2026-01-05', photo_url: '' },
      ]),
    });
    renderFishYear();
    await userEvent.click(await screen.findByRole('button', { name: /^share/i }));
    expect(navigator.clipboard.writeText).toHaveBeenCalled();
    expect(await screen.findByText('Copied!')).toBeInTheDocument();
  });
});

// Spot caught (components/SpotCaught.js): where a catch's photo says it was taken. Which spots
// reach this page at all is the database's doing; the page shows what it is handed.
describe('spot caught', () => {
  const place = { lat: 40.4612, lng: -73.9977 };
  const board = () => [
    { id: 'fy-1', user_id: 'user-1', month: 'January', species: 'Cod', angler_name: 'Me', caught_at: '2026-01-10', photo_url: 'https://example.com/cod.jpg', spot: { id: 's1', user_id: 'user-1', ...place, is_private: false } },
    { id: 'fy-2', user_id: 'user-1', month: 'February', species: 'Hake', angler_name: 'Me', caught_at: '2026-02-10', photo_url: '', spot: { id: 's2', user_id: 'user-1', ...place, is_private: false } },
    { id: 'fy-3', user_id: 'kev', month: 'January', species: 'Fluke', angler_name: 'Kevin', caught_at: '2026-01-11', photo_url: '', spot: { id: 's3', user_id: 'kev', ...place, is_private: false } },
    { id: 'fy-4', user_id: 'kev', month: 'February', species: 'Bass', angler_name: 'Kevin', caught_at: '2026-02-11', photo_url: '' },
  ];
  // (A species is also named in the season's line, so a card is found by its own caption.)
  const cardOf = (species) => [...document.querySelectorAll('.catch-card-species')].find((node) => node.textContent === species)?.closest('.catch-card');
  const labelOn = (species) => cardOf(species).querySelector('.spot-caught');
  const boardIsUp = async () => { await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument()); await openEveryMonth(); await waitFor(() => expect(cardOf('Cod')).toBeTruthy()); };

  function withSpots(overrides = {}) {
    const auth = {
      ...makeBaseAuth(),
      listFishYearCatches: jest.fn().mockResolvedValue(board()),
      setCatchSpotPrivate: jest.fn(async (spot, isPrivate) => ({ error: null, change: { userId: 'user-1', lat: spot.lat, lng: spot.lng, isPrivate } })),
      removeCatchSpot: jest.fn(async (spot) => ({ error: null, change: { userId: 'user-1', lat: spot.lat, lng: spot.lng, removed: true } })),
      ...overrides,
    };
    useAuth.mockReturnValue(auth);
    return auth;
  }

  test('the board asks for the spots with its catches', async () => {
    const auth = withSpots();
    renderFishYear();
    await boardIsUp();
    expect(auth.listFishYearCatches).toHaveBeenCalledWith(2026, { spots: true });
  });

  test('a catch with a spot wears the label; one without has none', async () => {
    withSpots();
    renderFishYear();
    await boardIsUp();
    expect(labelOn('Cod')).toHaveTextContent(/^Spot caught$/);
    expect(labelOn('Hake')).toBeInTheDocument();
    expect(labelOn('Fluke')).toBeInTheDocument();
    expect(labelOn('Bass')).toBeNull();
  });

  test('the label opens the spot, named for the catch', async () => {
    withSpots();
    renderFishYear();
    await boardIsUp();
    await userEvent.click(labelOn('Fluke'));
    const dialog = screen.getByRole('dialog', { name: "Spot caught: Kevin's Fluke" });
    expect(dialog).toHaveTextContent('40.46120° N, 73.99770° W');
    // Kevin's is not mine to change.
    expect(dialog.querySelector('input[type="checkbox"]')).toBeNull();
  });

  test('keeping my spot private marks every catch of mine from that place, and nobody else\'s', async () => {
    const auth = withSpots();
    renderFishYear();
    await boardIsUp();
    await userEvent.click(labelOn('Cod'));
    await userEvent.click(screen.getByRole('checkbox', { name: /keep this spot private/i }));

    expect(auth.setCatchSpotPrivate).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), true);
    await waitFor(() => expect(labelOn('Cod')).toHaveTextContent(/private/i));
    // The same place, a month later: private too. Kevin, who stood on the same dock: untouched.
    expect(labelOn('Hake')).toHaveTextContent(/private/i);
    expect(labelOn('Fluke')).not.toHaveTextContent(/private/i);
    // And the sheet that is open now says it is private.
    expect(screen.getByRole('dialog', { name: /spot caught/i })).toHaveTextContent('Only you can see this spot.');
  });

  test('taking my spot off takes it off every catch of mine from that place', async () => {
    const auth = withSpots();
    renderFishYear();
    await boardIsUp();
    await userEvent.click(labelOn('Hake'));
    await userEvent.click(screen.getByRole('button', { name: /take the spot off/i }));

    expect(auth.removeCatchSpot).toHaveBeenCalledWith(expect.objectContaining({ id: 's2' }));
    await waitFor(() => expect(labelOn('Hake')).toBeNull());
    expect(labelOn('Cod')).toBeNull();
    expect(labelOn('Fluke')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /spot caught/i })).not.toBeInTheDocument();
  });

  test('a change the database refuses changes nothing on the board', async () => {
    withSpots({ setCatchSpotPrivate: jest.fn().mockResolvedValue({ error: new Error('That spot couldn\'t be changed. Reload the page and try again.') }) });
    renderFishYear();
    await boardIsUp();
    await userEvent.click(labelOn('Cod'));
    await userEvent.click(screen.getByRole('checkbox', { name: /keep this spot private/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't be changed/);
    expect(labelOn('Cod')).not.toHaveTextContent(/private/i);
    expect(labelOn('Hake')).not.toHaveTextContent(/private/i);
  });

  test('the photo opened full screen carries the label under it', async () => {
    withSpots();
    renderFishYear();
    await boardIsUp();
    await userEvent.click(screen.getByRole('button', { name: "Expand Me's catch photo" }));
    const lightbox = screen.getByRole('dialog', { name: "Me's catch photo" });
    expect(lightbox.querySelector('.lightbox-caption .spot-caught')).toHaveTextContent('Spot caught');
    await userEvent.click(lightbox.querySelector('.lightbox-caption .spot-caught'));
    // The spot opens over the photo, and the photo stays where it was.
    expect(screen.getByRole('dialog', { name: "Spot caught: Me's Cod" })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: "Me's catch photo" })).toBeInTheDocument();
  });

  test('a catch logged with its weather wears that too, beside the spot or on its own, and it opens', async () => {
    const weather = { id: 'w1', user_id: 'kev', day: '2026-01-11', hour: 9, tempF: 38.2, highF: 41, lowF: 30, windMph: 12, gustMph: 20, windDir: 315, cloudPct: 100, code: 3, rainIn: 0, pressureHpa: 1021.4, pressureChange: 1.6 };
    const rows = board();
    rows[2] = { ...rows[2], weather };                       // Kevin's Fluke: a spot and the weather
    rows[3] = { ...rows[3], weather: { ...weather, id: 'w2', hour: null, tempF: null } }; // Kevin's Bass: the weather alone (the spot was kept private, or left off)
    withSpots({ listFishYearCatches: jest.fn().mockResolvedValue(rows) });
    renderFishYear();
    await boardIsUp();
    const weatherOn = (species) => cardOf(species).querySelector('.catch-weather');
    expect(weatherOn('Fluke')).toHaveTextContent(/^38°F · Overcast$/);
    expect(labelOn('Fluke')).toHaveTextContent(/^Spot caught$/);
    // Both are inside the card's actions: anything outside its named areas lands in the photo column on a phone.
    expect(cardOf('Fluke').querySelector('.catch-card-actions .catch-extras')).toContainElement(weatherOn('Fluke'));
    expect(cardOf('Fluke').querySelector('.catch-card-actions .catch-extras')).toContainElement(labelOn('Fluke'));
    expect(weatherOn('Bass')).toHaveTextContent(/^30 to 41°F · Overcast$/);
    expect(labelOn('Bass')).toBeNull();
    expect(weatherOn('Cod')).toBeNull();
    await userEvent.click(weatherOn('Fluke'));
    const dialog = screen.getByRole('dialog', { name: "Weather: Kevin's Fluke" });
    expect([...dialog.querySelectorAll('.weather-facts > div')].map((row) => row.textContent)).toContain('Barometer30.16 inHg, rising');
    expect(dialog).toHaveTextContent('Weather data by Open-Meteo.com');
  });

  test('a catch logged while on this page arrives with its spot on it', async () => {
    const auth = withSpots({
      listFishYearCatches: jest.fn().mockResolvedValue([]),
      logFishYearCatch: jest.fn().mockResolvedValue({ error: null, catchEntry: { id: 'fy-new', user_id: 'user-1', month: 'January', species: 'Carp', angler_name: 'Me', caught_at: '2026-01-15', photo_url: '', spot: { id: 's9', user_id: 'user-1', ...place, is_private: true } } }),
    });
    renderFishYear();
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    await userEvent.click(headerLogButton());
    const dateInput = document.querySelector('input[type="date"]');
    await userEvent.clear(dateInput);
    await userEvent.type(dateInput, '2026-01-15');
    await userEvent.type(screen.getByRole('combobox'), 'Carp');
    await userEvent.click(screen.getByRole('option', { name: 'Carp' }));
    await userEvent.click(screen.getByRole('button', { name: /make it official/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^done/i }));
    expect(auth.logFishYearCatch).toHaveBeenCalled();
    await waitFor(() => expect(labelOn('Carp')).toHaveTextContent(/private/i));
  });
});

// The header's "Log a catch" is on every page, and its form is not this page's. A fish logged
// with it used to be on the board only after a reload.
describe('a fish logged while the board is open, from the header', () => {
  const mine = { id: 'fy-1', user_id: 'user-1', month: 'December', species: 'Striped Bass', angler_name: 'Me', caught_at: '2026-12-01', photo_url: '' };
  const fresh = { id: 'fy-2', user_id: 'user-1', month: 'December', species: 'Tautog', angler_name: 'Me', caught_at: '2026-12-02', photo_url: '' };
  const said = (catchEntry) => [{ key: 'fishYear', label: 'Fish Year 2026', result: { catchEntry } }];

  test('goes straight on the board, with its month open', async () => {
    renderFishYear('/fish-year', '2026-03-10');
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    expect(screen.getByText('0 of 12 months caught')).toBeInTheDocument();
    act(() => announceCatches('logged', said(fresh)));
    expect(await screen.findByText('Tautog', { selector: '.catch-card-species' })).toBeInTheDocument();
    expect(screen.getByText('December').closest('.month-card-header')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('1 of 12 months caught')).toBeInTheDocument();
  });

  test('a second fish in a month opens its angler\'s fold, so it is seen to have landed', async () => {
    useAuth.mockReturnValue({ ...makeBaseAuth(), listFishYearCatches: jest.fn().mockResolvedValue([mine]) });
    renderFishYear('/fish-year', '2026-12-03');
    await screen.findByText('Striped Bass', { selector: '.catch-card-species' });
    act(() => announceCatches('logged', said(fresh)));
    const fold = await screen.findByRole('button', { name: /2 fish logged this month/i });
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Tautog', { selector: '.catch-card-species' })).toBeInTheDocument();
  });

  test('is not put on twice if it is said twice, and comes off when it is taken back', async () => {
    renderFishYear('/fish-year', '2026-12-03');
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    act(() => { announceCatches('logged', said(fresh)); announceCatches('logged', said(fresh)); });
    await screen.findByText('Tautog', { selector: '.catch-card-species' });
    expect(document.querySelectorAll('.catch-card-species')).toHaveLength(1);
    act(() => announceCatches('undone', said(fresh)));
    await waitFor(() => expect(document.querySelector('.catch-card-species')).toBeNull());
    expect(screen.getByText('0 of 12 months caught')).toBeInTheDocument();
  });

  test('a fish that went somewhere else (a trip, a personal best) changes nothing here', async () => {
    renderFishYear('/fish-year', '2026-12-03');
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    act(() => announceCatches('logged', [{ key: 'trip:t1', label: 'Montauk run', result: { tripCatch: { id: 'c-1' } } }, { key: 'personalBest', label: 'Personal best', result: { bestEntry: { id: 'pb-1' } } }]));
    expect(document.querySelector('.catch-card-species')).toBeNull();
  });

  test('end to end: logged with the header\'s own button, it is on the board when the form closes', async () => {
    const logFishYearCatch = jest.fn().mockResolvedValue({ error: null, catchEntry: { ...fresh, month: 'December' } });
    useAuth.mockReturnValue({ ...makeBaseAuth(), isMember: true, profile: { display_name: 'Me', avatar_url: '' }, logFishYearCatch, listNotifications: jest.fn().mockResolvedValue([]), markNotificationRead: jest.fn(), markAllNotificationsRead: jest.fn() });
    render(<MemoryRouter initialEntries={['/fish-year']}><Navbar /><FishYear today="2026-12-03" /></MemoryRouter>);
    await waitFor(() => expect(screen.queryByText(/loading the board/i)).not.toBeInTheDocument());
    await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Log a catch' }));
    const form = await screen.findByRole('dialog', { name: /log a catch/i });
    const date = form.querySelector('input[type="date"]');
    await userEvent.clear(date); await userEvent.type(date, '2026-12-02');
    await userEvent.type(within(form).getByRole('combobox'), 'Tautog');
    await userEvent.click(screen.getByRole('option', { name: 'Tautog' }));
    await userEvent.click(within(form).getByRole('button', { name: /make it official/i }));
    const done = await screen.findByRole('dialog', { name: /catch logged/i });
    expect(screen.getByText('Tautog', { selector: '.catch-card-species' })).toBeInTheDocument();
    await userEvent.click(within(done).getByRole('button', { name: /done/i }));
    expect(screen.getByText('Tautog', { selector: '.catch-card-species' })).toBeInTheDocument();
    expect(screen.getByText('1 of 12 months caught')).toBeInTheDocument();
  });
});
