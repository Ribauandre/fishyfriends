import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import YearOfFish from './YearOfFish';
import { useAuth } from './context/AuthContext';
import { ME, YEAR, fy } from './test-utils/yearFixture';
import { yearOfFishSeen } from './components/YearOfFishBanner';
import { audience } from './test-utils/reviewAudience';

jest.mock('./context/AuthContext', () => ({ useAuth: jest.fn() }));
// Who it is shown to is a constant in utils/reviewSeason.js; these name the audience instead.
jest.mock('./utils/reviewSeason', () => require('./test-utils/reviewAudience').seasonFor());

// What the provider's getYearReview hands over: the fixture's rows, without who is asking and
// when (the page knows those).
const { year: fixtureYear, today: fixtureToday, userId: fixtureUser, profile: fixtureProfile, ...ROWS } = YEAR;
const NOTHING = { profiles: [], fishYearCatches: [], personalBests: [], tournaments: [], tournamentEntries: [], trips: [], tripAttendees: [], tripCatches: [], likesReceived: [], commentsReceived: [], likesGiven: 0, waypoints: 0, game: { total: 0, notable: [], derbyWins: [] } };

function makeBaseAuth(overrides = {}) {
  return {
    user: { id: ME },
    profile: { display_name: 'Robin Castell' },
    getYearReview: jest.fn().mockResolvedValue({ error: null, data: ROWS }),
    ...overrides,
  };
}

// Where the app is: the story is a page, and closing it goes back to the one before.
let where;
function Browser() { where = useLocation(); return null; }

async function open(overrides, { at = '/year-of-fish', today = '2026-12-01', from = '/home' } = {}) {
  const auth = makeBaseAuth(overrides);
  useAuth.mockReturnValue(auth);
  // Opened from a page of the app, the link says so; opened by its address, nothing does.
  const view = render(<MemoryRouter initialEntries={from ? [from, { pathname: at, state: { fromApp: true } }] : [at]} initialIndex={from ? 1 : 0}>
    <Browser />
    <Routes>
      <Route path="/home" element={<p>Home page</p>} />
      <Route path="/profile" element={<p>Profile page</p>} />
      <Route path="/year-of-fish/:year?" element={<YearOfFish today={today} />} />
    </Routes>
  </MemoryRouter>);
  return { auth, ...view };
}

