import React from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FishingGame from './FishingGame';
import { SPECIES_SIZE } from './utils/gameSpecies';
import { pixelFishSize } from './components/FishIllustration';
import { weeklyFor } from './utils/gameWeekly';
import { useAuth } from './context/AuthContext';
import { stepReel } from './utils/reelPhysics';
import { twitchJerk, stepCrank, stepDrift, mendLine } from './utils/lurePhysics';

jest.mock('./context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('./utils/reelPhysics', () => {
  const actual = jest.requireActual('./utils/reelPhysics');
  return { ...actual, stepReel: jest.fn(actual.stepReel) };
});
jest.mock('./utils/lurePhysics', () => {
  const actual = jest.requireActual('./utils/lurePhysics');
  return { ...actual, twitchJerk: jest.fn(actual.twitchJerk), stepCrank: jest.fn(actual.stepCrank), stepDrift: jest.fn(actual.stepDrift), mendLine: jest.fn(actual.mendLine) };
});

// A fixed daytime clock so the dock, the captain and the derby don't depend on when CI runs.
const NOON = () => new Date(2026, 5, 15, 12, 0, 0);

function makeGameProfile(overrides = {}) {
  return { tackle_points: 100, rod_level: 1, line_level: 1, reel_level: 1, bait_level: 1, owned_lures: [], ...overrides };
}

function makeBaseAuth(overrides = {}) {
  return {
    profile: { display_name: 'Andre', avatar_url: '' },
    personalBests: [],
    getGameProfile: jest.fn().mockResolvedValue(makeGameProfile()),
    listMyTrophies: jest.fn().mockResolvedValue([]),
    logGameCatch: jest.fn().mockResolvedValue({
      error: null,
      catchEntry: { id: 'gc-1', species: 'trout', rarity: 'common', size_label: '8.0 in', points_earned: 5 },
      gameProfile: makeGameProfile({ tackle_points: 105 }),
    }),
    purchaseUpgrade: jest.fn(),
    charterBoat: jest.fn(),
    purchaseLure: jest.fn(),
    purchaseFlyRod: jest.fn(),
    purchaseApparel: jest.fn(),
    logJunk: jest.fn().mockResolvedValue({ error: null, isNew: true }),
    rebuildTrack: jest.fn(),
    joinCharterClub: jest.fn(),
    claimWeeklyBounty: jest.fn(),
    listClubRecords: jest.fn().mockResolvedValue([]),
    saveLook: jest.fn().mockResolvedValue({ error: null }),
    ...overrides,
  };
}

async function advance(ms) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function reachWaiting() {
  await userEvent.click(screen.getByRole('button', { name: 'Cast' }));
  await userEvent.click(screen.getByRole('button', { name: /^cast!/i }));
}

beforeEach(() => {
  jest.useFakeTimers({ legacyFakeTimers: true });
  useAuth.mockReturnValue(makeBaseAuth());
  jest.spyOn(Math, 'random').mockReturnValue(0.5);
  stepReel.mockClear();
  twitchJerk.mockClear();
  stepCrank.mockClear();
});

afterEach(() => {
  Math.random.mockRestore();
  jest.useRealTimers();
});

test('shows a loading state, then one game frame with the shop and trophy case as overlays', async () => {
  render(<FishingGame clock={NOON} />);
  expect(screen.getByText(/loading your tackle box/i)).toBeInTheDocument();
  // The game's logo is on the loading screen — the pixel logo, inside the game's own frame...
  expect(screen.getByAltText('Cast & Catch')).toHaveAttribute('src', expect.stringContaining('logo_pixel'));
  expect(screen.getByAltText('Cast & Catch').closest('.game-frame')).toHaveClass('is-loading');
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('button', { name: 'Cast' })).toBeInTheDocument();
  // ...and holds on the stage for a beat once the dock is up, without taking a tap.
  expect(document.querySelector('.game-splash img')).toHaveAttribute('src', expect.stringContaining('logo_pixel'));
  // The frame knows the hour, so the deck can go under the night with the stage.
  expect(document.querySelector('.game-frame')).toHaveAttribute('data-period', 'day');
  await advance(1800);
  expect(document.querySelector('.game-splash')).toBeNull();
  expect(screen.getByLabelText('100 tackle points')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();

  await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  expect(screen.getByRole('dialog', { name: /real bests and game bests/i })).toBeInTheDocument();
  expect(screen.getByText(/nothing on the wall yet/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /close real bests/i }));
  expect(screen.queryByRole('dialog')).toBeNull();

  await userEvent.click(screen.getByRole('button', { name: 'Shop' }));
  ['Rod', 'Line', 'Reel', 'Bait'].forEach((label) => expect(screen.getByText(label)).toBeInTheDocument());
});

