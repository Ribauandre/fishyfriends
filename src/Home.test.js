import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Home from './Home';
import { useAuth } from './context/AuthContext';
import { announceCatches } from './utils/catchEvents';
import { audience } from './test-utils/reviewAudience';

jest.mock('./context/AuthContext', () => ({ useAuth: jest.fn() }));
// Who the Year of Fish is shown to is a constant in utils/reviewSeason.js; the tests name it.
jest.mock('./utils/reviewSeason', () => require('./test-utils/reviewAudience').seasonFor());

beforeEach(() => {
  useAuth.mockReturnValue(makeBaseAuth());
  audience.is('members');
});

function renderHome() {
  return render(<MemoryRouter><Home /></MemoryRouter>);
}

describe('the Year of Fish', () => {
  // Home is handed the day, so these don't depend on when they are run.
  const on = (today) => render(<MemoryRouter><Home today={today} /></MemoryRouter>);

  test('is offered on Home through December and January, right under what needs you', () => {
    on('2026-12-05');
    const banner = screen.getByRole('link', { name: /Your 2026 Year of Fish is in/ });
    expect(banner).toHaveAttribute('href', '/year-of-fish');
    // The to-do list is the first thing after the greeting; the banner follows it, ahead of the feed.
    const agenda = screen.getByRole('heading', { name: 'What needs you' });
    const feed = screen.getByRole('heading', { name: /what's been happening/i });
    expect(agenda.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(banner.compareDocumentPosition(feed) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('in January it is still last year\'s', () => {
    on('2027-01-20');
    expect(screen.getByRole('link', { name: /Your 2026 Year of Fish is in/ })).toBeInTheDocument();
  });

  test('and the rest of the year Home says nothing about it', () => {
    on('2026-09-12');
    expect(screen.queryByRole('link', { name: /Year of Fish/ })).toBeNull();
  });

  test('while it is the admin\'s preview, only the admin\'s Home has it, and says nobody else\'s does', () => {
    audience.is('admin');
    const member = on('2026-12-05');
    expect(screen.queryByRole('link', { name: /Year of Fish/ })).toBeNull();
    expect(screen.queryByText(/Preview/)).toBeNull();
    member.unmount();
    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true }));
    on('2026-12-05');
    expect(screen.getByRole('link', { name: /Your 2026 Year of Fish is in/ })).toHaveTextContent('Preview · only you can see this');
  });

  test('opened to the crew, a member\'s Home has it with nothing about a preview', () => {
    on('2026-12-05');
    expect(screen.getByRole('link', { name: /Your 2026 Year of Fish is in/ })).not.toHaveTextContent('Preview');
  });
});

function makeBaseAuth(overrides = {}) {
  return {
    user: { id: 'user-1' },
    profile: { display_name: 'Andre' },
    listRecentActivity: jest.fn().mockResolvedValue([]),
    subscribeToActivity: jest.fn(() => () => {}),
    listFishYearCatches: jest.fn().mockResolvedValue([]),
    listFishingLicenses: jest.fn().mockResolvedValue([]),
    listMyWaypointInvites: jest.fn().mockResolvedValue([]),
    listTrips: jest.fn().mockResolvedValue([]),
    listTournaments: jest.fn().mockResolvedValue([]),
    listTournamentEntries: jest.fn().mockResolvedValue([]),
    personalBests: [],
    ...overrides,
  };
}

test('the shaky headline still exposes one readable sentence to assistive tech', () => {
  useAuth.mockReturnValue(makeBaseAuth());
  renderHome();
  // The letters are split into individual decorative spans for the per-letter shake, so the
  // accessible name has to come from aria-label rather than the (now fragmented) text nodes.
  expect(screen.getByRole('heading', { name: 'Look who dragged themselves in, Andre.' })).toBeInTheDocument();
});

test('shows an empty state when nobody has posted any activity yet', async () => {
  useAuth.mockReturnValue(makeBaseAuth());
  renderHome();
  expect(await screen.findByText(/nothing posted yet/i)).toBeInTheDocument();
});

test('lists recent crew activity across catches, personal bests, and tournament entries', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listRecentActivity: jest.fn().mockResolvedValue([
      { kind: 'fish_year_catch', id: 'fy-1', userId: 'user-2', anglerName: 'Kevin', avatarUrl: '', species: 'Bass', photoUrl: '', caughtAt: '2026-03-01', createdAt: '2026-03-01T12:00:00Z', month: 'March', href: '/fish-year?catch=fy-1' },
      { kind: 'personal_best', id: 'pb-1', userId: 'user-3', anglerName: 'Sam', avatarUrl: '', species: 'Carp', photoUrl: '', caughtAt: '2026-02-01', createdAt: '2026-02-01T12:00:00Z', sizeLabel: '30 in', href: '/anglers?best=pb-1' },
      { kind: 'tournament_entry', id: 'te-1', userId: 'user-4', anglerName: 'Andres', avatarUrl: '', species: 'Fluke', photoUrl: '', caughtAt: '2026-01-01', createdAt: '2026-01-01T12:00:00Z', size: 19.5, unit: 'in', tournamentName: 'Summer Fluke Classic', href: '/tournaments/t-1?entry=te-1' },
    ]),
  }));
  renderHome();
  expect(await screen.findByText(/logged a bass for fish year/i)).toBeInTheDocument();
  expect(screen.getByText(/logged a personal best — 30 in/i)).toBeInTheDocument();
  expect(screen.getByText(/entered a 19\.5in fluke into summer fluke classic/i)).toBeInTheDocument();
});