const text = (node) => (node ? node.textContent.replace(/\s+/g, ' ').trim() : '');
const headline = () => text(screen.getByRole('heading', { level: 2 }));
const lines = () => [...document.querySelectorAll('.yof-lines li')].map(text);
const counter = () => text(document.querySelector('.yof-count'));
const ground = () => [...screen.getByRole('main').classList].find((name) => name.startsWith('yof-') && name !== 'yof');
const next = () => screen.getByRole('button', { name: 'Next' });
const previous = () => screen.getByRole('button', { name: 'Previous' });
const started = () => screen.findByRole('heading', { level: 2, name: /here's your year on the water/ });
// Straight to a slide, the way somebody in a hurry would: End, then back from there.
async function turnTo(number) {
  await started();
  for (let turned = 1; turned < number; turned += 1) userEvent.click(next());
  expect(counter()).toMatch(new RegExp(`^${number} /`));
}

// Opened to the crew, which is where it is headed: the preview has its own tests at the foot.
beforeEach(() => { window.localStorage.clear(); audience.is('members'); });
afterEach(() => {
  delete navigator.share;
  delete navigator.clipboard;
});

describe('opening it', () => {
  test('reads the season\'s year for whoever is asking, and starts on who it is for', async () => {
    const { auth } = await open();
    expect(screen.getByRole('status')).toHaveTextContent('Reeling in your year...');
    await started();
    expect(auth.getYearReview).toHaveBeenCalledTimes(1);
    expect(auth.getYearReview).toHaveBeenCalledWith(2026);
    expect(screen.getByRole('main', { name: 'Your 2026 Year of Fish' })).toBeInTheDocument();
    expect(headline()).toBe('2026 Robin, here\'s your year on the water.');
    expect(lines()).toEqual(['So far, anyway: it keeps counting until New Year\'s Eve.']);
    expect(text(document.querySelector('.yof-brand'))).toBe('Year of Fish · 2026 · so far');
    expect(counter()).toBe('1 / 13');
    expect(document.querySelectorAll('.yof-progress li')).toHaveLength(13);
    expect(document.querySelectorAll('.yof-progress li.is-now')).toHaveLength(1);
    expect(screen.getByText(/Tap to start/)).toBeInTheDocument();
    expect(previous()).toBeDisabled();
  });

  test('in January it is the year that just ended, and says the books are closed', async () => {
    const { auth } = await open(undefined, { today: '2027-01-10' });
    await started();
    expect(auth.getYearReview).toHaveBeenCalledWith(2026);
    expect(lines()).toEqual(['The books are closed. Let\'s see how it went.']);
    expect(text(document.querySelector('.yof-brand'))).toBe('Year of Fish · 2026');
  });

  test('an address can name an earlier year', async () => {
    const { auth } = await open({ getYearReview: jest.fn().mockResolvedValue({ error: null, data: NOTHING }) }, { at: '/year-of-fish/2025' });
    await screen.findByRole('heading', { level: 2, name: /2025/ });
    expect(auth.getYearReview).toHaveBeenCalledWith(2025);
    expect(screen.getByRole('main', { name: 'Your 2025 Year of Fish' })).toBeInTheDocument();
  });

  test('an address for a year there can be no review of goes to the season\'s own', async () => {
    const { auth } = await open(undefined, { at: '/year-of-fish/2031' });
    await started();
    expect(where.pathname).toBe('/year-of-fish');
    expect(auth.getYearReview).toHaveBeenCalledWith(2026);
    expect(auth.getYearReview).not.toHaveBeenCalledWith(2031);
  });

  test('once it is up, Home on this device knows it has been opened', async () => {
    expect(yearOfFishSeen(ME, 2026)).toBe(false);
    await open();
    await started();
    expect(yearOfFishSeen(ME, 2026)).toBe(true);
    expect(yearOfFishSeen(ME, 2025)).toBe(false);
  });

  test('it is the whole screen while it is up: the page under it doesn\'t scroll', async () => {
    const { unmount } = await open();
    await started();
    expect(document.documentElement).toHaveClass('yof-open');
    unmount();
    expect(document.documentElement).not.toHaveClass('yof-open');
  });
});

describe('moving through it', () => {
  test('the buttons go on and back, and every slide is on a ground of its own', async () => {
    await open();
    await started();
    expect(ground()).toBe('yof-ink');
    userEvent.click(next());
    expect(headline()).toBe('14 fish logged.');
    expect(counter()).toBe('2 / 13');
    expect(ground()).toBe('yof-mint');
    expect(screen.queryByText(/Tap to start/)).toBeNull();
    userEvent.click(next());
    expect(headline()).toBe('6 different species.');
    expect(ground()).toBe('yof-teal');
    userEvent.click(previous());
    expect(headline()).toBe('14 fish logged.');
    userEvent.click(previous());
    expect(counter()).toBe('1 / 13');
    expect(previous()).toBeDisabled();
  });

  test('the arrow keys do the same, Home and End go to the ends, and it never runs off either', async () => {
    await open();
    await started();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(counter()).toBe('2 / 13');
    fireEvent.keyDown(window, { key: ' ' });
    expect(counter()).toBe('3 / 13');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(counter()).toBe('2 / 13');
    fireEvent.keyDown(window, { key: 'End' });
    expect(counter()).toBe('13 / 13');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(counter()).toBe('13 / 13');
    fireEvent.keyDown(window, { key: 'Home' });
    expect(counter()).toBe('1 / 13');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(counter()).toBe('1 / 13');
    // A key held with Ctrl or Cmd is the browser's, not the story's.
    fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true });
    expect(counter()).toBe('1 / 13');
  });

  test('a button that has the focus answers the space bar itself: one press is one slide', async () => {
    await open();
    await started();
    next().focus();
    fireEvent.keyDown(next(), { key: ' ' });
    fireEvent.keyDown(next(), { key: 'Enter' });
    expect(counter()).toBe('1 / 13');
    userEvent.click(next());
    expect(counter()).toBe('2 / 13');
  });

  test('a tap on the slide goes on, and a tap on its left third goes back', async () => {
    await open();
    await started();
    const stage = document.querySelector('.yof-stage');
    document.querySelector('.yof-frame').getBoundingClientRect = () => ({ left: 20, width: 400, top: 0, height: 800, right: 420, bottom: 800 });
    fireEvent.click(stage, { clientX: 320 });
    expect(counter()).toBe('2 / 13');
    fireEvent.click(stage, { clientX: 160 });
    expect(counter()).toBe('3 / 13');
    fireEvent.click(stage, { clientX: 120 });
    expect(counter()).toBe('2 / 13');
  });

  test('a swipe across goes on or back; a scroll down the slide is not a swipe', async () => {
    await open();
    await started();
    const stage = document.querySelector('.yof-stage');
    const swipe = (from, to) => { fireEvent.touchStart(stage, { touches: [{ clientX: from[0], clientY: from[1] }] }); fireEvent.touchEnd(stage, { changedTouches: [{ clientX: to[0], clientY: to[1] }] }); };
    swipe([300, 400], [120, 410]);
    expect(counter()).toBe('2 / 13');
    swipe([120, 400], [300, 395]);
    expect(counter()).toBe('1 / 13');
    swipe([300, 300], [250, 600]);
    swipe([300, 300], [280, 300]);
    expect(counter()).toBe('1 / 13');
  });

  test('a new slide is said aloud: the region it is in stays put while the slide in it changes', async () => {
    await open();
    await started();
    const stage = document.querySelector('.yof-stage');
    expect(stage).toHaveAttribute('aria-live', 'polite');
    userEvent.click(next());
    expect(document.querySelector('.yof-stage')).toBe(stage);
    expect(within(stage).getByRole('region', { name: '2 of 13' })).toHaveAttribute('aria-roledescription', 'slide');
  });
});