test('striking before a bite ends the round as a false start', async () => {
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await reachWaiting();
  expect(screen.getByText(/waiting for a bite/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook' }));
  expect(screen.getByText(/too early/i)).toBeInTheDocument();
});

test('missing the hookset window lets the fish steal the bait', async () => {
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await reachWaiting();
  await advance(4000);
  expect(screen.getByText(/fish on/i)).toBeInTheDocument();
  await advance(2000);
  expect(screen.getByText(/stole the bait/i)).toBeInTheDocument();
});

test('a stick on the line is landed like a fish, pays nothing, and is never logged', async () => {
  const logGameCatch = jest.fn().mockResolvedValue({ error: null });
  useAuth.mockReturnValue(makeBaseAuth({ logGameCatch }));
  // Under the junk chance at the bite; the 0.5 default elsewhere keeps the rest deterministic.
  Math.random.mockReturnValue(0.01);
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await reachWaiting();
  await advance(4000);
  Math.random.mockReturnValue(0.5);
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook!' }));
  stepReel.mockReturnValueOnce({ fishPos: 50, fishVel: 0, zonePos: 50, progress: 100, tension: 0 });
  await advance(80);
  expect(await screen.findByText(/a stick\. not a fish/i)).toBeInTheDocument();
  expect(document.querySelector('.scene-plaque')).toHaveTextContent('JUNK');
  expect(document.querySelector('.scene-plaque')).toHaveTextContent('+0 tackle points');
  expect(screen.getByText(/that's a stick/i)).toBeInTheDocument();
  expect(logGameCatch).not.toHaveBeenCalled();
  // Flotsam goes on the shelf instead, and the deck says so the first time.
  expect(screen.getByText(/new on the flotsam shelf/i)).toBeInTheDocument();
});

test('a maxed track can be rebuilt for a permanent bonus, and the charter club makes every charter free', async () => {
  const maxed = makeGameProfile({ tackle_points: 3000, rod_level: 5, line_level: 5, reel_level: 5, bait_level: 5, rebuilds: { rod: 1 } });
  const rebuildTrack = jest.fn().mockResolvedValue({ error: null, gameProfile: { ...maxed, tackle_points: 1000, line_level: 1, rebuilds: { rod: 1, line: 1 } }, rebuilds: 1 });
  const joinCharterClub = jest.fn().mockResolvedValue({ error: null, gameProfile: { ...maxed, charter_member: true } });
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(maxed), rebuildTrack, joinCharterClub }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Shop' }));
  expect(screen.getByText(/strip a track down and rebuild it better/i)).toBeInTheDocument();
  // The rod, rebuilt once, wears its star and offers the second rebuild at a higher price.
  // (the star is the chrome's pixel glyph, not the ★ character).
  const stars = screen.getByTitle(/rebuilt 1 time/i).querySelectorAll('img.chrome-glyph');
  expect(stars).toHaveLength(1);
  expect(stars[0]).toHaveAttribute('src', expect.stringContaining('star'));
  expect(screen.getByRole('button', { name: 'Rebuild · 2000 pts' })).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole('button', { name: 'Rebuild · 1500 pts' })[0]);
  expect(rebuildTrack).toHaveBeenCalledWith('line');
  expect(await screen.findByText(/built it back better/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Upgrade · 40 pts' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Join · 1200 pts' }));
  expect(joinCharterClub).toHaveBeenCalled();
  expect(await screen.findByText(/you're a member/i)).toBeInTheDocument();
  expect(screen.getByText(/ray's boats are yours/i)).toBeInTheDocument();
});

test('the almanac grades records and the trophy case keeps the tag and flotsam shelves', async () => {
  const at = (species, t) => { const [min, max] = SPECIES_SIZE[species]; return Math.round((min + (max - min) * t) * 10) / 10; };
  const records = { bluegill: { size_in: at('bluegill', 0.95), catch_id: 'c1' }, pike: { size_in: at('pike', 0.65), catch_id: 'c2' }, laketrout: { size_in: at('laketrout', 0.1), catch_id: 'c3' } };
  const profileData = makeGameProfile({ records, tags: [{ species: 'pike', from: 'Kevin', at: '2026-09-01T12:00:00Z', catch_id: 'k1' }], junk_found: ['boot'] });
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(profileData), listMyTrophies: jest.fn().mockResolvedValue([{ id: 'c1', species: 'bluegill', rarity: 'common', size_label: '12.0 in', size_in: at('bluegill', 0.95), points_earned: 6 }]) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Almanac' }));
  expect(document.querySelector('.almanac-progress')).toHaveTextContent(/1 gold, 1 silver, 1 bronze/i);
  expect(document.querySelector('.almanac-card[data-species="bluegill"] .grade-pip')).toHaveAttribute('data-grade', 'gold');
  expect(document.querySelector('.almanac-card[data-species="laketrout"] .grade-pip')).toHaveAttribute('data-grade', 'bronze');
  await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  expect(screen.getByText('Gold')).toBeInTheDocument();
  expect(screen.getByText(/fish tags · 1/i)).toBeInTheDocument();
  expect(screen.getByText(/kevin's,/i)).toBeInTheDocument();
  expect(screen.getByText(/flotsam shelf · 1 \/ 4/i)).toBeInTheDocument();
  expect(document.querySelector('.junk-card[data-junk="boot"]')).toHaveClass('is-found');
  expect(document.querySelector('.junk-card[data-junk="bottle"]')).toHaveClass('is-unknown');
  // The size line and the grade tag each have their own class: the size line used to be styled
  // as a :last-child, so a grade tag after it dropped it from 10px to 16px and took its colour
  // (cream on silver and gold, about 1:1).
  const card = document.querySelector('.trophy-card:not(.is-real)');
  expect(card.querySelector('.trophy-size')).toHaveTextContent('12.0 in · +6 pts');
  expect(card.querySelector('.trophy-name')).toHaveTextContent('Bluegill');
  expect(card.querySelector('.grade-tag.is-gold')).toHaveTextContent('Gold');
});

// Every fish in the chrome is the in-game pixel variant, drawn at its own size (one file pixel
// to one CSS pixel): the almanac, the trophy wall, the club records, the derby, the tag and
// flotsam shelves. The site keeps the stickers.
test('the almanac, the trophy case and its shelves show the pixel fish at their own size', async () => {
  const profileData = makeGameProfile({ records: { walleye: { size_in: 22, catch_id: 'c1' } }, tags: [{ species: 'pike', from: 'Kevin', at: '2026-09-01T12:00:00Z', catch_id: 'k1' }], junk_found: ['boot'] });
  useAuth.mockReturnValue(makeBaseAuth({
    getGameProfile: jest.fn().mockResolvedValue(profileData),
    listMyTrophies: jest.fn().mockResolvedValue([{ id: 'c1', species: 'walleye', rarity: 'rare', size_label: '22.0 in', size_in: 22, points_earned: 40 }]),
    listClubRecords: jest.fn().mockResolvedValue([{ species: 'smallmouth', sizeIn: 21, userId: 'u2', anglerName: 'Kevin' }]),
  }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  const isPixelAtOwnSize = (img, species) => {
    expect(img).toHaveAttribute('data-variant', 'pixel');
    expect(img).toHaveAttribute('data-species', species);
    const { w, h } = pixelFishSize(species);
    expect(img.style.width).toBe(`${w}px`);
    expect(img.style.height).toBe(`${h}px`);
  };
  await userEvent.click(screen.getByRole('button', { name: 'Almanac' }));
  isPixelAtOwnSize(document.querySelector('.almanac-card[data-species="walleye"] img'), 'walleye');
  isPixelAtOwnSize(document.querySelector('.almanac-card[data-species="pike"] img'), 'pike');
  await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  isPixelAtOwnSize(document.querySelector('.trophy-card img'), 'walleye');
  isPixelAtOwnSize(document.querySelector('.fish-tag img'), 'pike');
  isPixelAtOwnSize(document.querySelector('.junk-card[data-junk="boot"] img'), 'boot');
  isPixelAtOwnSize(await screen.findByRole('img', { name: /smallmouth/i }), 'smallmouth');
  expect(document.querySelector('.derby-head .derby-fish')).toHaveAttribute('data-variant', 'pixel');
  expect(document.querySelectorAll('.game-overlay img.fish-illustration:not([data-variant="pixel"])')).toHaveLength(0);
});

// The rooms are dimmed by how bright they are: Sal's shop is a bright room, Marina's and the
// trophy wall (behind the almanac too) are dark ones and take a lighter scrim.
test('the dark rooms take a lighter scrim than the shop', async () => {
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Shop' }));
  expect(document.querySelector('.game-overlay-panel')).toHaveAttribute('data-scrim', '0.3 0.55');
  await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  expect(document.querySelector('.game-overlay-panel')).toHaveAttribute('data-scrim', '0.15 0.45');
  await userEvent.click(screen.getByRole('button', { name: 'Outfit' }));
  expect(document.querySelector('.game-overlay-panel')).toHaveAttribute('data-scrim', '0.15 0.45');
});

test('the catch is up the moment it is landed, before the log answers, and a tap after a beat returns to the dock', async () => {
  const logGameCatch = jest.fn(() => new Promise(() => {}));
  useAuth.mockReturnValue(makeBaseAuth({ logGameCatch }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await reachWaiting();
  await advance(4000);
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook!' }));
  stepReel.mockReturnValueOnce({ fishPos: 50, fishVel: 0, zonePos: 50, progress: 100, tension: 0 });
  await advance(80);
  expect(logGameCatch).toHaveBeenCalled();
  // The plaque is on the stage while the round trip is still out.
  expect(document.querySelector('.scene-plaque')).toHaveTextContent(/in$|tackle points/i);
  expect(document.querySelector('.scene-catch')).toBeInTheDocument();
  expect(screen.getByText(/landed!/i)).toBeInTheDocument();
  // The release of the hold that landed it does not dismiss it...
  expect(screen.queryByRole('button', { name: 'Tap to continue' })).toBeNull();
  await advance(700);
  // ...but a tap after that does.
  await userEvent.click(screen.getByRole('button', { name: 'Tap to continue' }));
  expect(screen.getByRole('button', { name: 'Cast' })).toBeInTheDocument();
  expect(document.querySelector('.scene-catch')).toBeNull();
});

test('landing the fish logs the catch and shows the trophy result', async () => {
  const logGameCatch = jest.fn().mockResolvedValue({
    error: null,
    catchEntry: { id: 'gc-1', species: 'trout', rarity: 'common', size_label: '8.0 in', points_earned: 5 },
    gameProfile: makeGameProfile({ tackle_points: 105 }),
  });
  useAuth.mockReturnValue(makeBaseAuth({ logGameCatch }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await reachWaiting();
  await advance(4000);
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook!' }));
  expect(screen.getByRole('button', { name: 'Hold to reel' })).toBeInTheDocument();

  stepReel.mockReturnValueOnce({ fishPos: 50, fishVel: 0, zonePos: 50, progress: 100, tension: 0 });
  await advance(80);

  expect(logGameCatch).toHaveBeenCalledWith(expect.objectContaining({ species: expect.any(String), rarity: expect.any(String) }));
  expect(await screen.findByText(/landed!/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Back to the dock' })).toBeInTheDocument();
});

test('a snapped line ends the round without logging a catch', async () => {
  const logGameCatch = jest.fn();
  useAuth.mockReturnValue(makeBaseAuth({ logGameCatch }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await reachWaiting();
  await advance(4000);
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook!' }));

  stepReel.mockReturnValueOnce({ fishPos: 50, fishVel: 0, zonePos: 50, progress: 10, tension: 9999 });
  await advance(80);

  expect(logGameCatch).not.toHaveBeenCalled();
  expect(screen.getByText(/line snapped/i)).toBeInTheDocument();
});

test('purchasing an upgrade updates the tackle profile shown', async () => {
  const purchaseUpgrade = jest.fn().mockResolvedValue({ error: null, gameProfile: makeGameProfile({ tackle_points: 60, rod_level: 2 }) });
  useAuth.mockReturnValue(makeBaseAuth({ purchaseUpgrade }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Shop' }));
  await userEvent.click(screen.getAllByRole('button', { name: /upgrade/i })[0]);
  expect(purchaseUpgrade).toHaveBeenCalledWith('rod');
  expect(await screen.findByLabelText('60 tackle points')).toBeInTheDocument();
  expect(screen.getByText(/lv 2/i)).toBeInTheDocument();
});

test('shows the server error when an upgrade purchase fails', async () => {
  const purchaseUpgrade = jest.fn().mockResolvedValue({ error: new Error('Not enough tackle points yet.') });
  useAuth.mockReturnValue(makeBaseAuth({ purchaseUpgrade }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Shop' }));
  await userEvent.click(screen.getAllByRole('button', { name: /upgrade/i })[0]);
  expect(await screen.findByText(/not enough tackle points yet/i, { selector: '.form-error' })).toBeInTheDocument();
});

test('chartering an offshore trip deducts tackle points before casting', async () => {
  const charterBoat = jest.fn().mockResolvedValue({ error: null, gameProfile: makeGameProfile({ tackle_points: 50 }) });
  useAuth.mockReturnValue(makeBaseAuth({ charterBoat }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });

  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  await userEvent.click(screen.getByRole('button', { name: /offshore/i }));
  await userEvent.click(screen.getByRole('button', { name: 'Cast' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  expect(charterBoat).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('50 tackle points')).toBeInTheDocument();
  expect(screen.getByText(/tap to stop the cast/i)).toBeInTheDocument();
});

test('declines to charter without enough points and stays on the dock', async () => {
  const charterBoat = jest.fn().mockResolvedValue({ error: new Error('Not enough tackle points to charter a boat.') });
  useAuth.mockReturnValue(makeBaseAuth({ charterBoat }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });

  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  await userEvent.click(screen.getByRole('button', { name: /offshore/i }));
  await userEvent.click(screen.getByRole('button', { name: 'Cast' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  expect(await screen.findByText(/not enough tackle points to charter a boat/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cast' })).toBeInTheDocument();
});

test('leaving offshore and coming back requires chartering again', async () => {
  const charterBoat = jest.fn().mockResolvedValue({ error: null, gameProfile: makeGameProfile({ tackle_points: 50 }) });
  useAuth.mockReturnValue(makeBaseAuth({ charterBoat }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });

  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  await userEvent.click(screen.getByRole('button', { name: /offshore/i }));
  await userEvent.click(screen.getByRole('button', { name: 'Cast' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(charterBoat).toHaveBeenCalledTimes(1);

  await userEvent.click(screen.getByRole('button', { name: /^cast!/i }));
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook' }));
  await userEvent.click(screen.getByRole('button', { name: 'Back to the dock' }));

  // Same trip, still chartered — casting again shouldn't charge a second time.
  await userEvent.click(screen.getByRole('button', { name: 'Cast' }));
  await act(async () => { await Promise.resolve(); });
  expect(charterBoat).toHaveBeenCalledTimes(1);

  await userEvent.click(screen.getByRole('button', { name: /^cast!/i }));
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook' }));
  await userEvent.click(screen.getByRole('button', { name: 'Back to the dock' }));

  // Switching away and back to offshore ends the trip, so it charters again.
  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  await userEvent.click(screen.getByRole('button', { name: /^river/i }));
  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  await userEvent.click(screen.getByRole('button', { name: /offshore/i }));
  await userEvent.click(screen.getByRole('button', { name: 'Cast' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(charterBoat).toHaveBeenCalledTimes(2);
});

test('unlocking a lure spends tackle points and ties it on', async () => {
  const purchaseLure = jest.fn().mockResolvedValue({ error: null, gameProfile: makeGameProfile({ tackle_points: 40, owned_lures: ['jerkbait'] }) });
  useAuth.mockReturnValue(makeBaseAuth({ purchaseLure }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });

  // The deck only shows what's tied on; the tray behind the signpost holds the lures.
  expect(screen.queryByRole('button', { name: /jerk bait/i })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Lures · Live bait tied on' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  expect(document.querySelectorAll('.lure-icon').length).toBe(3);
  expect(screen.getByRole('button', { name: /jerk bait unlock · 60 pts/i })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /jerk bait/i }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  expect(purchaseLure).toHaveBeenCalledWith('jerkbait');
  expect(screen.getByLabelText('40 tackle points')).toBeInTheDocument();
  expect(screen.getByText('Jerk bait', { selector: '.hud-chip' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /jerk bait owned/i })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Close lures' }));
  expect(screen.getByRole('button', { name: 'Lures · Jerk bait tied on' })).toBeInTheDocument();
});

test('a failed lure purchase shows the error and keeps live bait tied on', async () => {
  const purchaseLure = jest.fn().mockResolvedValue({ error: new Error('Not enough tackle points yet.') });
  useAuth.mockReturnValue(makeBaseAuth({ purchaseLure }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  await userEvent.click(screen.getByRole('button', { name: /crank bait/i }));
  expect(await screen.findByText(/not enough tackle points yet/i, { selector: '.form-error' })).toBeInTheDocument();
  expect(screen.getByText('Live bait', { selector: '.hud-chip' })).toBeInTheDocument();
});

test('jerk bait: twitching on the beat fills attraction and triggers the bite', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ owned_lures: ['jerkbait'] })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  await userEvent.click(screen.getByRole('button', { name: /jerk bait/i }));
  await reachWaiting();

  expect(screen.getByRole('button', { name: 'Twitch' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Set the hook' })).not.toBeInTheDocument();

  twitchJerk.mockReturnValueOnce({ attraction: 100, hits: 5, misses: 0, lastTwitchOnBeat: true });
  await userEvent.click(screen.getByRole('button', { name: 'Twitch' }));
  await act(async () => { await Promise.resolve(); });

  expect(screen.getByText(/fish on/i)).toBeInTheDocument();
});

test('jerk bait: running out of retrieve with no bite wastes the cast', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ owned_lures: ['jerkbait'] })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  await userEvent.click(screen.getByRole('button', { name: /jerk bait/i }));
  await reachWaiting();
  await advance(16000);
  expect(screen.getByText(/no takers/i)).toBeInTheDocument();
});

test('crank bait: a retrieve held in the strike zone triggers the bite', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ owned_lures: ['crankbait'] })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  await userEvent.click(screen.getByRole('button', { name: /crank bait/i }));
  await reachWaiting();

  expect(screen.getByRole('button', { name: 'Hold to crank' })).toBeInTheDocument();
  expect(fireEvent.contextMenu(screen.getByRole('button', { name: 'Hold to crank' }))).toBe(false);
  stepCrank.mockReturnValueOnce({ speed: 55, bandCenter: 55, attraction: 100, distance: 20, inBandTicks: 30, ticks: 30 });
  await advance(80);

  expect(screen.getByText(/fish on/i)).toBeInTheDocument();
});

test('crank bait: reaching the boat with no strike wastes the cast', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ owned_lures: ['crankbait'] })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  await userEvent.click(screen.getByRole('button', { name: /crank bait/i }));
  await reachWaiting();

  stepCrank.mockReturnValueOnce({ speed: 80, bandCenter: 40, attraction: 10, distance: 100, inBandTicks: 0, ticks: 30 });
  await advance(80);

  expect(screen.getByText(/nothing followed/i)).toBeInTheDocument();
});

// ---- The fly rod ----
test('the fly rod is bought at Sal\'s, then the flies show on the dock at the river', async () => {
  const purchaseFlyRod = jest.fn().mockResolvedValue({ error: null, gameProfile: makeGameProfile({ tackle_points: 30, fly_rod: true }) });
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ tackle_points: 150 })), purchaseFlyRod }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  // Without the rod the tray points at Sal's instead of showing flies.
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  expect(screen.queryByRole('button', { name: /dry fly/i })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /fly rod at sal's/i }));
  expect(screen.getByRole('button', { name: /buy · 120 pts/i })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /buy · 120 pts/i }));
  await act(async () => { await Promise.resolve(); });
  expect(purchaseFlyRod).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/match the hatch/i)).toBeInTheDocument();
  expect(document.querySelector('.fly-rod-owned')).toHaveTextContent(/^Owned The flies are on the dock/);
  await userEvent.click(screen.getByRole('button', { name: /close tackle shop/i }));
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  expect(screen.getByRole('button', { name: /dry fly unlock · 40 pts/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /nymph unlock · 50 pts/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /streamer unlock · 70 pts/i })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /fly rod at sal's/i })).not.toBeInTheDocument();
});

test('flies stay in the truck off trout water: the chips vanish on the bay and live bait goes back on', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ fly_rod: true, owned_lures: ['nymph'] })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  await userEvent.click(screen.getByRole('button', { name: /nymph owned/i }));
  expect(screen.getByText('Nymph', { selector: '.hud-chip' })).toBeInTheDocument();
  // Picking closes the tray; the hatch note is there when it's reopened.
  expect(screen.queryByRole('dialog', { name: 'Lures' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  expect(screen.getByText(/the hatch is on for this fly/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Close lures' }));
  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  await userEvent.click(screen.getByRole('button', { name: /^bay/i }));
  await advance(2000);
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  expect(screen.queryByRole('button', { name: /nymph/i })).not.toBeInTheDocument();
  expect(screen.getByText('Live bait', { selector: '.hud-chip' })).toBeInTheDocument();
});

test('the fly: cast to the rise, mend the drift, and a clean drift brings the take', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ fly_rod: true, owned_lures: ['dryfly'] })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  await userEvent.click(screen.getByRole('button', { name: /dry fly owned/i }));
  expect(screen.queryByRole('dialog', { name: 'Lures' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  expect(screen.getByText(/off-hatch for this fly/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Close lures' }));
  await userEvent.click(screen.getByRole('button', { name: 'Cast' }));
  // Math.random is pinned at 0.5: the trout rises at meter position 50, so the band sits 42-58.
  expect(screen.getByText(/stop the cast on the rise/i)).toBeInTheDocument();
  expect(document.querySelector('.scene-rise')).toHaveAttribute('data-rise', '50');
  expect(document.querySelector('.stage-meter-band').style.bottom).toBe('42%');
  await userEvent.click(screen.getByRole('button', { name: /^cast!/i }));

  expect(screen.getByRole('button', { name: 'Mend' })).toBeInTheDocument();
  expect(screen.getByText(/mend when the drag climbs/i)).toBeInTheDocument();
  expect(document.querySelector('.scene-lure')).toHaveAttribute('data-lure', 'dryfly');
  mendLine.mockReturnValueOnce({ drag: 0, drift: 20, attraction: 40, mends: 1, cleanMends: 1, ticks: 10, cleanTicks: 10, lastMendClean: true, accuracy: 0 });
  await userEvent.click(screen.getByRole('button', { name: 'Mend' }));
  expect(screen.getByText('Clean mend.')).toBeInTheDocument();

  stepDrift.mockReturnValueOnce({ drag: 10, drift: 30, attraction: 100, mends: 1, cleanMends: 1, ticks: 12, cleanTicks: 12, accuracy: 0, clean: true });
  await advance(80);
  expect(screen.getByText(/fish on/i)).toBeInTheDocument();
});

test('the fly: letting the drag set spooks the fish and spends the cast', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ fly_rod: true, owned_lures: ['streamer'] })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  await userEvent.click(screen.getByRole('button', { name: /streamer owned/i }));
  await reachWaiting();
  // CRA resets mock implementations between tests, so script the tick: drag has topped out.
  stepDrift.mockReturnValue({ drag: 100, drift: 45, attraction: 10, mends: 0, cleanMends: 0, ticks: 70, cleanTicks: 55, accuracy: 0, clean: false });
  await advance(80);
  expect(screen.getByText(/drag set in/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Mend' })).not.toBeInTheDocument();
});

// ---- Marina's Outfitters ----
test("Marina's sells apparel for points and the free look changes save straight away", async () => {
  const purchaseApparel = jest.fn().mockResolvedValue({ error: null, gameProfile: makeGameProfile({ tackle_points: 60, wardrobe: ['cap_red'] }) });
  const saveLook = jest.fn().mockImplementation(async (look) => {
    const bought = purchaseApparel.mock.calls.length > 0;
    return { error: null, look, gameProfile: makeGameProfile({ tackle_points: bought ? 60 : 100, wardrobe: bought ? ['cap_red'] : [], look }) };
  });
  useAuth.mockReturnValue(makeBaseAuth({ purchaseApparel, saveLook }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Outfit' }));
  expect(screen.getByText(/caps, shirts, vests, rods, boots and jeans on the racks/i)).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Your angler' })).toHaveAttribute('data-look', expect.stringContaining('medium|brown|cap_green'));

  await userEvent.click(screen.getByRole('button', { name: 'Deep skin' }));
  expect(saveLook).toHaveBeenLastCalledWith(expect.objectContaining({ skin: 'deep' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Blond hair' }));
  expect(saveLook).toHaveBeenLastCalledWith(expect.objectContaining({ skin: 'deep', hair: 'blond' }));
  expect(await screen.findByText(/looking sharp/i)).toBeInTheDocument();

  // A rack item is bought, then worn; the free club cap goes back to "owned".
  expect(screen.getByRole('button', { name: 'Club cap · Wearing' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Red cap · 40 pts' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(purchaseApparel).toHaveBeenCalledWith('cap_red');
  expect(saveLook).toHaveBeenLastCalledWith(expect.objectContaining({ hat: 'cap_red' }));
  expect(await screen.findByRole('button', { name: 'Red cap · Wearing' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Club cap · Owned' })).toBeEnabled();
  expect(screen.getByText(/the red cap — good choice/i)).toBeInTheDocument();
  expect(screen.getByLabelText('60 tackle points')).toBeInTheDocument();
  // The stage wears it too (stock art in jsdom, but the look is on the sprite).
  expect(document.querySelector('.scene-sprite.is-you')).toHaveAttribute('data-look', expect.stringContaining('cap_red'));
});

test("Marina's sells a dock dog and a cat: bought once, then sat beside the angler on the stage", async () => {
  const purchaseApparel = jest.fn().mockResolvedValue({ error: null, gameProfile: makeGameProfile({ tackle_points: 50, wardrobe: ['pet_dog'] }) });
  const saveLook = jest.fn().mockImplementation(async (look) => ({ error: null, look, gameProfile: makeGameProfile({ tackle_points: 50, wardrobe: ['pet_dog'], look }) }));
  useAuth.mockReturnValue(makeBaseAuth({ purchaseApparel, saveLook }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  expect(document.querySelector('.scene-pet')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Outfit' }));
  expect(screen.getByRole('button', { name: 'No pet · Wearing' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Bait-shop cat · 250 pts' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Dock dog · 250 pts' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(purchaseApparel).toHaveBeenCalledWith('pet_dog');
  expect(saveLook).toHaveBeenLastCalledWith(expect.objectContaining({ pet: 'pet_dog' }));
  expect(await screen.findByRole('button', { name: 'Dock dog · Wearing' })).toBeInTheDocument();
  expect(screen.getByText(/mind the bait bucket/i)).toBeInTheDocument();
  expect(document.querySelector('.scene-pet.is-you')).toHaveAttribute('data-pet', 'pet_dog');
});

test('a failed purchase is repeated back by Marina and nothing is worn', async () => {
  const purchaseApparel = jest.fn().mockResolvedValue({ error: new Error('Not enough tackle points yet.') });
  const saveLook = jest.fn();
  useAuth.mockReturnValue(makeBaseAuth({ purchaseApparel, saveLook }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Outfit' }));
  await userEvent.click(screen.getByRole('button', { name: 'Amber cap · 120 pts' }));
  expect(await screen.findByText(/not enough tackle points yet\. no harm in looking/i)).toBeInTheDocument();
  expect(saveLook).not.toHaveBeenCalled();
});

test('the angler on the stage is the signed-in person', async () => {
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  expect(document.querySelector('.game-scene[data-phase="ready"]')).toBeInTheDocument();
  expect(screen.getByText('ANDRE')).toBeInTheDocument();
});

test('real personal bests hang in the trophy case, tagged apart from game catches', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    personalBests: [{ id: 'pb-1', species: 'Striped Bass', size_label: '34 in', photo_url: '' }],
    listMyTrophies: jest.fn().mockResolvedValue([{ id: 'gc-1', species: 'walleye', rarity: 'uncommon', size_label: '18.0 in', points_earned: 12 }]),
  }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  expect(screen.getByText('Striped Bass')).toBeInTheDocument();
  expect(screen.getByText('Real PB')).toBeInTheDocument();
  expect(screen.getByText('34 in')).toBeInTheDocument();
  expect(document.querySelector('.trophy-card.is-real img')).toHaveAttribute('data-species', 'stripedbass');
  expect(screen.getByText('Walleye')).toBeInTheDocument();
  expect(screen.getByText('Uncommon')).toBeInTheDocument();
});

test('the shop owner reacts to a purchase and the captain pitches the charter', async () => {
  const purchaseUpgrade = jest.fn().mockResolvedValue({ error: null, gameProfile: makeGameProfile({ tackle_points: 60, rod_level: 2 }) });
  useAuth.mockReturnValue(makeBaseAuth({ purchaseUpgrade }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByText(/work the current seams/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Shop' }));
  expect(screen.getByText(/100 tackle points, huh/i)).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole('button', { name: /upgrade/i })[0]);
  expect(await screen.findByText(/rod will treat you right/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /close tackle shop/i }));

  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  await userEvent.click(screen.getByRole('button', { name: /offshore/i }));
  expect(screen.getByText(/50 points gets you past the reef/i)).toBeInTheDocument();
});

test('renders past catches in the trophy case', async () => {
  useAuth.mockReturnValue(makeBaseAuth({
    listMyTrophies: jest.fn().mockResolvedValue([
      { id: 'gc-1', species: 'shark', rarity: 'legendary', size_label: '50.0 in', points_earned: 150 },
    ]),
  }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  expect(screen.getByText('Shark')).toBeInTheDocument();
  expect(screen.getByText(/50\.0 in · \+150 pts/i)).toBeInTheDocument();
  expect(screen.getByText('Legendary')).toBeInTheDocument();
});

test('picking a new ground plays the trip on the stage, and casting cuts it short', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ charterBoat: jest.fn().mockResolvedValue({ error: null, gameProfile: makeGameProfile({ tackle_points: 50 }) }) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  expect(document.querySelector('.scene-travel')).toBeNull();

  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  await userEvent.click(screen.getByRole('button', { name: /^bay/i }));
  expect(document.querySelector('.scene-travel')).toHaveAttribute('data-vehicle', 'truck');
  expect(screen.getByText('Bay', { selector: '.hud-chip' })).toBeInTheDocument();
  await advance(2000);
  expect(document.querySelector('.scene-travel')).toBeNull();

  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  await userEvent.click(screen.getByRole('button', { name: /offshore/i }));
  expect(document.querySelector('.scene-travel')).toHaveAttribute('data-vehicle', 'boat');
  await userEvent.click(screen.getByRole('button', { name: 'Cast' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(document.querySelector('.scene-travel')).toBeNull();
});

test('the shop is a place: Sal, the shop interior, and gear icons on every upgrade', async () => {
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Shop' }));
  const panel = document.querySelector('.game-overlay-panel');
  expect(panel).toHaveClass('has-backdrop');
  expect(panel.getAttribute('data-backdrop')).toContain('shop');
  expect(document.querySelectorAll('.upgrade-icon').length).toBe(4);
});

// ---- The world: clock, almanac, derby, quests, bounties, sound ----

const NIGHT = () => new Date(2026, 5, 15, 23, 0, 0);

test('after dark the HUD says so, the captain changes his tip, and the roll is told the hour', async () => {
  render(<FishingGame clock={NIGHT} />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByText('Night', { selector: '.hud-chip' })).toBeInTheDocument();
  expect(screen.getByText(/catfish and walleye come out after dark/i)).toBeInTheDocument();
  expect(document.querySelector('.game-scene')).toHaveAttribute('data-period', 'night');
  expect(document.querySelector('.scene-tint')).toHaveClass('is-night');
});

test('the almanac shows silhouettes until a species is landed, then its name and the grade of its record', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ records: { walleye: { size_in: 22.5 } } })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Almanac' }));
  expect(screen.getByRole('dialog', { name: /almanac/i })).toBeInTheDocument();
  const walleye = document.querySelector('.almanac-card[data-species="walleye"]');
  expect(walleye).toHaveClass('is-known');
  expect(walleye).toHaveTextContent('Walleye');
  // How big it was is the trophy case's to say: the almanac marks the grade and doesn't repeat the size.
  expect(walleye.querySelector('.grade-pip')).toHaveAttribute('data-grade');
  expect(walleye).not.toHaveTextContent(/22\.5|best/i);
  const pike = document.querySelector('.almanac-card[data-species="pike"]');
  expect(pike).toHaveClass('is-unknown');
  expect(pike).toHaveTextContent('???');
  // The locked canyon is listed as a rumor, not by name.
  // The canyon, the flats and Baja are rumors until Ray's quests are done.
  expect(screen.getAllByRole('region', { name: 'Locked ground' })).toHaveLength(3);
  expect(document.querySelector('.almanac-progress')).toHaveTextContent('1 of 90 species landed');
});

test('landing your biggest of a species is called out as a record', async () => {
  const logGameCatch = jest.fn().mockResolvedValue({
    error: null, isRecord: true, completedQuests: [],
    catchEntry: { id: 'gc-1', species: 'trout', rarity: 'common', size_label: '14.0 in', points_earned: 5 },
    gameProfile: makeGameProfile({ tackle_points: 105, records: { trout: { size_in: 14 } } }),
  });
  useAuth.mockReturnValue(makeBaseAuth({ logGameCatch }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await reachWaiting();
  await advance(4000);
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook!' }));
  stepReel.mockReturnValueOnce({ fishPos: 50, fishVel: 0, zonePos: 50, progress: 100, tension: 0 });
  await advance(80);
  expect(await screen.findByText('NEW RECORD')).toBeInTheDocument();
  expect(logGameCatch).toHaveBeenCalledWith(expect.objectContaining({ sizeIn: expect.any(Number), biome: 'river' }));
  expect(screen.getByText(/your biggest yet/i)).toBeInTheDocument();
});

test('a record takes its species\' hook on the trophy wall; a smaller catch leaves the wall alone', async () => {
  const wall = [{ id: 'gc-old', species: 'trout', rarity: 'common', size_label: '9.0 in', points_earned: 5, created_at: '2026-06-01T00:00:00Z' }];
  const land = async (logGameCatch) => {
    useAuth.mockReturnValue(makeBaseAuth({ logGameCatch, listMyTrophies: jest.fn().mockResolvedValue(wall) }));
    render(<FishingGame clock={NOON} />);
    await act(async () => { await Promise.resolve(); });
    await reachWaiting();
    await advance(4000);
    await userEvent.click(screen.getByRole('button', { name: 'Set the hook!' }));
    stepReel.mockReturnValueOnce({ fishPos: 50, fishVel: 0, zonePos: 50, progress: 100, tension: 0 });
    await advance(80);
    expect(await screen.findByText(/landed!/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to the dock' }));
    await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  };

  await land(jest.fn().mockResolvedValue({
    error: null, isRecord: true, completedQuests: [],
    catchEntry: { id: 'gc-new', species: 'trout', rarity: 'common', size_label: '14.0 in', points_earned: 5 },
    gameProfile: makeGameProfile({ records: { trout: { size_in: 14, catch_id: 'gc-new' } } }),
  }));
  expect(document.querySelectorAll('.trophy-card:not(.is-real)')).toHaveLength(1);
  expect(screen.getByText(/14\.0 in · \+5 pts/)).toBeInTheDocument();
  expect(screen.queryByText(/9\.0 in/)).toBeNull();
});

test('a catch smaller than the record is logged but does not hang on the wall', async () => {
  const wall = [{ id: 'gc-old', species: 'trout', rarity: 'common', size_label: '9.0 in', points_earned: 5, created_at: '2026-06-01T00:00:00Z' }];
  const logGameCatch = jest.fn().mockResolvedValue({
    error: null, isRecord: false, completedQuests: [],
    catchEntry: { id: 'gc-small', species: 'trout', rarity: 'common', size_label: '7.0 in', points_earned: 5 },
    gameProfile: makeGameProfile({ records: { trout: { size_in: 9, catch_id: 'gc-old' } } }),
  });
  useAuth.mockReturnValue(makeBaseAuth({ logGameCatch, listMyTrophies: jest.fn().mockResolvedValue(wall) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await reachWaiting();
  await advance(4000);
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook!' }));
  stepReel.mockReturnValueOnce({ fishPos: 50, fishVel: 0, zonePos: 50, progress: 100, tension: 0 });
  await advance(80);
  expect(await screen.findByText(/landed!/i)).toBeInTheDocument();
  expect(logGameCatch).toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Back to the dock' }));
  await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  expect(document.querySelectorAll('.trophy-card:not(.is-real)')).toHaveLength(1);
  expect(screen.getByText(/9\.0 in · \+5 pts/)).toBeInTheDocument();
  expect(screen.queryByText(/7\.0 in/)).toBeNull();
});

test('the trophy case opens on this week\'s derby board', async () => {
  const listDerbyLeaders = jest.fn().mockResolvedValue([
    { userId: 'user-2', anglerName: 'Kevin', sizeIn: 24, catchId: 'a', createdAt: '2026-06-15T10:00:00Z', avatarUrl: '' },
    { userId: 'user-1', anglerName: 'Andre', sizeIn: 21.5, catchId: 'b', createdAt: '2026-06-15T11:00:00Z', avatarUrl: '' },
  ]);
  useAuth.mockReturnValue(makeBaseAuth({ listDerbyLeaders }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  expect(listDerbyLeaders).toHaveBeenCalledWith(expect.objectContaining({ species: expect.any(String), since: expect.stringMatching(/T00:00:00/) }));
  expect(await screen.findByText('Kevin')).toBeInTheDocument();
  expect(screen.getByText('24.0 in')).toBeInTheDocument();
  expect(screen.getByText('21.5 in')).toBeInTheDocument();
  expect(screen.getByRole('region', { name: /club derby/i })).toHaveTextContent(/biggest .* this week/i);
});

test('the canyon stays locked on the map until the proving quest is done', async () => {
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  expect(screen.getByRole('button', { name: 'The Canyon · Locked' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: /dismiss fishing grounds/i }));

  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ quests: { rays_proving: { progress: 3, done: true, claimed: false } } })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getAllByRole('button', { name: 'Travel' })[1]);
  expect(screen.getByRole('button', { name: 'The Canyon · Charter · 80 pts' })).toBeEnabled();
});

test("Cap'n Ray tracks the proving quest on the dock and it completes on the third bay fish", async () => {
  const logGameCatch = jest.fn().mockResolvedValue({
    error: null, isRecord: false, completedQuests: ['rays_proving'],
    catchEntry: { id: 'gc-1', species: 'flounder', rarity: 'common', size_label: '14.0 in', points_earned: 5 },
    gameProfile: makeGameProfile({ quests: { rays_proving: { progress: 3, done: true, claimed: false } } }),
  });
  useAuth.mockReturnValue(makeBaseAuth({ logGameCatch, getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ quests: { rays_proving: { progress: 2, done: false, claimed: false } } })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Travel' }));
  await userEvent.click(screen.getByRole('button', { name: /^bay/i }));
  expect(screen.getByText(/1 more from the bay/i)).toBeInTheDocument();
  expect(screen.queryByText('2 / 3')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Quests · 4 on the board' }));
  expect(screen.getByRole('list', { name: /cap'n ray's quests/i })).toBeInTheDocument();
  expect(screen.getByText('2 / 3')).toBeInTheDocument();
  // The board says what to do and what it pays, not just a title and a count.
  expect(screen.getByText(/land 3 fish in bay — any species, any size/i)).toBeInTheDocument();
  expect(screen.getByText(/opens the canyon on the map/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Close quests' }));
  await reachWaiting();
  await advance(4000);
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook!' }));
  stepReel.mockReturnValueOnce({ fishPos: 50, fishVel: 0, zonePos: 50, progress: 100, tension: 0 });
  await advance(80);
  expect(await screen.findByText(/quest complete/i)).toBeInTheDocument();
  expect(screen.getByText(/a new ground is on the map/i)).toBeInTheDocument();
});

test("Sal's bass can be turned in at the shop for the promised points", async () => {
  const claimQuestReward = jest.fn().mockResolvedValue({ error: null, points: 75, gameProfile: makeGameProfile({ tackle_points: 175, quests: { sals_wall: { progress: 1, done: true, claimed: true } } }) });
  useAuth.mockReturnValue(makeBaseAuth({ claimQuestReward, getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ quests: { sals_wall: { progress: 1, done: true, claimed: false } } })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Shop' }));
  expect(screen.getByText(/is that my bass/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /turn in · 75 pts/i }));
  expect(claimQuestReward).toHaveBeenCalledWith('sals_wall');
  expect(await screen.findByLabelText('175 tackle points')).toBeInTheDocument();
  expect(screen.getByText(/75 points, as promised/i)).toBeInTheDocument();
  expect(screen.getByText('Turned in')).toBeInTheDocument();
});

test('real Fish Year catches pay at the shop\'s counter, once', async () => {
  const listFishYearBounties = jest.fn().mockResolvedValue([{ id: 'fy-1', species: 'Pike', points: 15 }, { id: 'fy-2', species: 'Carp', points: 15 }]);
  const claimFishYearBounties = jest.fn().mockResolvedValue({ error: null, claimed: 2, points: 30, gameProfile: makeGameProfile({ tackle_points: 130, bounties_claimed: ['fy-1', 'fy-2'] }) });
  useAuth.mockReturnValue(makeBaseAuth({ listFishYearBounties, claimFishYearBounties }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Shop' }));
  expect(screen.getByText(/saw 2 real catches in your logbook/i)).toBeInTheDocument();
  expect(screen.getByText('2 to claim · 30 pts')).toBeInTheDocument();
  // ("Bounty" is Ray's weekly board; Sal's counter cashes in real catches.)
  expect(screen.getByRole('region', { name: 'Real catches' })).toHaveTextContent('REAL CATCHES');
  expect(screen.queryByText(/bounty board/i)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Cash them in' }));
  expect(claimFishYearBounties).toHaveBeenCalledTimes(1);
  expect(await screen.findByLabelText('130 tackle points')).toBeInTheDocument();
  expect(screen.getByText(/2 real fish on the books — 30 points/i)).toBeInTheDocument();
  expect(screen.getByText('Nothing new to claim')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cash them in' })).toBeDisabled();
});

test('the bell toggles sound and remembers it for this device', async () => {
  window.localStorage.removeItem('cast-and-catch-muted');
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  const bell = screen.getByRole('button', { name: 'Sound on' });
  expect(bell).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(bell);
  expect(screen.getByRole('button', { name: 'Sound off' })).toHaveAttribute('aria-pressed', 'false');
  expect(window.localStorage.getItem('cast-and-catch-muted')).toBe('1');
  await userEvent.click(screen.getByRole('button', { name: 'Sound off' }));
  expect(window.localStorage.getItem('cast-and-catch-muted')).toBe('0');
});

test('the whole round can be played by tapping and holding the stage itself', async () => {
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Cast a line' }));
  expect(screen.getByText(/tap to stop the cast/i)).toHaveClass('stage-callout');
  await userEvent.click(screen.getByRole('button', { name: 'Stop the cast' }));
  expect(screen.getByText(/waiting for a bite/i)).toBeInTheDocument();
  await advance(4000);
  expect(screen.getByText(/fish on/i)).toHaveClass('is-alert');
  await userEvent.click(screen.getByRole('button', { name: 'Set the hook now' }));
  const surface = screen.getByRole('button', { name: 'Hold to reel in' });
  fireEvent.pointerDown(surface);
  expect(document.querySelector('.scene-sprite')).toHaveClass('is-looping');
  fireEvent.pointerUp(surface);
  expect(document.querySelector('.scene-sprite')).not.toHaveClass('is-looping');
  // Nothing to tap once the round is over, or while an overlay is up.
  stepReel.mockReturnValueOnce({ fishPos: 50, fishVel: 0, zonePos: 50, progress: 10, tension: 9999 });
  await advance(80);
  expect(screen.getByText(/line snapped/i)).toBeInTheDocument();
  expect(document.querySelector('.scene-action')).toBeNull();
});

test('a worked lure shows on the stage with its gauge, and twitching from the stage counts', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(makeGameProfile({ owned_lures: ['jerkbait'] })) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: /^lures/i }));
  await userEvent.click(screen.getByRole('button', { name: /jerk bait/i }));
  await reachWaiting();
  expect(document.querySelector('.scene-lure')).toHaveAttribute('data-lure', 'jerkbait');
  expect(document.querySelector('.stage-gauge')).toHaveClass('is-jerkbait');
  twitchJerk.mockReturnValueOnce({ attraction: 100, hits: 5, misses: 0, lastTwitchOnBeat: true });
  await userEvent.click(screen.getByRole('button', { name: 'Twitch the lure' }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByText(/fish on/i)).toBeInTheDocument();
  expect(document.querySelector('.scene-hook-ring')).toBeInTheDocument();
});

test('the dock shows who else is on the water, puts same-ground anglers on the stage, and lets you travel to a friend', async () => {
  let sync;
  const update = jest.fn(); const leave = jest.fn();
  const joinDock = jest.fn((initial, onSync) => { sync = onSync; return { update, leave }; });
  useAuth.mockReturnValue(makeBaseAuth({ joinDock }));
  const { unmount } = render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  expect(joinDock).toHaveBeenCalledWith(expect.objectContaining({ name: 'Andre', biome: 'river', phase: 'ready' }), expect.any(Function));
  // Alone, the signpost says so and the roster behind it still shows you, so it's clear the dock is live.
  expect(screen.queryByRole('group', { name: /on the water now/i })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'On the water · just you' }));
  expect(screen.getByRole('group', { name: /on the water now/i })).toBeInTheDocument();
  expect(screen.getByLabelText(/you · river · nobody else out right now/i)).toBeInTheDocument();

  await act(async () => { sync([
    { userId: 'u2', name: 'Kevin', biome: 'river', phase: 'reeling', species: 'pike' },
    { userId: 'u3', name: 'Sam', biome: 'bay', phase: 'waiting' },
  ]); });
  expect(screen.getByRole('group', { name: /on the water now/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Kevin · fighting one · River' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'On the water · 2 others out' })).toHaveAttribute('aria-pressed', 'true');
  expect(document.querySelectorAll('.scene-sprite.is-crew').length).toBe(1);
  expect(screen.getByText('KEVIN')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Sam · waiting on a bite · Bay · travel there' }));
  expect(screen.getByText('Bay', { selector: '.hud-chip' })).toBeInTheDocument();
  expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ biome: 'bay', phase: 'ready' }));
  expect(document.querySelectorAll('.scene-sprite.is-crew').length).toBe(1);
  expect(screen.getByText('SAM')).toBeInTheDocument();

  // The stage isn't tappable until the trip finishes.
  await advance(2000);
  await userEvent.click(screen.getByRole('button', { name: 'Cast a line' }));
  expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ biome: 'bay', phase: 'casting' }));
  unmount();
  expect(leave).toHaveBeenCalledTimes(1);
});

test('the dock is joined once per visit, not again every time the provider re-renders', async () => {
  const leave = jest.fn();
  const joinDock = jest.fn(() => ({ update: jest.fn(), leave }));
  useAuth.mockReturnValue(makeBaseAuth({ joinDock }));
  const { rerender } = render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  expect(joinDock).toHaveBeenCalledTimes(1);
  // A token refresh or a focus change gives the provider a new joinDock function.
  const joinDockAgain = jest.fn(() => ({ update: jest.fn(), leave: jest.fn() }));
  useAuth.mockReturnValue(makeBaseAuth({ joinDock: joinDockAgain }));
  rerender(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  expect(joinDockAgain).not.toHaveBeenCalled();
  expect(leave).not.toHaveBeenCalled();
});

test('topping last week\'s derby pays the Golden Pennant: a banner, a HUD chip, the pennant on the rod, and a ribbon in the case', async () => {
  const claimDerbyWin = jest.fn().mockResolvedValue({ won: true, derby: { key: '2026-W24', species: 'walleye' }, sizeIn: 24.5, gameProfile: makeGameProfile({ derby_wins: ['2026-W24'] }) });
  useAuth.mockReturnValue(makeBaseAuth({ claimDerbyWin }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(claimDerbyWin).toHaveBeenCalledWith(NOON());
  expect(await screen.findByText(/you won last week's derby/i)).toBeInTheDocument();
  expect(screen.getByText(/biggest walleye in the club at 24\.5 in/i)).toBeInTheDocument();
  expect(screen.getByText(/pennant's yours till monday/i)).toBeInTheDocument();
  expect(screen.getByText('Champion', { selector: '.hud-chip' })).toBeInTheDocument();
  expect(document.querySelector('.scene-pennant')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  expect(screen.getByRole('region', { name: /derby wins/i })).toHaveTextContent('2026-W24');
  expect(screen.getByText(/you are the defending champion/i)).toBeInTheDocument();
});

test('no pennant for a week you did not win', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ claimDerbyWin: jest.fn().mockResolvedValue({ won: false }) }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(screen.queryByText(/you won last week's derby/i)).toBeNull();
  expect(screen.queryByText('Champion', { selector: '.hud-chip' })).toBeNull();
  expect(document.querySelector('.scene-pennant')).toBeNull();
});

test("Ray's board carries this week's three bounties, counts a finished one on the dock, and pays out with a stamp", async () => {
  const week = weeklyFor(NOON());
  const ground = week.bounties[0];
  const weekly = { key: week.key, progress: { ground: ground.goal.count }, claimed: [] };
  const profileData = makeGameProfile({ weekly, bounty_stamps: 2 });
  const claimWeeklyBounty = jest.fn().mockResolvedValue({ error: null, points: ground.points, gameProfile: { ...profileData, tackle_points: 100 + ground.points, bounty_stamps: 3, weekly: { ...weekly, claimed: ['ground'] } } });
  useAuth.mockReturnValue(makeBaseAuth({ getGameProfile: jest.fn().mockResolvedValue(profileData), claimWeeklyBounty }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Quests · 1 to turn in' }));
  expect(screen.getByRole('region', { name: /this week's bounties/i }).querySelectorAll('.quest-row.is-weekly').length).toBe(3);
  expect(screen.getByText(week.key, { exact: false })).toBeInTheDocument();
  expect(screen.getByText('2 bounty stamps in the case.')).toBeInTheDocument();
  // A bounty waiting to be turned in wears the gold ring; one already cashed, the mint.
  expect(document.querySelector('.quest-row[data-bounty="ground"]')).toHaveClass('is-claimable');
  expect(document.querySelector('.quest-row[data-bounty="ground"]')).not.toHaveClass('is-done');
  await userEvent.click(screen.getByRole('button', { name: `Turn in · ${ground.points} pts` }));
  expect(claimWeeklyBounty).toHaveBeenCalledWith('ground');
  expect(await screen.findByText('3 bounty stamps in the case.')).toBeInTheDocument();
  expect(document.querySelector('.quest-row[data-bounty="ground"] .quest-progress')).toHaveTextContent('Turned in');
  expect(document.querySelector('.quest-row[data-bounty="ground"]')).toHaveClass('is-done');
  expect(document.querySelector('.quest-row[data-bounty="ground"]')).not.toHaveClass('is-claimable');
  // Last week's progress is nobody's business this week.
  expect(document.querySelector('.quest-row[data-bounty="hours"] .quest-progress')).toHaveTextContent(`0 / ${week.bounties[2].goal.count}`);
});

test('the club records board names who holds each species, and marks yours', async () => {
  const listClubRecords = jest.fn().mockResolvedValue([
    { species: 'pike', sizeIn: 40, userId: 'user-1', anglerName: 'Andre', createdAt: '2026-06-01T00:00:00Z' },
    { species: 'bluegill', sizeIn: 9, userId: 'u2', anglerName: 'Kevin', createdAt: '2026-06-02T00:00:00Z' },
  ]);
  useAuth.mockReturnValue(makeBaseAuth({ profile: { id: 'user-1', display_name: 'Andre', avatar_url: '' }, listClubRecords }));
  render(<FishingGame clock={NOON} />);
  await act(async () => { await Promise.resolve(); });
  await userEvent.click(screen.getByRole('button', { name: 'Trophies' }));
  expect(await screen.findByText(/club records · you hold 1/i)).toBeInTheDocument();
  expect(document.querySelector('.club-record[data-species="pike"]')).toHaveClass('is-me');
  expect(document.querySelector('.club-record[data-species="bluegill"]')).toHaveTextContent('Kevin');
});