test('squashes a bulk upload from the same angler into one row with an "and X more" summary', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listRecentActivity: jest.fn().mockResolvedValue([
      { kind: 'fish_year_catch', id: 'fy-1', userId: 'user-2', anglerName: 'Kevin', avatarUrl: '', species: 'Bass', photoUrl: '', caughtAt: '2026-03-03', createdAt: '2026-03-03T12:00:00Z', month: 'March', href: '/fish-year?catch=fy-1' },
      { kind: 'fish_year_catch', id: 'fy-2', userId: 'user-2', anglerName: 'Kevin', avatarUrl: '', species: 'Trout', photoUrl: '', caughtAt: '2026-03-02', createdAt: '2026-03-02T12:00:00Z', month: 'March', href: '/fish-year?catch=fy-2' },
      { kind: 'fish_year_catch', id: 'fy-3', userId: 'user-2', anglerName: 'Kevin', avatarUrl: '', species: 'Carp', photoUrl: '', caughtAt: '2026-03-01', createdAt: '2026-03-01T12:00:00Z', month: 'March', href: '/fish-year?catch=fy-3' },
    ]),
  }));
  renderHome();
  expect(await screen.findByText(/and 2 more/i)).toBeInTheDocument();
  expect(screen.getByText(/logged a bass for fish year/i)).toBeInTheDocument();
  expect(screen.queryByText(/logged a trout for fish year/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/logged a carp for fish year/i)).not.toBeInTheDocument();
});

test('tapping a squashed row expands it to show every individual action', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listRecentActivity: jest.fn().mockResolvedValue([
      { kind: 'fish_year_catch', id: 'fy-1', userId: 'user-2', anglerName: 'Kevin', avatarUrl: '', species: 'Bass', photoUrl: '', caughtAt: '2026-03-03', createdAt: '2026-03-03T12:00:00Z', month: 'March', href: '/fish-year?catch=fy-1' },
      { kind: 'fish_year_catch', id: 'fy-2', userId: 'user-2', anglerName: 'Kevin', avatarUrl: '', species: 'Trout', photoUrl: '', caughtAt: '2026-03-02', createdAt: '2026-03-02T12:00:00Z', month: 'March', href: '/fish-year?catch=fy-2' },
    ]),
  }));
  renderHome();
  const squashedRow = await screen.findByRole('button', { name: /and 1 more/i });
  expect(squashedRow).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(squashedRow);
  expect(squashedRow).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText(/logged a trout for fish year/i)).toBeInTheDocument();
  await userEvent.click(squashedRow);
  expect(squashedRow).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText(/logged a trout for fish year/i)).not.toBeInTheDocument();
});