describe('what the slides show', () => {
  test('the species caught most, each with its count', async () => {
    await open();
    await turnTo(3);
    expect([...document.querySelectorAll('.yof-lineup li')].map(text)).toEqual(['Fluke / Flounder×4', 'Striped Bass×3', 'Bluefish×2', 'Brown Trout×2', 'Yellow Perch×2']);
    expect(document.querySelectorAll('.yof-lineup img')).toHaveLength(5);
    // How many more there were is said under the list, not under the count at the top (where
    // "6 different species. And 1 more besides." would read as seven).
    expect(lines()).toEqual([]);
    const more = document.querySelector('.yof-more');
    expect(text(more)).toBe('And 1 more besides.');
    expect(document.querySelector('.yof-lineup').compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A lineup of five is its own picture: no big fish over it.
    expect(document.querySelector('.yof-art')).toBeNull();
  });

  test('a short lineup has the fish caught most drawn over it, so the slide isn\'t left empty', async () => {
    const two = [fy('a', ME, 'May', 'Striped Bass', '2026-05-09'), fy('b', ME, 'June', 'Striped Bass', '2026-06-13'), fy('c', ME, 'July', 'Bluefish', '2026-07-04')];
    await open({ getYearReview: jest.fn().mockResolvedValue({ error: null, data: { ...NOTHING, fishYearCatches: two } }) });
    await turnTo(3);
    expect([...document.querySelectorAll('.yof-lineup li')].map(text)).toEqual(['Striped Bass×2', 'Bluefish×1']);
    const fish = document.querySelector('.yof-art.is-spare img');
    expect(fish).toHaveAttribute('data-species', 'stripedbass');
    expect(document.querySelector('.yof-art')).toHaveAttribute('aria-hidden', 'true');
    expect(document.querySelector('.yof-more')).toBeNull();
  });

  test('fish by month as columns, with the same numbers as a list for anybody not looking', async () => {
    await open();
    await turnTo(4);
    expect(headline()).toBe('4 fish July was your month.');
    const columns = [...document.querySelectorAll('.yof-column')];
    expect(columns).toHaveLength(12);
    expect(columns.map((column) => column.querySelector('i').style.height)).toEqual(['25%', '0%', '25%', '25%', '25%', '25%', '100%', '25%', '25%', '25%', '50%', '0%']);
    // Only the best month stands out, and only it wears its number.
    expect(columns.filter((column) => column.classList.contains('is-top')).map((column) => column.title)).toEqual(['July: 4']);
    expect(document.querySelectorAll('.yof-plot em')).toHaveLength(1);
    expect(document.querySelector('.yof-columns')).toHaveAttribute('aria-hidden', 'true');
    expect([...document.querySelectorAll('.yof-chart .yof-sr li')].map(text).slice(5, 8)).toEqual(['June: 1', 'July: 4', 'August: 1']);
  });

  test('the Fish Year board: every month by a shape and in words', async () => {
    await open();
    await turnTo(5);
    expect(headline()).toBe('10 of 12 months with a fish on the board.');
    const months = [...document.querySelectorAll('.yof-months li')];
    expect(months.map((month) => month.className)).toEqual(['is-caught', 'is-missed', 'is-caught', 'is-caught', 'is-caught', 'is-caught', 'is-caught', 'is-caught', 'is-caught', 'is-caught', 'is-caught', 'is-open']);
    expect(months.map((month) => text(month.querySelector('.yof-sr'))).filter((said) => !/caught/.test(said))).toEqual(['February: missed', 'December: still open']);
  });

  test('the biggest fish with the photo they posted of it, and its sticker until the photo arrives', async () => {
    await open();
    await turnTo(6);
    expect(headline()).toBe('34 in Striped bass.');
    const photo = screen.getByRole('img', { name: 'Your striped bass' });
    expect(photo).toHaveAttribute('src', expect.stringMatching(/personal-bests\/me\/striper\.jpg$/));
    expect(photo.closest('.yof-shot')).toHaveClass('is-waiting');
    expect(document.querySelector('.yof-art img')).toHaveAttribute('data-species', 'stripedbass');
    // Once it has loaded it is the picture, in its frame, and the sticker steps aside.
    fireEvent.load(photo);
    expect(photo.closest('.yof-shot')).not.toHaveClass('is-waiting');
    expect(document.querySelector('.yof-art')).toBeNull();
  });

  test('personal bests and tournament finishes as rows', async () => {
    await open();
    await turnTo(7);
    expect([...document.querySelectorAll('.yof-rows li')].map(text)).toEqual(['Brown Trout19"', 'Striped Bass34 in · 14 lb', 'Tautog18 in']);
    // A list this short has its fish drawn over it (the first best's), for the eye only.
    expect(document.querySelector('.yof-art.is-spare img')).toHaveAttribute('data-species', 'browntrout');
    expect(document.querySelector('.yof-art').compareDocumentPosition(document.querySelector('.yof-rows')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    userEvent.click(next());
    expect(headline()).toBe('1st in Striper Showdown. You won it.');
    expect([...document.querySelectorAll('.yof-rows li')].map(text)).toEqual(['Fluke Derby2nd of 3 · 21.5 in', 'Striper Showdown1st of 3 · 14 lb', 'Winter Perch Classic2nd of 2 · 11 in']);
    expect(document.querySelector('.yof-art.is-spare img')).toHaveAttribute('data-species', 'stripedbass');
  });

  test('one personal best is a fish and its row, not a row at the foot of an empty slide', async () => {
    const one = [{ id: 'pb-1', user_id: ME, species: 'Largemouth Bass', size_label: '2.8lbs', caught_at: '2026-08-02', photo_url: '', created_at: '2026-08-02T20:00:00Z' }];
    await open({ getYearReview: jest.fn().mockResolvedValue({ error: null, data: { ...NOTHING, personalBests: one } }) });
    await started();
    for (let turned = 0; turned < 8 && !/new personal best/.test(headline()); turned += 1) userEvent.click(next());
    expect(headline()).toBe('1 new personal best.');
    expect([...document.querySelectorAll('.yof-rows li')].map(text)).toEqual(['Largemouth Bass2.8lbs']);
    expect(document.querySelector('.yof-art.is-spare img')).toHaveAttribute('data-species', 'largemouth');
  });

  test('a long list is its own picture, with what was left off said under it', async () => {
    const many = ['Striped Bass', 'Bluefish', 'Tautog', 'Brown Trout', 'Yellow Perch', 'Fluke / Flounder', 'Bluegill'].map((species, index) => ({ id: `pb-${index}`, user_id: ME, species, size_label: '20 in', caught_at: `2026-0${index + 1}-10`, photo_url: '', created_at: `2026-0${index + 1}-10T12:00:00Z` }));
    await open({ getYearReview: jest.fn().mockResolvedValue({ error: null, data: { ...NOTHING, personalBests: many } }) });
    await started();
    for (let turned = 0; turned < 8 && !/new personal bests/.test(headline()); turned += 1) userEvent.click(next());
    expect(headline()).toBe('7 new personal bests.');
    expect(document.querySelectorAll('.yof-rows li')).toHaveLength(5);
    expect(lines()).toEqual([]);
    expect(text(document.querySelector('.yof-more'))).toBe('And 2 more.');
    expect(document.querySelector('.yof-art')).toBeNull();
  });

  test('who came on the most trips, and who liked the most catches, as people', async () => {
    await open();
    await turnTo(9);
    expect(headline()).toBe('2 trips with the crew.');
    expect(text(document.querySelector('.yof-person'))).toBe('2 trips together Marta');
    userEvent.click(next());
    expect(headline()).toBe('5 likes on your catches.');
    expect(text(document.querySelector('.yof-person'))).toBe('Your biggest fan Marta');
    expect(screen.getByRole('img', { name: 'Your fluke' })).toBeInTheDocument();
  });

  test('the game, the angler type, and the card to keep', async () => {
    await open();
    await turnTo(11);
    expect(headline()).toBe('120 pixel fish landed.');
    userEvent.click(next());
    expect(headline()).toBe('The Tournament Shark');
    expect(lines()).toEqual(['Put a board up and you\'re on top of it. The crew has stopped being surprised.']);
    userEvent.click(next());
    expect(counter()).toBe('13 / 13');
    expect(headline()).toBe('Robin');
    expect(text(document.querySelector('.yof-type'))).toBe('The Tournament Shark');
    const stats = [...document.querySelectorAll('.yof-stats div')].map((tile) => [text(tile.querySelector('dd')), text(tile.querySelector('dt'))]);
    expect(stats).toEqual([['14', 'fish'], ['6', 'species'], ['10/12', 'months'], ['34 in', 'striped bass'], ['1st', 'best finish'], ['2', 'trips']]);
    expect(text(document.querySelector('.yof-eyebrow'))).toBe('2026 · YEAR OF FISH');
    // The type's fish is stuck on the card's corner (its own class: it is placed on the card,
    // not fitted into the slide).
    expect(document.querySelector('.yof-card-fish img')).toHaveAttribute('data-species', 'shark');
    expect(document.querySelector('.yof-card-fish')).toHaveAttribute('aria-hidden', 'true');
    expect(document.querySelector('.yof-card .yof-art')).toBeNull();
    // The card is told how long the name's longest word is (a short one counts as five), so a
    // long name is set smaller beside the fish instead of running under it.
    expect(document.querySelector('.yof-card').style.getPropertyValue('--len')).toBe('5');
  });

  test('a long name tells the card how long its longest word is', async () => {
    // (The card is signed with the first name, as the story's first slide is addressed.)
    await open({ profile: { display_name: 'Christopher Montgomery' } });
    await turnTo(13);
    expect(headline()).toBe('Christopher');
    expect(document.querySelector('.yof-card').style.getPropertyValue('--len')).toBe('11');
  });

  test('the arrow on Share is drawn, not typed: a phone may swap the character for an emoji', async () => {
    await open();
    await turnTo(13);
    const share = screen.getByRole('button', { name: 'Share it' });
    expect(share.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(share.textContent).not.toMatch(/\u2197/);
  });

  test('every other sticker is a picture for the eye, sized by the room it is given', async () => {
    await open();
    await turnTo(2);
    const art = document.querySelector('.yof-art');
    expect(art).toHaveAttribute('aria-hidden', 'true');
    expect(art).not.toHaveClass('is-spare');
    expect(art.querySelectorAll('img')).toHaveLength(1);
  });
});

describe('the end of it', () => {
  test('Share hands the year in a sentence to the phone\'s share sheet', async () => {
    navigator.share = jest.fn().mockResolvedValue();
    await open();
    await turnTo(13);
    await act(async () => { userEvent.click(screen.getByRole('button', { name: /Share it/ })); });
    expect(navigator.share).toHaveBeenCalledWith({
      title: '2026 Year of Fish',
      text: 'My 2026 Year of Fish: 14 fish, 6 species, 10/12 months, biggest 34 in striped bass and best finish 1st. Angler type: The Tournament Shark.',
      url: 'http://localhost/year-of-fish',
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('a share sheet that is closed again is nothing to report', async () => {
    navigator.share = jest.fn().mockRejectedValue(new Error('AbortError'));
    await open();
    await turnTo(13);
    await act(async () => { userEvent.click(screen.getByRole('button', { name: /Share it/ })); });
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('where there is no share sheet it is copied instead, and says so', async () => {
    navigator.clipboard = { writeText: jest.fn().mockResolvedValue() };
    await open();
    await turnTo(13);
    await act(async () => { userEvent.click(screen.getByRole('button', { name: /Share it/ })); });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringMatching(/^My 2026 Year of Fish: 14 fish.* http:\/\/localhost\/year-of-fish$/));
    expect(screen.getByRole('status')).toHaveTextContent('Copied. Paste it wherever the crew is.');
  });

  test('where it can\'t be copied either, it says a screenshot will do', async () => {
    await open();
    await turnTo(13);
    await act(async () => { userEvent.click(screen.getByRole('button', { name: /Share it/ })); });
    expect(screen.getByRole('status')).toHaveTextContent('Couldn\'t copy it here. A screenshot works too.');
  });

  test('Watch again starts over, without asking for the year again', async () => {
    const { auth } = await open();
    await turnTo(13);
    userEvent.click(screen.getByRole('button', { name: /Watch again/ }));
    expect(counter()).toBe('1 / 13');
    expect(auth.getYearReview).toHaveBeenCalledTimes(1);
  });

  test('Done goes back to where it was opened from', async () => {
    await open();
    await turnTo(13);
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('Home page')).toBeInTheDocument();
  });

  test('the cross closes it from any slide', async () => {
    await open(undefined, { from: '/profile' });
    await started();
    userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText('Profile page')).toBeInTheDocument();
  });

  test('so does Escape', async () => {
    await open(undefined, { from: '/profile' });
    await started();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByText('Profile page')).toBeInTheDocument();
  });

  test('opened by its address there is nowhere to go back to, so closing it goes Home', async () => {
    await open(undefined, { from: null });
    await started();
    userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText('Home page')).toBeInTheDocument();
    expect(where.pathname).toBe('/home');
  });

  test('a step back is only trusted when a link inside the app opened it: after a bad address, closing goes Home, not back', async () => {
    useAuth.mockReturnValue(makeBaseAuth());
    // Somebody followed a link to the Profile, then typed an address for a year there is nothing of.
    render(<MemoryRouter initialEntries={['/profile', '/year-of-fish/1999']} initialIndex={1}>
      <Browser />
      <Routes>
        <Route path="/home" element={<p>Home page</p>} />
        <Route path="/profile" element={<p>Profile page</p>} />
        <Route path="/year-of-fish/:year?" element={<YearOfFish today="2026-12-01" />} />
      </Routes>
    </MemoryRouter>);
    await started();
    expect(where.pathname).toBe('/year-of-fish');
    userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText('Home page')).toBeInTheDocument();
  });

  test('a redirect from a bad address keeps the link\'s word that it came from the app', async () => {
    await open(undefined, { at: '/year-of-fish/1999', from: '/profile' });
    await started();
    userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText('Profile page')).toBeInTheDocument();
  });
});

describe('a year with little or nothing in it', () => {
  test('nothing at all: four slides, a kind word, and nothing made up', async () => {
    await open({ getYearReview: jest.fn().mockResolvedValue({ error: null, data: NOTHING }), profile: { display_name: 'New angler' } });
    await screen.findByRole('heading', { level: 2, name: /Angler, here's your year on the water/ });
    expect(counter()).toBe('1 / 4');
    userEvent.click(next());
    expect(headline()).toBe('0 fish on the books this year.');
    expect(lines()).toEqual(['It happens. The fish were safe from you.', 'There\'s still time: go and log one.']);
    userEvent.click(next());
    expect(headline()).toBe('The One That Got Away');
    userEvent.click(next());
    expect([...document.querySelectorAll('.yof-stats div')].map(text)).toEqual(['fish0']);
    expect(screen.getByRole('button', { name: /Share it/ })).toBeInTheDocument();
  });

  test('one fish: the slides it has something for, and no others', async () => {
    const one = { ...NOTHING, fishYearCatches: [{ id: 'only', user_id: ME, year: 2026, month: 'May', species: 'Brook Trout', caught_at: '2026-05-16', photo_url: '', created_at: '2026-05-16T15:00:00Z' }] };
    await open({ getYearReview: jest.fn().mockResolvedValue({ error: null, data: one }) });
    await started();
    expect(counter()).toBe('1 / 6');
    userEvent.click(next());
    expect(headline()).toBe('1 fish logged. One. But it counts.');
  });
});

describe('when the year can\'t be read', () => {
  test('it says so instead of an empty year, and Try again reads it again', async () => {
    const getYearReview = jest.fn().mockResolvedValueOnce({ error: { message: 'permission denied' } }).mockResolvedValue({ error: null, data: ROWS });
    await open({ getYearReview });
    expect(await screen.findByRole('alert')).toHaveTextContent('Your year couldn\'t be read just now.');
    expect(headline()).toBe('That one got away.');
    // Nothing was seen, so Home goes on offering it.
    expect(yearOfFishSeen(ME, 2026)).toBe(false);
    expect(screen.queryByText(/fish logged/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to the dock' })).toHaveAttribute('href', '/home');
    userEvent.click(screen.getByRole('button', { name: /Try again/ }));
    await started();
    expect(getYearReview).toHaveBeenCalledTimes(2);
    expect(counter()).toBe('1 / 13');
  });

  test('a read that throws is the same, and the cross still closes it', async () => {
    await open({ getYearReview: jest.fn().mockRejectedValue(new Error('network')) });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText('Home page')).toBeInTheDocument();
  });

  test('rows the review can\'t be made from are the same: it says so, and doesn\'t wait for ever', async () => {
    await open({ getYearReview: jest.fn().mockResolvedValue({ error: null, data: { ...ROWS, fishYearCatches: null } }) });
    expect(await screen.findByRole('alert')).toHaveTextContent('Your year couldn\'t be read just now.');
  });

  test('a provider that throws before it has asked anything is the same too', async () => {
    await open({ getYearReview: jest.fn(() => { throw new Error('no session'); }) });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  test('leaving while it is still being read is quiet', async () => {
    let answer;
    const { unmount } = await open({ getYearReview: jest.fn(() => new Promise((resolve) => { answer = resolve; })) });
    unmount();
    await act(async () => { answer({ error: null, data: ROWS }); });
    await waitFor(() => expect(document.documentElement).not.toHaveClass('yof-open'));
  });
});

describe('while it is the admin\'s preview', () => {
  beforeEach(() => audience.is('admin'));

  test('the admin opens it like anybody will', async () => {
    const { auth } = await open({ isAdmin: true });
    await started();
    expect(auth.getYearReview).toHaveBeenCalledWith(2026);
    expect(headline()).toBe('2026 Robin, here\'s your year on the water.');
  });

  test('a member who has the address goes Home, and none of their year is read', async () => {
    const { auth } = await open({ isAdmin: false }, { from: null });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(where.pathname).toBe('/home');
    expect(auth.getYearReview).not.toHaveBeenCalled();
    expect(screen.queryByRole('main')).toBeNull();
    expect(screen.queryByText('Reeling in your year...')).toBeNull();
    expect(yearOfFishSeen(ME, 2026)).toBe(false);
  });

  test('the same for an address that names a year, and for one that names nonsense', async () => {
    const named = await open({}, { at: '/year-of-fish/2025', from: null });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(named.auth.getYearReview).not.toHaveBeenCalled();
    named.unmount();
    const nonsense = await open({}, { at: '/year-of-fish/everything', from: null });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(where.pathname).toBe('/home');
    expect(nonsense.auth.getYearReview).not.toHaveBeenCalled();
  });

  test('going Home replaces the address, so Back doesn\'t bring the member round to it again', async () => {
    await open({ isAdmin: false }, { at: '/year-of-fish', from: '/profile' });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(where.pathname).toBe('/home');
    expect(where.state).toBeNull();
  });
});

describe('out of its season', () => {
  // (The owner: "let's just leave it special to this time of year". It used to be there all
  // year, a link on Profile that opened the year so far.)
  test('its address goes Home, and none of the year is read', async () => {
    for (const today of ['2027-02-01', '2026-06-15', '2026-11-30']) {
      const { auth, unmount } = await open({}, { today, from: null });
      expect(await screen.findByText('Home page')).toBeInTheDocument();
      expect(where.pathname).toBe('/home');
      expect(auth.getYearReview).not.toHaveBeenCalled();
      expect(screen.queryByRole('main')).toBeNull();
      unmount();
    }
  });

  test('so does an address that names a year, and for the admin as for anybody', async () => {
    const named = await open({}, { at: '/year-of-fish/2026', today: '2027-03-10', from: null });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(named.auth.getYearReview).not.toHaveBeenCalled();
    named.unmount();
    const admin = await open({ isAdmin: true }, { today: '2027-03-10', from: null });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(admin.auth.getYearReview).not.toHaveBeenCalled();
  });

  test('the last day of January is still in, and the first of February is not', async () => {
    const last = await open({}, { today: '2027-01-31' });
    await started();
    expect(last.auth.getYearReview).toHaveBeenCalledWith(2026);
    last.unmount();
    const after = await open({}, { today: '2027-02-01', from: null });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(after.auth.getYearReview).not.toHaveBeenCalled();
  });

  // Whether it is in season is asked once, of the day it is opened on. (In the app nobody
  // hands the page a date: the calendar turns, and the provider renders it again.)
  test('a story that is open as the season runs out stays open, and stays the year it was', async () => {
    const auth = makeBaseAuth();
    useAuth.mockReturnValue(auth);
    const page = (today) => <MemoryRouter initialEntries={['/year-of-fish']}>
      <Browser />
      <Routes>
        <Route path="/home" element={<p>Home page</p>} />
        <Route path="/year-of-fish/:year?" element={<YearOfFish today={today} />} />
      </Routes>
    </MemoryRouter>;
    const view = render(page('2027-01-31'));
    await started();
    userEvent.click(next());
    const before = { slide: counter(), words: headline() };
    view.rerender(page('2027-02-01'));
    expect(screen.queryByText('Home page')).toBeNull();
    expect(where.pathname).toBe('/year-of-fish');
    // Still the slide they were on, of the year that just ended: not sent Home, and not handed
    // a day-old 2027 in its place.
    expect({ slide: counter(), words: headline() }).toEqual(before);
    expect(auth.getYearReview).toHaveBeenCalledTimes(1);
    expect(auth.getYearReview).toHaveBeenCalledWith(2026);
  });

  test('under a preview the admin can still open it by its address, to look before the season; nobody else can', async () => {
    audience.is('admin');
    const admin = await open({ isAdmin: true }, { today: '2026-11-20', from: null });
    await started();
    expect(admin.auth.getYearReview).toHaveBeenCalledWith(2026);
    admin.unmount();
    const member = await open({ isAdmin: false }, { today: '2026-11-20', from: null });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(member.auth.getYearReview).not.toHaveBeenCalled();
  });
});

describe('once it is opened to the crew', () => {
  test('a member who isn\'t the admin opens their own year', async () => {
    const { auth } = await open({ isAdmin: false });
    await started();
    expect(auth.getYearReview).toHaveBeenCalledTimes(1);
    expect(where.pathname).toBe('/year-of-fish');
  });
});