test('does not squash activity from different anglers, even when interleaved', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listRecentActivity: jest.fn().mockResolvedValue([
      { kind: 'fish_year_catch', id: 'fy-1', userId: 'user-2', anglerName: 'Kevin', avatarUrl: '', species: 'Bass', photoUrl: '', caughtAt: '2026-03-03', createdAt: '2026-03-03T12:00:00Z', month: 'March', href: '/fish-year?catch=fy-1' },
      { kind: 'fish_year_catch', id: 'fy-2', userId: 'user-3', anglerName: 'Sam', avatarUrl: '', species: 'Trout', photoUrl: '', caughtAt: '2026-03-02', createdAt: '2026-03-02T12:00:00Z', month: 'March', href: '/fish-year?catch=fy-2' },
    ]),
  }));
  renderHome();
  expect(await screen.findByText(/logged a bass for fish year/i)).toBeInTheDocument();
  expect(screen.getByText(/logged a trout for fish year/i)).toBeInTheDocument();
  expect(screen.queryByText(/and \d+ more/i)).not.toBeInTheDocument();
});

test('On your plate lists what needs you, each going where it gets done', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listMyWaypointInvites: jest.fn().mockResolvedValue([{ id: 'inv-1', map_name: 'Backwater Spots', inviterName: 'Kevin' }]),
  }));
  renderHome();
  const invite = await screen.findByRole('link', { name: /kevin shared a waypoint map/i });
  expect(invite).toHaveAttribute('href', '/waypoints');
  expect(invite).toHaveTextContent('Backwater Spots');
  expect(screen.getByRole('link', { name: /finish your profile/i })).toHaveAttribute('href', '/profile');
});

test('says so when nothing needs you', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    profile: { display_name: 'Andre', avatar_url: 'a.jpg', home_water: 'Barnegat Bay' },
    // A catch this month, so Fish Year isn't asking either.
    listFishYearCatches: jest.fn().mockResolvedValue([{ id: 'fy-1', user_id: 'user-1', month: new Date().toLocaleString('en-US', { month: 'long' }), species: 'Carp' }]),
  }));
  renderHome();
  expect(await screen.findByText(/all caught up/i)).toBeInTheDocument();
});

test('the greeting is short: a headline and the way to the board, with the to-do list straight after', () => {
  renderHome();
  const greeting = document.querySelector('.welcome-banner');
  expect(greeting).toHaveTextContent('Look who dragged themselves in, Andre.');
  expect(within(greeting).getByRole('link', { name: /see the board/i })).toHaveAttribute('href', '/fish-year');
  // Logging a catch is the header's button (and the to-do list's line when this month has no fish): not a third one here.
  expect(within(greeting).queryByRole('button')).not.toBeInTheDocument();
  expect(greeting.querySelector('p')).toBeNull();
  expect(greeting.nextElementSibling).toHaveClass('home-agenda');
});

test('"No fish logged" on the to-do list opens the one catch form', async () => {
  renderHome();
  await userEvent.click(await screen.findByRole('button', { name: /no fish logged for/i }));
  expect(screen.getByRole('dialog', { name: /log a catch/i })).toBeInTheDocument();
});

// The header's Log a catch is on Home too. A fish logged with it used to leave "No fish logged
// for December yet" on the list until the page was loaded again.
test('a fish logged from the header ticks its rows off the list at once, and Undo puts them back', async () => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const month = now.toLocaleString('en-US', { month: 'long' });
  const classic = { id: 't-9', name: 'Winter Classic', unit: 'in', starts_on: '2020-01-01', ends_on: '2999-01-01' };
  const listTournamentEntries = jest.fn().mockResolvedValue([]);
  useAuth.mockReturnValue(makeBaseAuth({ profile: { display_name: 'Andre', avatar_url: 'a.jpg', home_water: 'Raritan Bay' }, listTournaments: jest.fn().mockResolvedValue([classic]), listTournamentEntries }));
  renderHome();
  await screen.findByRole('button', { name: /no fish logged for/i });
  expect(await screen.findByText("You haven't entered yet.")).toBeInTheDocument();

  const said = [
    { key: 'fishYear', label: 'Fish Year', result: { catchEntry: { id: 'fy-9', user_id: 'user-1', year: now.getFullYear(), month, species: 'Tautog', caught_at: today } } },
    { key: 'tournament:t-9', label: 'Winter Classic', result: { entry: { id: 'e-9', user_id: 'user-1' } } },
  ];
  act(() => announceCatches('logged', said));
  await waitFor(() => expect(screen.queryByRole('button', { name: /no fish logged for/i })).toBeNull());
  expect(screen.getByText(/You're on the board/)).toBeInTheDocument();

  // Taken back: the board is asked again, since an earlier entry of theirs might still stand.
  await act(async () => { announceCatches('undone', said); });
  expect(await screen.findByRole('button', { name: /no fish logged for/i })).toBeInTheDocument();
  expect(await screen.findByText("You haven't entered yet.")).toBeInTheDocument();
  expect(listTournamentEntries).toHaveBeenLastCalledWith('t-9');
});

test('the dock report carries today\'s date, not a fixed one', () => {
  renderHome();
  const label = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
  expect(screen.getByText(`DOCK REPORT · ${label}`)).toBeInTheDocument();
});

describe('fishing conditions', () => {
  afterEach(() => { delete global.fetch; });

  test('shows conditions on the dashboard once home water geocodes', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [{ latitude: 40.47, longitude: -74.27, name: 'Raritan Bay', admin1: 'New Jersey' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ current: { temperature_2m: 61.8, wind_speed_10m: 17.9, wind_direction_10m: 0, cloud_cover: 100, weather_code: 3 } }) });
    useAuth.mockReturnValue(makeBaseAuth({ profile: { display_name: 'Andre', home_water: 'Raritan Bay' } }));
    renderHome();
    // One line, and it is the way to the week's forecast: no card, no cloud cover, no moon.
    const line = await screen.findByRole('link', { name: /right now · raritan bay/i });
    expect(line).toHaveAttribute('href', '/forecast');
    expect(line).toHaveTextContent('62°F · Overcast · wind N 18 mph');
    expect(line).toHaveTextContent('The week ahead');
    expect(screen.queryByText(/cloud cover|moon phase/i)).not.toBeInTheDocument();
  });

  test('does not render anything when the profile has no home water', async () => {
    global.fetch = jest.fn();
    useAuth.mockReturnValue(makeBaseAuth());
    renderHome();
    await waitFor(() => expect(screen.queryByText(/loading the feed/i)).not.toBeInTheDocument());
    expect(document.querySelector('.conditions-line')).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

test('does not show a license reminder banner when every license is comfortably valid', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listFishingLicenses: jest.fn().mockResolvedValue([{ id: 'lic-1', state: 'New Jersey', expires_at: '2099-01-01' }]),
  }));
  renderHome();
  await waitFor(() => expect(screen.queryByText(/loading the feed/i)).not.toBeInTheDocument());
  expect(screen.queryByText(/manage licenses/i)).not.toBeInTheDocument();
});

test('shows a license reminder banner for an expiring license', async () => {
  const soon = new Date();
  soon.setDate(soon.getDate() + 10);
  useAuth.mockReturnValue(makeBaseAuth({
    listFishingLicenses: jest.fn().mockResolvedValue([{ id: 'lic-1', state: 'New Jersey', expires_at: soon.toISOString().slice(0, 10) }]),
  }));
  renderHome();
  expect(await screen.findByText(/manage licenses/i)).toBeInTheDocument();
  expect(screen.getByText(/manage licenses/i).closest('a')).toHaveAttribute('href', '/profile#licenses');
  expect(screen.getByText('New Jersey')).toBeInTheDocument();
});

test('shows a license reminder banner for an already-expired license', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listFishingLicenses: jest.fn().mockResolvedValue([{ id: 'lic-1', state: 'New York', expires_at: '2020-01-01' }]),
  }));
  renderHome();
  expect(await screen.findByText(/has expired/i)).toBeInTheDocument();
});

test('merges a live-pushed activity item into the feed without waiting for a refetch', async () => {
  let pushActivity;
  const subscribeToActivity = jest.fn((onInsert) => { pushActivity = onInsert; return jest.fn(); });
  useAuth.mockReturnValue(makeBaseAuth({
    listRecentActivity: jest.fn().mockResolvedValue([
      { kind: 'fish_year_catch', id: 'fy-1', userId: 'user-2', anglerName: 'Kevin', avatarUrl: '', species: 'Bass', photoUrl: '', caughtAt: '2026-03-01', createdAt: '2026-03-01T12:00:00Z', month: 'March', href: '/fish-year?catch=fy-1' },
    ]),
    subscribeToActivity,
  }));
  renderHome();
  await screen.findByText(/logged a bass for fish year/i);

  act(() => {
    pushActivity({ kind: 'personal_best', id: 'pb-2', userId: 'user-5', anglerName: 'Priya', avatarUrl: '', species: 'Tuna', photoUrl: '', caughtAt: '2026-04-01', createdAt: '2026-04-01T12:00:00Z', sizeLabel: '40 in', href: '/anglers?best=pb-2' });
  });

  expect(await screen.findByText(/logged a personal best — 40 in/i)).toBeInTheDocument();
  // The original fetched item is still there — the live item was merged in, not swapped in.
  expect(screen.getByText(/logged a bass for fish year/i)).toBeInTheDocument();
});

describe('sign-ups waiting to join', () => {
  const accounts = [
    { account_id: 'u-1', status: 'pending' }, { account_id: 'u-2', status: 'pending' }, { account_id: 'u-3', status: 'approved' },
  ];

  test('the admin is told how many are waiting, with a link to let them in', async () => {
    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true, listClubAccounts: jest.fn().mockResolvedValue(accounts) }));
    render(<MemoryRouter><Home /></MemoryRouter>);
    const link = await screen.findByRole('link', { name: /2 people are waiting to join/i });
    expect(link).toHaveAttribute('href', '/admin');
  });

  test('nobody else asks for the account list', async () => {
    const listClubAccounts = jest.fn().mockResolvedValue(accounts);
    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: false, listClubAccounts }));
    render(<MemoryRouter><Home /></MemoryRouter>);
    await screen.findByText(/on your plate/i);
    expect(listClubAccounts).not.toHaveBeenCalled();
    expect(screen.queryByText(/waiting to join/i)).not.toBeInTheDocument();
  });
});

describe('photos still open by address', () => {
  test('the admin is reminded, with a link to the switch', async () => {
    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true, listClubAccounts: jest.fn().mockResolvedValue([]), getPhotoPrivacy: jest.fn().mockResolvedValue(false) }));
    render(<MemoryRouter><Home /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: /photos still open by address/i })).toHaveAttribute('href', '/admin');
  });

  test('not once they are private, and not when it couldn\'t be checked', async () => {
    for (const answer of [true, null]) {
      useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true, listClubAccounts: jest.fn().mockResolvedValue([]), getPhotoPrivacy: jest.fn().mockResolvedValue(answer) }));
      const { unmount } = render(<MemoryRouter><Home /></MemoryRouter>);
      // eslint-disable-next-line no-await-in-loop
      await screen.findByText(/on your plate/i);
      expect(screen.queryByText(/photos still open by address/i)).not.toBeInTheDocument();
      unmount();
    }
  });

  test('members are neither asked nor told', async () => {
    const getPhotoPrivacy = jest.fn().mockResolvedValue(false);
    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: false, getPhotoPrivacy }));
    render(<MemoryRouter><Home /></MemoryRouter>);
    await screen.findByText(/on your plate/i);
    expect(getPhotoPrivacy).not.toHaveBeenCalled();
    expect(screen.queryByText(/photos still open by address/i)).not.toBeInTheDocument();
  });

  test('the admin is reminded while open live channels are still accepted, settling for a recent answer', async () => {
    const checkLiveChannels = jest.fn().mockResolvedValue({ verdict: 'open', membersOnly: null, open: null });
    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true, listClubAccounts: jest.fn().mockResolvedValue([]), checkLiveChannels }));
    render(<MemoryRouter><Home /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: /live channels still open to outsiders/i })).toHaveAttribute('href', '/admin#live-channels');
    expect(checkLiveChannels).toHaveBeenCalledWith({ fresh: false });
  });

  test('not once they are closed, and not when turning them off would break the app or it couldn\'t be told', async () => {
    for (const verdict of ['closed', 'not-ready', 'broken', 'unknown']) {
      useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true, listClubAccounts: jest.fn().mockResolvedValue([]), checkLiveChannels: jest.fn().mockResolvedValue({ verdict, membersOnly: null, open: null }) }));
      const { unmount } = render(<MemoryRouter><Home /></MemoryRouter>);
      // eslint-disable-next-line no-await-in-loop
      await screen.findByText(/on your plate/i);
      expect(screen.queryByText(/live channels still open/i)).not.toBeInTheDocument();
      unmount();
    }
  });

  test('the admin is told when there are no backups, and when they have stopped; members are never asked', async () => {
    const day = 24 * 60 * 60 * 1000;
    const key = { fingerprint: 'ab'.repeat(32), createdAt: new Date(Date.now() - 40 * day).toISOString() };
    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true, listClubAccounts: jest.fn().mockResolvedValue([]), getBackupStatus: jest.fn().mockResolvedValue({ key: null, lastRun: null, runs30d: 0 }) }));
    const first = render(<MemoryRouter><Home /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: /nothing is backing up the club's records/i })).toHaveAttribute('href', '/admin#backups');
    first.unmount();

    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true, listClubAccounts: jest.fn().mockResolvedValue([]), getBackupStatus: jest.fn().mockResolvedValue({ key, lastRun: { finishedAt: new Date(Date.now() - 9 * day).toISOString(), rows: 1, bytes: 1, tables: 1 }, runs30d: 20 }) }));
    const second = render(<MemoryRouter><Home /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: /no backup since/i })).toHaveAttribute('href', '/admin#backups');
    second.unmount();

    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true, listClubAccounts: jest.fn().mockResolvedValue([]), getBackupStatus: jest.fn().mockResolvedValue({ key, lastRun: { finishedAt: new Date(Date.now() - day / 2).toISOString(), rows: 1, bytes: 1, tables: 1 }, runs30d: 28 }) }));
    const third = render(<MemoryRouter><Home /></MemoryRouter>);
    await screen.findByText(/on your plate/i);
    expect(screen.queryByText(/backup/i)).not.toBeInTheDocument();
    third.unmount();

    const getBackupStatus = jest.fn().mockResolvedValue({ key: null, lastRun: null, runs30d: 0 });
    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: false, getBackupStatus }));
    render(<MemoryRouter><Home /></MemoryRouter>);
    await screen.findByText(/on your plate/i);
    expect(getBackupStatus).not.toHaveBeenCalled();
    expect(screen.queryByText(/backing up/i)).not.toBeInTheDocument();
  });

  test('members never try the live channels for the admin\'s reminder', async () => {
    const checkLiveChannels = jest.fn().mockResolvedValue({ verdict: 'open', membersOnly: null, open: null });
    useAuth.mockReturnValue(makeBaseAuth({ isAdmin: false, checkLiveChannels }));
    render(<MemoryRouter><Home /></MemoryRouter>);
    await screen.findByText(/on your plate/i);
    expect(checkLiveChannels).not.toHaveBeenCalled();
    expect(screen.queryByText(/live channels still open/i)).not.toBeInTheDocument();
  });

  test('a password found in breach dumps is the first thing on the list', async () => {
    useAuth.mockReturnValue(makeBaseAuth({ passwordWarning: true }));
    render(<MemoryRouter><Home /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: /change your password/i })).toHaveAttribute('href', '/profile/account#password');
  });
});
