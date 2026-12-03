import { act, renderHook, waitFor } from '@testing-library/react';
import { weeklyFor } from '../utils/gameWeekly';
import React from 'react';
import { AuthProvider, useAuth } from './AuthContext';

jest.mock('../lib/supabase');
// eslint-disable-next-line import/first
import { __mock } from '../lib/supabase';
// eslint-disable-next-line import/first
import { joinRefusal } from '../test-utils/supabaseMock';
import { WEATHER_COLUMNS, cleanWeather, weatherToRow } from '../utils/catchWeather';

// The real thing redraws a photo on a canvas or cuts its metadata out, and refuses a file
// that is neither; the stand-in files here ("bytes") aren't photos, so it is passed through.
// A plain function, not jest.fn: CRA resets mocks between tests. compressImage.test.js
// covers the real one.
jest.mock('../utils/compressImage', () => ({ __esModule: true, default: async (file) => file, readBytes: jest.requireActual('../utils/compressImage').readBytes }));

const fakeUser = { id: 'user-1', email: 'andre@example.com' };
const fakeProfileRow = { id: 'user-1', display_name: 'Andre', home_water: 'Raritan Bay', favorite_species: 'Striped Bass', bio: '', avatar_url: '' };

function wrapper({ children }) { return <AuthProvider>{children}</AuthProvider>; }

async function setupSignedIn() {
  __mock.reset();
  __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
  __mock.setResponse('personal_bests', { data: [], error: null });
  __mock.setResponse('custom_species', { data: [], error: null });
  __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
  const { result } = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  await waitFor(() => expect(result.current.user).toEqual(fakeUser));
  return result;
}

beforeEach(() => {
  __mock.reset();
});

test('loads the signed-in user and their profile on mount', async () => {
  const result = await setupSignedIn();
  expect(result.current.profile.display_name).toBe('Andre');
  expect(result.current.profile.home_water).toBe('Raritan Bay');
});

test('creates a profiles row automatically for a signed-in user who never saved Settings, so they still show up in the Anglers directory', async () => {
  __mock.setResponse('profiles', { data: null, error: null });
  __mock.setResponse('personal_bests', { data: [], error: null });
  __mock.setResponse('custom_species', { data: [], error: null });
  __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
  const { result } = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));

  // Local state falls back to a derived profile immediately...
  expect(result.current.profile.display_name).toBe('andre');
  // ...and that fallback gets persisted (an upsert, not just a read) rather than only
  // ever living in memory, so a fresh session later (or the Anglers directory, which
  // reads straight from public.profiles) will actually find this angler.
  await waitFor(() => expect(__mock.current.fromCalls.filter((table) => table === 'profiles').length).toBeGreaterThanOrEqual(2));
});

describe('membership (an account is not a member until the admin approves it)', () => {
  async function signedInAs(membershipResponse) {
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1' }], error: null });
    __mock.setResponse('custom_species', { data: [{ name: 'Sea Robin' }], error: null });
    __mock.setResponse('rpc:my_membership', membershipResponse);
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    return result;
  }

  test('an approved member is in, and their data loads', async () => {
    const result = await signedInAs({ data: { status: 'approved', is_admin: false }, error: null });
    expect(result.current.membershipStatus).toBe('approved');
    expect(result.current.isMember).toBe(true);
    expect(result.current.isAdmin).toBe(false);
    await waitFor(() => expect(result.current.personalBests).toEqual([{ id: 'pb-1' }]));
    await waitFor(() => expect(result.current.customSpecies).toEqual(['Sea Robin']));
  });

  test('someone waiting has a profile (the name the admin sees) and nothing else is asked for', async () => {
    const result = await signedInAs({ data: { status: 'pending', is_admin: false }, error: null });
    expect(result.current.membershipStatus).toBe('pending');
    expect(result.current.isMember).toBe(false);
    expect(result.current.shouldShowTour).toBe(false);
    expect(result.current.profile.display_name).toBe('Andre');
    expect(result.current.personalBests).toEqual([]);
    expect(__mock.current.fromCalls).not.toContain('personal_bests');
    expect(__mock.current.fromCalls).not.toContain('custom_species');
  });

  test('someone turned down is told so, and is never an admin whatever the answer claims', async () => {
    const result = await signedInAs({ data: { status: 'declined', is_admin: true }, error: null });
    expect(result.current.membershipStatus).toBe('declined');
    expect(result.current.isMember).toBe(false);
    expect(result.current.isAdmin).toBe(false);
  });

  test('if membership can\'t be asked, nobody is treated as a member', async () => {
    const result = await signedInAs({ data: null, error: { message: 'network' } });
    expect(result.current.membershipStatus).toBe('unknown');
    expect(result.current.isMember).toBe(false);
    const odd = await signedInAs({ data: { status: 'superuser', is_admin: true }, error: null });
    expect(odd.current.membershipStatus).toBe('unknown');
    expect(odd.current.isAdmin).toBe(false);
  });

  test('the admin is known from the database, not from an email address', async () => {
    const result = await signedInAs({ data: { status: 'approved', is_admin: true }, error: null });
    expect(result.current.isAdmin).toBe(true);
  });

  test('being approved while waiting lets them in without a reload', async () => {
    const result = await signedInAs({ data: { status: 'pending', is_admin: false }, error: null });
    __mock.setResponse('rpc:my_membership', { data: { status: 'approved', is_admin: false }, error: null });
    await act(async () => { await result.current.refreshMembership(); });
    expect(result.current.isMember).toBe(true);
    await waitFor(() => expect(result.current.personalBests).toEqual([{ id: 'pb-1' }]));
    await waitFor(() => expect(result.current.customSpecies).toEqual(['Sea Robin']));
  });

  test('the admin lists accounts and approves or removes through the database functions', async () => {
    const result = await signedInAs({ data: { status: 'approved', is_admin: true }, error: null });
    const accounts = [{ account_id: 'user-9', display_name: 'New', email: 'new@example.com', status: 'pending', is_admin: false }];
    __mock.setResponse('rpc:list_club_accounts', { data: accounts, error: null });
    await expect(result.current.listClubAccounts()).resolves.toEqual(accounts);
    __mock.setResponse('rpc:set_club_membership', { data: 'approved', error: null });
    await expect(result.current.setClubMembership('user-9', 'approved')).resolves.toEqual({ error: null });
    expect(__mock.current.rpc).toHaveBeenLastCalledWith('set_club_membership', { target: 'user-9', new_status: 'approved' });
  });

  test('a refusal from the database comes back as an error, not as success', async () => {
    const result = await signedInAs({ data: { status: 'approved', is_admin: false }, error: null });
    __mock.setResponse('rpc:list_club_accounts', { data: null, error: { message: 'Only the club admin can see the member list.' } });
    await act(async () => { await expect(result.current.listClubAccounts()).resolves.toEqual([]); });
    __mock.setResponse('rpc:set_club_membership', { data: null, error: { message: 'Only the club admin can change who is a member.' } });
    let outcome;
    await act(async () => { outcome = await result.current.setClubMembership('user-9', 'approved'); });
    expect(outcome.error.message).toMatch(/only the club admin/i);
  });
});

describe('the admin\'s photo clean-up', () => {
  const ascii = (text) => Array.from(text, (character) => character.charCodeAt(0));
  const segment = (marker, payload) => [0xff, marker, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff, ...payload];
  const picture = [...segment(0xdb, Array(65).fill(1)), ...segment(0xda, [1, 1, 0, 0, 63, 0]), 0x11, 0x22, 0xff, 0xd9];
  const withGps = new Uint8Array([0xff, 0xd8, ...segment(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0GPSLatitude 40.4461 N')), ...picture]);
  const clean = new Uint8Array([0xff, 0xd8, ...picture]);
  const readBack = (blob) => new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(new Uint8Array(reader.result)); reader.readAsArrayBuffer(blob); });

  test('lists every photo in the photo buckets, folders walked, and never asks for the license bucket', async () => {
    const result = await setupSignedIn();
    __mock.current.storageList.mockImplementation(async (bucket, prefix) => {
      if (bucket === 'fish-year-catches' && prefix === '') return { data: [{ name: 'user-2', id: null }], error: null };
      if (bucket === 'fish-year-catches' && prefix === 'user-2') return { data: [{ name: 'bass.jpg', id: 'f1', metadata: { size: 2048 } }], error: null };
      if (bucket === 'photos' && prefix === '') return { data: [{ name: 'old.jpg', id: 'f2', metadata: { size: 100 } }], error: null };
      return { data: [], error: null };
    });
    await expect(result.current.listStoredPhotos()).resolves.toEqual([
      { bucket: 'photos', path: 'old.jpg', size: 100 },
      { bucket: 'fish-year-catches', path: 'user-2/bass.jpg', size: 2048 },
    ]);
    expect(__mock.current.storageList.mock.calls.map(([bucket]) => bucket)).not.toContain('fishing-licenses');
  });

  test('a photo with location data is written back to the same path without it', async () => {
    const result = await setupSignedIn();
    __mock.current.storageDownload.mockResolvedValue({ data: new Blob([withGps], { type: 'image/jpeg' }), error: null });
    await expect(result.current.cleanStoredPhoto({ bucket: 'fish-year-catches', path: 'user-2/bass.jpg' })).resolves.toBe('cleaned');
    const [bucket, path, body, options] = __mock.current.storageUpdate.mock.calls[0];
    expect([bucket, path]).toEqual(['fish-year-catches', 'user-2/bass.jpg']);
    expect(options).toEqual({ contentType: 'image/jpeg', cacheControl: '3600' });
    expect(Array.from(await readBack(body))).toEqual(Array.from(clean));
  });

  test('a photo that is already clean is left alone', async () => {
    const result = await setupSignedIn();
    __mock.current.storageDownload.mockResolvedValue({ data: new Blob([clean], { type: 'image/jpeg' }), error: null });
    await expect(result.current.cleanStoredPhoto({ bucket: 'avatars', path: 'user-2/avatar.jpg' })).resolves.toBe('clean');
    expect(__mock.current.storageUpdate).not.toHaveBeenCalled();
  });

  test('something that isn\'t a photo it knows is skipped, and a failed read or write is reported as failed', async () => {
    const result = await setupSignedIn();
    __mock.current.storageDownload.mockResolvedValue({ data: new Blob(['%PDF-1.4 not a photo']), error: null });
    await expect(result.current.cleanStoredPhoto({ bucket: 'photos', path: 'x.pdf' })).resolves.toBe('unreadable');
    __mock.current.storageDownload.mockResolvedValue({ data: null, error: { message: 'denied' } });
    await expect(result.current.cleanStoredPhoto({ bucket: 'photos', path: 'a.jpg' })).resolves.toBe('failed');
    __mock.current.storageDownload.mockResolvedValue({ data: new Blob([withGps]), error: null });
    __mock.current.storageUpdate.mockResolvedValue({ error: { message: 'new row violates row-level security policy' } });
    await expect(result.current.cleanStoredPhoto({ bucket: 'photos', path: 'a.jpg' })).resolves.toBe('failed');
  });
});

describe('getClubStats', () => {
  async function signedOut() {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    return result;
  }

  test('reads the totals from club_stats() while signed out, without touching profiles', async () => {
    __mock.setResponse('rpc:club_stats', { data: { anglers: 14, fish: 37, year: 2026 }, error: null });
    const result = await signedOut();
    await expect(result.current.getClubStats()).resolves.toEqual({ anglers: 14, fish: 37, year: 2026 });
    expect(__mock.current.rpc).toHaveBeenCalledWith('club_stats');
    expect(__mock.current.fromCalls).not.toContain('profiles');
  });

  test('gives null rather than a number when the call fails', async () => {
    __mock.setResponse('rpc:club_stats', { data: null, error: { message: 'permission denied' } });
    const result = await signedOut();
    await expect(result.current.getClubStats()).resolves.toBeNull();
  });
});

describe('signIn / signUp / signOut', () => {
  test('signIn calls Supabase with the given credentials', async () => {
    __mock.setResponse('profiles', { data: null, error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: null } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    __mock.current.auth.signInWithPassword.mockResolvedValue({ error: null, data: { user: fakeUser } });
    await result.current.signIn('andre@example.com', 'hunter2');
    expect(__mock.current.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'andre@example.com', password: 'hunter2' });
  });

  test('signUp sends a confirmation notice when no session comes back (email confirmation required)', async () => {
    __mock.setResponse('profiles', { data: null, error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: null } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    __mock.current.auth.signUp.mockResolvedValue({ error: null, data: { session: null } });
    await result.current.signUp('new@example.com', 'tight-lines-42', 'New Angler');
    expect(__mock.current.auth.signUp).toHaveBeenCalledWith(expect.objectContaining({
      email: 'new@example.com',
      password: 'tight-lines-42',
      options: expect.objectContaining({ data: { display_name: 'New Angler' } }),
    }));
    await waitFor(() => expect(result.current.notice).toMatch(/confirmation email sent/i));
  });

  test('signOut calls Supabase and clears the local user', async () => {
    const result = await setupSignedIn();
    await result.current.signOut();
    expect(__mock.current.auth.signOut).toHaveBeenCalled();
    await waitFor(() => expect(result.current.user).toBeNull());
  });
});

describe('updateProfile', () => {
  test('upserts the profile and registers a new favorite species', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { data: null, error: null });
    __mock.setResponse('custom_species', { data: null, error: null });

    await result.current.updateProfile({ ...result.current.profile, favorite_species: 'Wahoo' });

    expect(__mock.current.from).toHaveBeenCalledWith('profiles');
    await waitFor(() => expect(result.current.customSpecies).toContain('Wahoo'));
  });

  test('does not register a species that is already on the canonical list', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { data: null, error: null });
    const customSpeciesCallsBefore = __mock.current.fromCalls.filter((table) => table === 'custom_species').length;

    await result.current.updateProfile({ ...result.current.profile, favorite_species: 'Northern Pike' });

    const customSpeciesCallsAfter = __mock.current.fromCalls.filter((table) => table === 'custom_species').length;
    expect(customSpeciesCallsAfter).toBe(customSpeciesCallsBefore);
  });

  test('sets a notice and does not register a species when the upsert fails', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { data: null, error: new Error('db is down') });

    await result.current.updateProfile({ ...result.current.profile, favorite_species: 'Wahoo' });

    await waitFor(() => expect(result.current.notice).toBe('db is down'));
    expect(result.current.customSpecies).not.toContain('Wahoo');
  });
});

describe('uploadAvatar', () => {
  test('uploads to the user-scoped path and saves the resulting URL on the profile', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { data: null, error: null });
    const file = new File(['bytes'], 'me.png', { type: 'image/png' });

    const response = await result.current.uploadAvatar(file);

    expect(__mock.current.storage.from).toHaveBeenCalledWith('avatars');
    expect(__mock.current.storageUpload).toHaveBeenCalledWith('user-1/avatar.png', file, expect.objectContaining({ upsert: true }));
    expect(response.avatarUrl).toMatch(/^https:\/\/example\.com\/photo\.jpg/);
  });

  // One account may keep only so many files and add only so many a day (migration 0047).
  // Storage says "no" to an upload over that as a bare policy error.
  const refusal = { message: 'new row violates row-level security policy' };
  const room = (extra) => ({ data: { files: 12, bytes: 4000000, today: 3, file_limit: 3000, byte_limit: 524288000, day_limit: 60, room: true, why: null, ...extra }, error: null });

  test('an upload that fails for an ordinary reason says what storage said', async () => {
    const result = await setupSignedIn();
    __mock.current.storageUpload.mockResolvedValue({ error: { message: 'The object exceeded the maximum allowed size' } });
    __mock.setResponse('rpc:storage_room', room());
    const response = await act(async () => result.current.uploadAvatar(new File(['bytes'], 'me.png', { type: 'image/png' })));
    expect(response.error.message).toBe('The object exceeded the maximum allowed size');
    expect(result.current.notice).toBe('The object exceeded the maximum allowed size');
    // And when the database can't be asked about room either, the same.
    __mock.setResponse('rpc:storage_room', { data: null, error: { message: 'offline' } });
    const again = await act(async () => result.current.uploadAvatar(new File(['bytes'], 'me.png', { type: 'image/png' })));
    expect(again.error.message).toBe('The object exceeded the maximum allowed size');
  });

  test('an upload refused because the account is full says so, and what to do', async () => {
    const result = await setupSignedIn();
    __mock.current.storageUpload.mockResolvedValue({ error: refusal });
    __mock.setResponse('rpc:storage_room', room({ files: 3000, room: false, why: 'full' }));
    const response = await act(async () => result.current.uploadAvatar(new File(['bytes'], 'me.png', { type: 'image/png' })));
    expect(response.error.message).toBe('Your file space is full (3,000 files or 500 MB). Delete catches or photos you no longer need, then try again.');
    expect(result.current.notice).toBe(response.error.message);
    expect(__mock.current.rpc).toHaveBeenCalledWith('storage_room');
  });

  test('an upload refused because of today\'s limit says to try tomorrow, wherever the file was going', async () => {
    const result = await setupSignedIn();
    __mock.current.storageUpload.mockResolvedValue({ error: refusal });
    __mock.setResponse('rpc:storage_room', room({ today: 60, room: false, why: 'today' }));
    const wanted = 'That\'s 60 files added today, the most one account can add in a day. Try again tomorrow.';
    const photo = () => new File(['bytes'], 'fish.jpg', { type: 'image/jpeg' });
    const avatar = await act(async () => result.current.uploadAvatar(photo()));
    expect(avatar.error.message).toBe(wanted);
    const best = await act(async () => result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '38 in', caughtAt: '2026-06-12', file: photo() }));
    expect(best.error.message).toBe(wanted);
    const license = await act(async () => result.current.uploadFishingLicense({ state: 'New Jersey', licenseNumber: 'NJ-1', expiresAt: '2027-01-01', file: photo() }));
    expect(license.error.message).toBe(wanted);
    // Nothing was written for a catch whose photo didn't go up.
    expect(__mock.current.fromCalls).not.toContain('fishing_licenses');
  });
});

describe('uploadPersonalBest', () => {
  test('inserts a new personal best when none exists for that species yet', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('personal_bests', { data: { id: 'pb-new', species: 'Striped Bass' }, error: null });

    const response = await result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '38 in', caughtAt: '2026-06-12' });

    expect(response.error).toBeNull();
    await waitFor(() => expect(result.current.personalBests.some((best) => best.id === 'pb-new')).toBe(true));
  });

  test('updates the existing personal best instead of creating a duplicate for the same species', async () => {
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', species: 'Striped Bass', size_label: '30 in' }], error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.personalBests).toHaveLength(1));

    __mock.setResponse('personal_bests', { data: { id: 'pb-1', species: 'Striped Bass', size_label: '40 in' }, error: null });
    await result.current.uploadPersonalBest({ species: 'striped bass', sizeLabel: '40 in', caughtAt: '2026-07-01' });

    await waitFor(() => expect(result.current.personalBests[0].size_label).toBe('40 in'));
    expect(result.current.personalBests).toHaveLength(1);
  });

  test('registers a brand-new species exactly once', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('personal_bests', { data: { id: 'pb-new', species: 'Wahoo' }, error: null });
    __mock.setResponse('custom_species', { data: null, error: null });

    await result.current.uploadPersonalBest({ species: 'Wahoo', sizeLabel: '20 lb' });
    await waitFor(() => expect(result.current.customSpecies).toContain('Wahoo'));

    const upsertCallsAfterFirst = __mock.current.fromCalls.filter((table) => table === 'custom_species').length;
    await result.current.uploadPersonalBest({ species: 'Wahoo', sizeLabel: '22 lb' });
    const upsertCallsAfterSecond = __mock.current.fromCalls.filter((table) => table === 'custom_species').length;
    expect(upsertCallsAfterSecond).toBe(upsertCallsAfterFirst);
  });
});

describe('deletePersonalBest', () => {
  test('removes the best from local state on success', async () => {
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', species: 'Striped Bass' }], error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.personalBests).toHaveLength(1));

    __mock.setResponse('personal_bests', { error: null });
    await result.current.deletePersonalBest('pb-1');
    await waitFor(() => expect(result.current.personalBests).toHaveLength(0));
  });

  test('keeps local state and sets a notice on failure', async () => {
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', species: 'Striped Bass' }], error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.personalBests).toHaveLength(1));

    __mock.setResponse('personal_bests', { error: new Error('nope') });
    await result.current.deletePersonalBest('pb-1');
    expect(result.current.personalBests).toHaveLength(1);
    await waitFor(() => expect(result.current.notice).toBe('nope'));
  });
});

describe('listAnglers', () => {
  test('groups personal bests under the matching angler profile', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { data: [fakeProfileRow, { id: 'user-2', display_name: 'Kevin' }], error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', user_id: 'user-1', species: 'Striped Bass' }, { id: 'pb-2', user_id: 'user-2', species: 'Steelhead' }], error: null });

    const roster = await result.current.listAnglers();

    expect(roster).toHaveLength(2);
    expect(roster.find((entry) => entry.profile.id === 'user-1').personalBests).toHaveLength(1);
    expect(roster.find((entry) => entry.profile.id === 'user-2').personalBests[0].species).toBe('Steelhead');
  });
});

describe('logFishYearCatch / deleteFishYearCatch', () => {
  test('inserts a catch snapshotting the angler name and avatar', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);
    __mock.setResponse('custom_species', { data: null, error: null });

    const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Striped Bass', caughtAt: '2026-06-12' });

    expect(response.error).toBeNull();
    expect(response.catchEntry).toEqual({ id: 'fy-1' });
  });

  test('saves a common name or a typo under the species it means, and never adds it to the custom list', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-3' }, error: null }]);
    __mock.setResponse('custom_species', { data: null, error: null });
    const customSpeciesCallsBefore = __mock.current.fromCalls.filter((table) => table === 'custom_species').length;

    await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'stripers', caughtAt: '2026-06-12' });

    const insertCall = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('fish_year_catches')];
    expect(insertCall.value.insert).toHaveBeenCalledWith(expect.objectContaining({ species: 'Striped Bass' }));
    expect(__mock.current.fromCalls.filter((table) => table === 'custom_species')).toHaveLength(customSpeciesCallsBefore);
  });

  test('blocks logging the same species on the same day twice', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catches', { data: { id: 'fy-existing' }, error: null });

    const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Striped Bass', caughtAt: '2026-06-12' });

    expect(response.error.message).toMatch(/already logged a striped bass on 2026-06-12/i);
    expect(__mock.current.storageUpload).not.toHaveBeenCalled();
  });

  test('checks for a duplicate scoped to the current angler, year, date, and species before inserting', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-2' }, error: null }]);

    const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Carp', caughtAt: '2026-06-12' });

    expect(response.error).toBeNull();
    const duplicateCheckIndex = __mock.current.fromCalls.indexOf('fish_year_catches');
    const builder = __mock.current.from.mock.results[duplicateCheckIndex].value;
    expect(builder.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(builder.eq).toHaveBeenCalledWith('year', 2026);
    expect(builder.eq).toHaveBeenCalledWith('caught_at', '2026-06-12');
    expect(builder.ilike).toHaveBeenCalledWith('species', 'Carp');
  });

  test('deleteFishYearCatch reports an error from Supabase', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catches', { error: new Error('db is down') });

    const response = await result.current.deleteFishYearCatch('fy-1');
    expect(response.error.message).toBe('db is down');
  });
});

// One press of "Make it official" writes a row to every place the fish counts, each carrying
// the same fish_id (migration 0053), so the fish can be found again and taken off all of them.
describe('one fish, the places it counts', () => {
  const FISH = '0b9f4c1e-4e0f-4b0a-9a51-2f6f1c7d1a11';
  const lastWriteTo = (table, method = 'insert') => {
    const calls = __mock.current.from.mock.results.filter((entry, index) => __mock.current.fromCalls[index] === table && entry.value[method].mock.calls.length);
    return calls[calls.length - 1].value[method].mock.calls[0][0];
  };

  test('each writer puts the fish\'s id on its row', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('custom_species', { data: null, error: null });
    __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);
    await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Striped Bass', caughtAt: '2026-06-12', fishId: FISH });
    expect(lastWriteTo('fish_year_catches')).toMatchObject({ user_id: 'user-1', species: 'Striped Bass', fish_id: FISH });

    __mock.setResponse('personal_bests', { data: { id: 'pb-new', species: 'Striped Bass' }, error: null });
    const best = await result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '38 in', caughtAt: '2026-06-12', fishId: FISH });
    expect(lastWriteTo('personal_bests')).toMatchObject({ species: 'Striped Bass', fish_id: FISH });
    expect(best.replaced).toBe(false);

    __mock.setResponse('tournament_entries', { data: { id: 'e-1' }, error: null });
    await result.current.submitTournamentEntry({ tournamentId: 't1', species: 'Striped Bass', size: 38, caughtAt: '2026-06-12', fishId: FISH });
    expect(lastWriteTo('tournament_entries')).toMatchObject({ tournament_id: 't1', fish_id: FISH });

    __mock.setResponse('trip_catches', { data: { id: 'c-1' }, error: null });
    await result.current.logTripCatch({ tripId: 'trip-1', species: 'Striped Bass', lengthIn: 38, caughtAt: '2026-06-12', fishId: FISH });
    expect(lastWriteTo('trip_catches')).toMatchObject({ trip_id: 'trip-1', fish_id: FISH });
  });

  test('a catch logged without one (nothing does, but nothing must depend on it) writes no fish_id at all', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('custom_species', { data: null, error: null });
    __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);
    await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Striped Bass', caughtAt: '2026-06-12' });
    expect(lastWriteTo('fish_year_catches')).not.toHaveProperty('fish_id');
  });

  test('a best written over an older one takes the new fish\'s id, and says it replaced something', async () => {
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', species: 'Striped Bass', size_label: '30 in', fish_id: 'an-older-fish' }], error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.personalBests).toHaveLength(1));
    __mock.setResponse('personal_bests', { data: { id: 'pb-1', species: 'Striped Bass', size_label: '40 in', fish_id: FISH }, error: null });
    const response = await result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '40 in', caughtAt: '2026-07-01', fishId: FISH });
    expect(lastWriteTo('personal_bests', 'update')).toMatchObject({ size_label: '40 in', fish_id: FISH });
    expect(response.replaced).toBe(true);
  });

  test('listFishPlaces finds the caller\'s own rows for a fish, and names the tournament and the trip', async () => {
    const result = await setupSignedIn();
    const before = __mock.current.fromCalls.length;
    __mock.setResponse('fish_year_catches', { data: [{ id: 'fy-1', year: 2026 }], error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1' }], error: null });
    __mock.setResponse('tournament_entries', { data: [{ id: 'e-1', tournament_id: 't1' }], error: null });
    __mock.setResponse('trip_catches', { data: [{ id: 'c-1', trip_id: 'trip-1' }], error: null });
    __mock.setResponse('tournaments', { data: [{ id: 't1', name: 'Fall Classic' }], error: null });
    __mock.setResponse('trips', { data: [{ id: 'trip-1', name: 'Montauk run' }], error: null });

    expect(await result.current.listFishPlaces(FISH)).toEqual([
      { kind: 'fishYear', id: 'fy-1', label: 'Fish Year 2026' },
      { kind: 'personalBest', id: 'pb-1', label: 'Personal bests' },
      { kind: 'tournament', id: 'e-1', label: 'Fall Classic' },
      { kind: 'trip', id: 'c-1', label: 'Montauk run' },
    ]);
    // The id is whatever a browser wrote: every one of the four reads asks for the caller's own rows only.
    const reads = __mock.current.from.mock.results.slice(before).filter((entry, index) => ['fish_year_catches', 'personal_bests', 'tournament_entries', 'trip_catches'].includes(__mock.current.fromCalls[before + index]));
    expect(reads).toHaveLength(4);
    reads.forEach((entry) => {
      expect(entry.value.eq).toHaveBeenCalledWith('fish_id', FISH);
      expect(entry.value.eq).toHaveBeenCalledWith('user_id', 'user-1');
    });
  });

  test('a fish with no id is in no other place, and nothing is asked', async () => {
    const result = await setupSignedIn();
    const before = __mock.current.fromCalls.length;
    expect(await result.current.listFishPlaces(null)).toEqual([]);
    expect(__mock.current.fromCalls.length).toBe(before);
  });

  test('removeFishPlace deletes from the board the place is on', async () => {
    const result = await setupSignedIn();
    for (const [kind, table] of [['fishYear', 'fish_year_catches'], ['personalBest', 'personal_bests'], ['tournament', 'tournament_entries'], ['trip', 'trip_catches']]) {
      __mock.setResponse(table, { data: [], error: null });
      const before = __mock.current.fromCalls.length;
      // eslint-disable-next-line no-await-in-loop
      const response = await result.current.removeFishPlace({ kind, id: 'row-1' });
      expect(response.error).toBeNull();
      const builder = __mock.current.from.mock.results[before + __mock.current.fromCalls.slice(before).indexOf(table)].value;
      expect(builder.delete).toHaveBeenCalled();
      expect(builder.eq).toHaveBeenCalledWith('id', 'row-1');
    }
    expect((await result.current.removeFishPlace({ kind: 'elsewhere', id: 'row-1' })).error).toBeTruthy();
  });
});

describe('addComment / deleteComment', () => {
  test('addComment stamps the current display name as the author', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('personal_best_comments', { data: { id: 'c-1', author_name: 'Andre', body: 'Nice!' }, error: null });
    __mock.setResponse('notifications', { error: null });

    const response = await result.current.addComment('pb-1', 'Nice!', 'user-2');
    expect(response.comment.author_name).toBe('Andre');
  });

  test('deleteComment reports success', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('personal_best_comments', { error: null });
    await expect(result.current.deleteComment('c-1')).resolves.toEqual({ error: null });
  });

  test('notifies the personal best owner, snapshotting the comment body as a preview', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('personal_best_comments', { data: { id: 'c-1', author_name: 'Andre', body: 'Nice!' }, error: null });
    __mock.setResponse('notifications', { error: null });

    await result.current.addComment('pb-1', 'Nice!', 'user-2');

    expect(__mock.current.from).toHaveBeenCalledWith('notifications');
    const notificationCallIndex = __mock.current.fromCalls.indexOf('notifications');
    const builder = __mock.current.from.mock.results[notificationCallIndex].value;
    expect(builder.insert).toHaveBeenCalledWith(expect.objectContaining({
      recipient_id: 'user-2', actor_id: 'user-1', actor_name: 'Andre', type: 'comment', target_type: 'personal_best', target_id: 'pb-1', preview: 'Nice!', comment_id: 'c-1',
    }));
  });

  test('does not notify when commenting on your own personal best', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('personal_best_comments', { data: { id: 'c-1', author_name: 'Andre', body: 'Nice!' }, error: null });
    const notificationCallsBefore = __mock.current.fromCalls.filter((table) => table === 'notifications').length;

    await result.current.addComment('pb-1', 'Nice!', 'user-1');

    const notificationCallsAfter = __mock.current.fromCalls.filter((table) => table === 'notifications').length;
    expect(notificationCallsAfter).toBe(notificationCallsBefore);
  });
});

describe('Fish Year catch comments', () => {
  test('addFishYearComment stamps the author and notifies the catch owner', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catch_comments', { data: { id: 'fc-1', author_name: 'Andre', body: 'Great fish!' }, error: null });
    __mock.setResponse('notifications', { error: null });

    const response = await result.current.addFishYearComment('fy-1', 'Great fish!', 'user-2');

    expect(response.comment.author_name).toBe('Andre');
    expect(__mock.current.from).toHaveBeenCalledWith('notifications');
    const notificationCallIndex = __mock.current.fromCalls.indexOf('notifications');
    const builder = __mock.current.from.mock.results[notificationCallIndex].value;
    expect(builder.insert).toHaveBeenCalledWith(expect.objectContaining({ comment_id: 'fc-1' }));
  });

  test('deleteFishYearComment reports success', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catch_comments', { error: null });
    await expect(result.current.deleteFishYearComment('fc-1')).resolves.toEqual({ error: null });
  });
});

describe('likes', () => {
  test('listLikes reads from the table matching the target type', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('personal_best_likes', { data: [{ user_id: 'user-2' }], error: null });

    const likes = await result.current.listLikes('personal_best', 'pb-1');

    expect(__mock.current.from).toHaveBeenCalledWith('personal_best_likes');
    expect(likes).toEqual([{ user_id: 'user-2' }]);
  });

  test('likeTarget inserts a like and notifies the owner', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catch_likes', { error: null });
    __mock.setResponse('notifications', { error: null });

    const response = await result.current.likeTarget('fish_year_catch', 'fy-1', 'user-2');

    expect(response.error).toBeNull();
    expect(__mock.current.from).toHaveBeenCalledWith('fish_year_catch_likes');
    expect(__mock.current.from).toHaveBeenCalledWith('notifications');
    const notificationCallIndex = __mock.current.fromCalls.indexOf('notifications');
    const builder = __mock.current.from.mock.results[notificationCallIndex].value;
    expect(builder.insert).toHaveBeenCalledWith(expect.objectContaining({ comment_id: null }));
  });

  test('likeTarget does not notify when you like your own post', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('personal_best_likes', { error: null });
    const notificationCallsBefore = __mock.current.fromCalls.filter((table) => table === 'notifications').length;

    await result.current.likeTarget('personal_best', 'pb-1', 'user-1');

    const notificationCallsAfter = __mock.current.fromCalls.filter((table) => table === 'notifications').length;
    expect(notificationCallsAfter).toBe(notificationCallsBefore);
  });

  test('unlikeTarget deletes from the matching likes table', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('personal_best_likes', { error: null });

    const response = await result.current.unlikeTarget('personal_best', 'pb-1');

    expect(response.error).toBeNull();
    expect(__mock.current.from).toHaveBeenCalledWith('personal_best_likes');
  });
});

describe('notifications', () => {
  test('listNotifications reads the current user\'s notifications', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('notifications', { data: [{ id: 'n-1', recipient_id: 'user-1' }], error: null });

    const list = await result.current.listNotifications();

    expect(__mock.current.from).toHaveBeenCalledWith('notifications');
    expect(list).toEqual([{ id: 'n-1', recipient_id: 'user-1' }]);
  });

  test('markNotificationRead reports success', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('notifications', { error: null });
    await expect(result.current.markNotificationRead('n-1')).resolves.toEqual({ error: null });
  });

  test('markAllNotificationsRead reports success', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('notifications', { error: null });
    await expect(result.current.markAllNotificationsRead()).resolves.toEqual({ error: null });
  });
});

describe('feature tour', () => {
  beforeEach(() => { window.localStorage.clear(); });

  test('flags the tour for an angler whose profile has never completed it', async () => {
    const result = await setupSignedIn();
    expect(result.current.shouldShowTour).toBe(true);
  });

  test('does not flag the tour once the profile records a completion', async () => {
    __mock.setResponse('profiles', { data: { ...fakeProfileRow, tour_completed_at: '2026-01-02T00:00:00Z' }, error: null });
    __mock.setResponse('personal_bests', { data: [], error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.shouldShowTour).toBe(false);
  });

  test('completeTour persists to the profile so a second device does not replay it', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { error: null });

    await result.current.completeTour();

    expect(__mock.current.from).toHaveBeenCalledWith('profiles');
    await waitFor(() => expect(result.current.shouldShowTour).toBe(false));
  });

  test('a later profile refetch racing the completeTour() write does not revive the tour', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { error: null });
    await result.current.completeTour();
    await waitFor(() => expect(result.current.shouldShowTour).toBe(false));

    // A background auth event (e.g. a token refresh) triggers another profile fetch, which
    // reads the row before the completeTour() write above has actually landed — still null.
    __mock.setResponse('profiles', { data: { ...fakeProfileRow, tour_completed_at: null }, error: null });
    const authCallback = __mock.current.auth.onAuthStateChange.mock.calls[0][0];
    await act(async () => { await authCallback('TOKEN_REFRESHED', { user: fakeUser }); });

    expect(result.current.shouldShowTour).toBe(false);
  });
});

describe('subscribeToActivity', () => {
  test('pushes a Fish Year catch insert straight through, using its own snapshotted name/avatar', async () => {
    const result = await setupSignedIn();
    const onInsert = jest.fn();
    result.current.subscribeToActivity(onInsert);

    await act(async () => { await __mock.current.emitPostgresChange('fish_year_catches', {
      id: 'fy-9', user_id: 'user-2', angler_name: 'Kevin', angler_avatar_url: 'kevin.jpg',
      species: 'Pike', photo_url: '', caught_at: '2026-05-01', created_at: '2026-05-01T12:00:00Z', month: 'May',
    }); });

    expect(onInsert).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'fish_year_catch', id: 'fy-9', anglerName: 'Kevin', avatarUrl: 'kevin.jpg', species: 'Pike', href: '/fish-year?catch=fy-9',
    }));
  });

  test('looks up the poster\'s profile for a personal best insert, which doesn\'t snapshot one', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { data: { display_name: 'Priya', avatar_url: 'priya.jpg' }, error: null });
    const onInsert = jest.fn();
    result.current.subscribeToActivity(onInsert);

    await act(async () => { await __mock.current.emitPostgresChange('personal_bests', {
      id: 'pb-9', user_id: 'user-5', species: 'Tuna', size_label: '40 in', photo_url: '', caught_at: '2026-05-02', created_at: '2026-05-02T12:00:00Z',
    }); });

    expect(onInsert).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'personal_best', id: 'pb-9', anglerName: 'Priya', avatarUrl: 'priya.jpg', sizeLabel: '40 in', href: '/anglers?best=pb-9',
    }));
  });

  test('looks up the parent tournament\'s name and unit for a tournament entry insert', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('tournaments', { data: { id: 't-1', name: 'Summer Fluke Classic', unit: 'in' }, error: null });
    const onInsert = jest.fn();
    result.current.subscribeToActivity(onInsert);

    await act(async () => { await __mock.current.emitPostgresChange('tournament_entries', {
      id: 'te-9', tournament_id: 't-1', user_id: 'user-4', angler_name: 'Andres', angler_avatar_url: '',
      species: 'Fluke', size: 21, photo_url: '', caught_at: '2026-05-03', created_at: '2026-05-03T12:00:00Z',
    }); });

    expect(onInsert).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'tournament_entry', id: 'te-9', tournamentName: 'Summer Fluke Classic', unit: 'in', size: 21, href: '/tournaments/t-1?entry=te-9',
    }));
  });

  test('unsubscribing removes the underlying Realtime channel', async () => {
    const result = await setupSignedIn();
    const unsubscribe = result.current.subscribeToActivity(jest.fn());
    unsubscribe();
    expect(__mock.current.removeChannel).toHaveBeenCalled();
  });
});

describe('submitBugReport', () => {
  test('stamps the current display name and page path onto the report', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('bug_reports', { data: { id: 'br-1', angler_name: 'Andre', body: 'The like button does nothing.' }, error: null });

    const response = await result.current.submitBugReport({ body: 'The like button does nothing.' });

    expect(response.report.angler_name).toBe('Andre');
    expect(__mock.current.from).toHaveBeenCalledWith('bug_reports');
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.indexOf('bug_reports')];
    expect(call.value.insert).toHaveBeenCalledWith(expect.objectContaining({
      user_id: 'user-1', angler_name: 'Andre', body: 'The like button does nothing.',
    }));
  });

  test('surfaces a Supabase error instead of throwing', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('bug_reports', { data: null, error: { message: 'insert failed' } });

    const response = await result.current.submitBugReport({ body: 'Broken thing' });

    expect(response.error.message).toBe('insert failed');
  });
});

describe('Cast & Catch world', () => {
  // Errors come back as { error: Error }; this Jest doesn't match Error objects with objectContaining.
  const expectError = async (promise, pattern) => { const response = await promise; expect(response.error?.message).toMatch(pattern); };
  const builderFor = (table) => {
    const index = __mock.current.from.mock.calls.map(([name]) => name).lastIndexOf(table);
    return __mock.current.from.mock.results[index].value;
  };

  test('logGameCatch stores the size and ground, then rolls the catch into records and quests in one profile write', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_catches', { data: { id: 'gc-1', species: 'largemouth', size_in: 17.5 }, error: null });
    __mock.setResponse('game_profiles', [
      { data: { user_id: 'user-1', tackle_points: 10, records: { largemouth: { size_in: 12 } }, quests: {} }, error: null },
      { data: { user_id: 'user-1', tackle_points: 16, records: { largemouth: { size_in: 17.5 } }, quests: { sals_wall: { progress: 1, done: true, claimed: false } } }, error: null },
    ]);
    const response = await result.current.logGameCatch({ species: 'largemouth', rarity: 'common', sizeLabel: '17.5 in', pointsEarned: 6, sizeIn: 17.5, biome: 'swamp' });
    expect(builderFor('game_catches').insert).toHaveBeenCalledWith(expect.objectContaining({ species: 'largemouth', size_in: 17.5, biome: 'swamp', angler_name: 'Andre' }));
    expect(builderFor('game_profiles').update).toHaveBeenCalledWith(expect.objectContaining({
      tackle_points: 16,
      records: { largemouth: expect.objectContaining({ size_in: 17.5, catch_id: 'gc-1' }) },
      quests: { sals_wall: { progress: 1, done: true, claimed: false } },
    }));
    expect(response.isRecord).toBe(true);
    expect(response.completedQuests).toEqual(['sals_wall']);
  });

  test('listMyTrophies reads the record catch of each species by id, and hangs a record whose row is missing off the record itself', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_catches', { data: [
      { id: 'gc-2', species: 'walleye', rarity: 'uncommon', size_in: 22, size_label: '22.0 in', points_earned: 12, created_at: '2026-06-02T00:00:00Z' },
      { id: 'gc-1', species: 'largemouth', rarity: 'common', size_in: 17.5, size_label: '17.5 in', points_earned: 6, created_at: '2026-06-01T00:00:00Z' },
    ], error: null });
    const trophies = await result.current.listMyTrophies({
      largemouth: { size_in: 17.5, catch_id: 'gc-1', at: '2026-06-01T00:00:00Z' },
      walleye: { size_in: 22, catch_id: 'gc-2', at: '2026-06-02T00:00:00Z' },
      shark: { size_in: 61, catch_id: null, at: '2026-06-03T00:00:00Z' },
    });
    expect(builderFor('game_catches').in).toHaveBeenCalledWith('id', ['gc-1', 'gc-2']);
    expect(builderFor('game_catches').eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(trophies.map((row) => row.id)).toEqual(['record-shark', 'gc-2', 'gc-1']);
    expect(trophies[0]).toEqual(expect.objectContaining({ species: 'shark', rarity: 'legendary', size_label: '61.0 in', points_earned: null }));
  });

  test('listMyTrophies makes no query when there are no records yet', async () => {
    const result = await setupSignedIn();
    __mock.current.from.mockClear();
    expect(await result.current.listMyTrophies({})).toEqual([]);
    expect(__mock.current.from).not.toHaveBeenCalledWith('game_catches');
  });

  test('claimQuestReward pays once and refuses an unfinished or already-claimed quest', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 10, quests: { sals_wall: { progress: 1, done: true, claimed: false } } }, error: null });
    const paid = await result.current.claimQuestReward('sals_wall');
    expect(paid.points).toBe(75);
    expect(builderFor('game_profiles').update).toHaveBeenCalledWith(expect.objectContaining({ tackle_points: 85, quests: { sals_wall: { progress: 1, done: true, claimed: true } } }));

    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 85, quests: { sals_wall: { progress: 1, done: true, claimed: true } } }, error: null });
    await expectError(result.current.claimQuestReward('sals_wall'), 'Already turned in.');
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 85, quests: {} }, error: null });
    await expectError(result.current.claimQuestReward('sals_wall'), /not finished/);
    await expectError(result.current.claimQuestReward('rays_proving'), /nothing to turn in/i);
  });

  test('charterBoat charges what the ground costs', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 100 }, error: null });
    await result.current.charterBoat('canyon');
    expect(builderFor('game_profiles').update).toHaveBeenCalledWith(expect.objectContaining({ tackle_points: 20 }));
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 60 }, error: null });
    await expectError(result.current.charterBoat('canyon'), /not enough tackle points/i);
  });

  test('the fly rod is bought once and flies need it first', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 150, owned_lures: [], fly_rod: false }, error: null });
    await expectError(result.current.purchaseLure('dryfly'), /need the fly rod/i);
    await result.current.purchaseFlyRod();
    expect(builderFor('game_profiles').update).toHaveBeenCalledWith(expect.objectContaining({ fly_rod: true, tackle_points: 30 }));
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 30, owned_lures: [], fly_rod: true }, error: null });
    await expectError(result.current.purchaseFlyRod(), /already own/i);
    await expectError(result.current.purchaseLure('dryfly'), /not enough tackle points/i);
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 60, owned_lures: [], fly_rod: true }, error: null });
    await result.current.purchaseLure('dryfly');
    expect(builderFor('game_profiles').update).toHaveBeenCalledWith(expect.objectContaining({ owned_lures: ['dryfly'], tackle_points: 20 }));
  });

  test('a catch advances the weekly board in the same profile write, and a finished bounty pays points and a stamp', async () => {
    const result = await setupSignedIn();
    const week = weeklyFor();
    const ground = week.bounties[0];
    __mock.setResponse('game_catches', { data: { id: 'gc-1', species: 'bluegill', size_in: 8 }, error: null });
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 0, records: {}, quests: {}, weekly: { key: week.key, progress: { ground: ground.goal.count - 1 }, claimed: [] } }, error: null });
    const logged = await result.current.logGameCatch({ species: 'bluegill', rarity: 'common', sizeLabel: '8 in', pointsEarned: 5, sizeIn: 8, biome: ground.goal.biome, period: 'day' });
    expect(logged.completedWeekly).toContain('ground');
    expect(builderFor('game_profiles').update).toHaveBeenLastCalledWith(expect.objectContaining({ weekly: expect.objectContaining({ key: week.key, progress: expect.objectContaining({ ground: ground.goal.count }) }) }));
    await expectError(result.current.claimWeeklyBounty('nothing'), /not on this week's board/i);
    await expectError(result.current.claimWeeklyBounty('hours'), /not finished/i);
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 10, bounty_stamps: 4, weekly: { key: week.key, progress: { ground: ground.goal.count }, claimed: [] } }, error: null });
    const paid = await result.current.claimWeeklyBounty('ground');
    expect(paid.points).toBe(ground.points);
    expect(builderFor('game_profiles').update).toHaveBeenLastCalledWith(expect.objectContaining({ tackle_points: 10 + ground.points, bounty_stamps: 5, weekly: expect.objectContaining({ claimed: ['ground'] }) }));
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 10, weekly: { key: week.key, progress: { ground: ground.goal.count }, claimed: ['ground'] } }, error: null });
    await expectError(result.current.claimWeeklyBounty('ground'), /already turned in/i);
    // The club records board reads the biggest rows and keeps one per species.
    __mock.setResponse('game_catches', { data: [{ id: 'x', species: 'pike', size_in: 40, angler_name: 'Kevin', user_id: 'u2', created_at: '2026-06-01T00:00:00Z' }, { id: 'y', species: 'pike', size_in: 30, angler_name: 'Sal', user_id: 'u3', created_at: '2026-06-02T00:00:00Z' }], error: null });
    const board = await result.current.listClubRecords();
    expect(board).toEqual([expect.objectContaining({ species: 'pike', sizeIn: 40, anglerName: 'Kevin' })]);
  });

  test('a maxed track is rebuilt back to level 1 for a permanent bonus, and the club is one purchase', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 3000, rod_level: 3, line_level: 5, rebuilds: {} }, error: null });
    await expectError(result.current.rebuildTrack('rod'), /max it out first/i);
    await expectError(result.current.rebuildTrack('nothing'), /unknown upgrade/i);
    const rebuilt = await result.current.rebuildTrack('line');
    expect(rebuilt.rebuilds).toBe(1);
    expect(builderFor('game_profiles').update).toHaveBeenLastCalledWith(expect.objectContaining({ line_level: 1, rebuilds: { line: 1 }, tackle_points: 1500 }));
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 100, line_level: 5, rebuilds: { line: 5 } }, error: null });
    await expectError(result.current.rebuildTrack('line'), /as far as it goes/i);
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 100, line_level: 5, rebuilds: { line: 1 } }, error: null });
    await expectError(result.current.rebuildTrack('line'), /not enough tackle points/i);
    await expectError(result.current.joinCharterClub(), /not enough tackle points/i);
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 1300, charter_member: false, records: {} }, error: null });
    await result.current.joinCharterClub();
    expect(builderFor('game_profiles').update).toHaveBeenLastCalledWith(expect.objectContaining({ charter_member: true, tackle_points: 100 }));
    // A member charters for nothing, and nothing is written for it.
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 10, charter_member: true, records: {} }, error: null });
    const trip = await result.current.charterBoat('baja');
    expect(trip.error).toBeNull();
    expect(trip.free).toBe(true);
    await expectError(result.current.joinCharterClub(), /already a member/i);
  });

  test('a tagged fish takes the tag of the last member to catch that species, and flotsam goes on the shelf once', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_catches', { data: [{ id: 'gc-9', user_id: 'user-2', angler_name: 'Kevin', created_at: '2026-09-01T12:00:00Z' }], error: null });
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 0, records: {}, quests: {}, tags: [] }, error: null });
    const tagged = await result.current.logGameCatch({ species: 'pike', rarity: 'uncommon', sizeLabel: '30 in', pointsEarned: 12, sizeIn: 30, biome: 'river', tagged: true });
    expect(tagged.tag).toEqual(expect.objectContaining({ species: 'pike', from: 'Kevin', from_id: 'user-2', catch_id: 'gc-9' }));
    expect(builderFor('game_profiles').update).toHaveBeenLastCalledWith(expect.objectContaining({ tags: [expect.objectContaining({ from: 'Kevin' })] }));
    // No roll, no tag — and nobody else's catch means no tag however the roll went.
    const plain = await result.current.logGameCatch({ species: 'pike', rarity: 'uncommon', sizeLabel: '30 in', pointsEarned: 12, sizeIn: 30, biome: 'river' });
    expect(plain.tag).toBeNull();
    __mock.setResponse('game_catches', { data: [], error: null });
    const lonely = await result.current.logGameCatch({ species: 'pike', rarity: 'uncommon', sizeLabel: '30 in', pointsEarned: 12, sizeIn: 30, biome: 'river', tagged: true });
    expect(lonely.tag).toBeNull();

    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', junk_found: ['stick'] }, error: null });
    await expectError(result.current.logJunk('pike'), /not flotsam/i);
    const again = await result.current.logJunk('stick');
    expect(again.isNew).toBe(false);
    const boot = await result.current.logJunk('boot');
    expect(boot.isNew).toBe(true);
    expect(builderFor('game_profiles').update).toHaveBeenLastCalledWith(expect.objectContaining({ junk_found: ['stick', 'boot'] }));
  });

  test('apparel is bought once with points and the look only keeps what is owned', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 100, wardrobe: [], look: {} }, error: null });
    await expectError(result.current.purchaseApparel('cap_green'), /already own/i);
    await expectError(result.current.purchaseApparel('hat_cowboy'), /not enough tackle points/i);
    await expectError(result.current.purchaseApparel('nothing'), /unknown item/i);
    await result.current.purchaseApparel('cap_red');
    expect(builderFor('game_profiles').update).toHaveBeenCalledWith(expect.objectContaining({ wardrobe: ['cap_red'], tackle_points: 60 }));
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 60, wardrobe: ['cap_red'], look: {} }, error: null });
    await expectError(result.current.purchaseApparel('cap_red'), /already own/i);
    // rod_gold is not owned, so it falls back to the free rod; `beard` is a field the old sheet
    // had and this one does not, and it is read past rather than saved.
    const saved = await result.current.saveLook({ skin: 'deep', hat: 'cap_red', rod: 'rod_gold', beard: 'goatee' });
    expect(saved.look).toEqual({ skin: 'deep', hair: 'brown', hat: 'cap_red', shirt: 'shirt_grey', vest: 'vest_olive', rod: 'rod_graphite', boots: 'boots_green', waders: 'waders_khaki', pet: 'pet_none', decor: 'decor_none' });
    expect(builderFor('game_profiles').update).toHaveBeenLastCalledWith(expect.objectContaining({ look: saved.look }));
  });

  test('listDerbyLeaders ranks the week\'s catches one row per angler with avatars from profiles', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_catches', { data: [
      { id: 'a', user_id: 'user-2', angler_name: 'Kevin', size_in: '24.0', created_at: '2026-06-15T10:00:00Z' },
      { id: 'b', user_id: 'user-1', angler_name: 'Andre', size_in: '26.5', created_at: '2026-06-15T11:00:00Z' },
      { id: 'c', user_id: 'user-1', angler_name: 'Andre', size_in: '20.0', created_at: '2026-06-15T12:00:00Z' },
    ], error: null });
    __mock.setResponse('profiles', { data: [{ id: 'user-1', display_name: 'Andre', avatar_url: 'andre.jpg' }, { id: 'user-2', display_name: 'Kevin', avatar_url: '' }], error: null });
    const leaders = await result.current.listDerbyLeaders({ species: 'stripedbass', since: '2026-06-15T00:00:00.000Z' });
    expect(builderFor('game_catches').eq).toHaveBeenCalledWith('species', 'stripedbass');
    expect(builderFor('game_catches').gte).toHaveBeenCalledWith('created_at', '2026-06-15T00:00:00.000Z');
    expect(leaders.map((row) => [row.anglerName, row.sizeIn, row.avatarUrl])).toEqual([['Andre', 26.5, 'andre.jpg'], ['Kevin', 24, '']]);
  });

  test('Fish Year bounties are listed unclaimed and paid once each', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catches', { data: [{ id: 'fy-1', species: 'Pike', month: 'May', year: 2026 }, { id: 'fy-2', species: 'Carp', month: 'June', year: 2026 }], error: null });
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 10, bounties_claimed: ['fy-1'] }, error: null });
    const unclaimed = await result.current.listFishYearBounties();
    expect(unclaimed).toEqual([{ id: 'fy-2', species: 'Carp', month: 'June', year: 2026, points: 15 }]);
    const paid = await result.current.claimFishYearBounties();
    expect(paid.claimed).toBe(1);
    expect(paid.points).toBe(15);
    expect(builderFor('game_profiles').update).toHaveBeenCalledWith(expect.objectContaining({ tackle_points: 25, bounties_claimed: ['fy-1', 'fy-2'] }));

    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', tackle_points: 25, bounties_claimed: ['fy-1', 'fy-2'] }, error: null });
    await expectError(result.current.claimFishYearBounties(), /nothing new to claim/i);
  });

  test('legendary game catches join the activity feed, by fetch and by Realtime, with a readable species name', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catches', { data: [], error: null });
    __mock.setResponse('tournament_entries', { data: [], error: null });
    __mock.setResponse('tournaments', { data: [], error: null });
    __mock.setResponse('profiles', { data: [{ id: 'user-2', display_name: 'Kevin', avatar_url: 'kevin.jpg' }], error: null });
    __mock.setResponse('game_catches', { data: [{ id: 'gc-7', user_id: 'user-2', angler_name: 'Kevin', species: 'shark', rarity: 'legendary', size_in: '88.0', size_label: '88.0 in', created_at: '2026-06-15T12:00:00Z' }], error: null });
    const feed = await result.current.listRecentActivity();
    expect(builderFor('game_catches').eq).toHaveBeenCalledWith('rarity', 'legendary');
    expect(feed).toEqual([expect.objectContaining({ kind: 'game_catch', id: 'gc-7', anglerName: 'Kevin', avatarUrl: 'kevin.jpg', species: 'Shark', sizeLabel: '88.0 in', href: '/fishing-game' })]);

    const onInsert = jest.fn();
    result.current.subscribeToActivity(onInsert);
    __mock.setResponse('profiles', { data: { display_name: 'Kevin', avatar_url: 'kevin.jpg' }, error: null });
    await act(async () => { await __mock.current.emitPostgresChange('game_catches', { id: 'gc-8', user_id: 'user-2', angler_name: 'Kevin', species: 'bluegill', rarity: 'common', size_in: '7.0', created_at: '2026-06-15T13:00:00Z' }); });
    expect(onInsert).not.toHaveBeenCalled();
    await act(async () => { await __mock.current.emitPostgresChange('game_catches', { id: 'gc-9', user_id: 'user-2', angler_name: 'Kevin', species: 'swordfish', rarity: 'legendary', size_in: '120.0', created_at: '2026-06-15T14:00:00Z' }); });
    expect(onInsert).toHaveBeenCalledWith(expect.objectContaining({ kind: 'game_catch', id: 'gc-9', species: 'Swordfish', sizeLabel: '120.0 in', avatarUrl: 'kevin.jpg' }));
  });
});

describe('the dock (presence)', () => {
  test('joinDock announces what you are doing but never who you are, names the others from the roster, and leaves cleanly', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { data: [
      { id: 'user-1', display_name: 'Andre', avatar_url: '' },
      { id: 'user-2', display_name: 'Kevin', avatar_url: 'https://example.com/kevin.jpg' },
    ], error: null });
    const onSync = jest.fn();
    const dock = result.current.joinDock({ name: 'Andre', avatarUrl: 'https://example.com/andre.jpg', biome: 'river', phase: 'ready' }, onSync);
    const chan = __mock.current.channels[__mock.current.channels.length - 1];
    expect(chan.name).toBe('cast-and-catch-dock');
    // A members-only channel: who may join is the database's call (migration 0045).
    expect(chan.options).toEqual({ config: { presence: { key: 'user-1' }, private: true } });
    await waitFor(() => expect(chan.track).toHaveBeenCalled());
    // The join is judged on the account's token, which the socket is handed first.
    expect(__mock.current.realtime.setAuth.mock.invocationCallOrder[0]).toBeLessThan(chan.subscribe.mock.invocationCallOrder[0]);
    // Open channels may still be accepted by the project, so no name or photo goes out anyway.
    expect(chan.track).toHaveBeenCalledWith({ biome: 'river', phase: 'ready', at: expect.any(Number) });

    await act(async () => { await __mock.current.emitPresenceSync({
      'user-1': [{ biome: 'river', phase: 'ready' }],
      // A name sent on the channel is ignored: it could be anyone's claim.
      'user-2': [{ biome: 'bay', phase: 'waiting' }, { name: 'Somebody Else', avatarUrl: 'https://evil.example/x.png', biome: 'bay', phase: 'reeling' }],
      // Not a member of the club (no profile this account can read): never shown.
      'stranger': [{ name: 'Admin', biome: 'bay', phase: 'ready' }],
    }); });
    expect(onSync).toHaveBeenLastCalledWith([{ userId: 'user-2', name: 'Kevin', avatarUrl: 'https://example.com/kevin.jpg', biome: 'bay', phase: 'reeling' }]);

    dock.update({ name: 'Andre', biome: 'bay', phase: 'casting' });
    expect(chan.track).toHaveBeenLastCalledWith({ biome: 'bay', phase: 'casting', at: expect.any(Number) });
    dock.leave();
    expect(__mock.current.removeChannel).toHaveBeenCalledWith(chan);
  });

  test('what the angler does before the dock has been joined is held, not sent early, and announced once it has', async () => {
    const result = await setupSignedIn();
    // The token takes a moment; the join waits for it, and the game is already casting.
    let handToken;
    __mock.current.realtime.setAuth.mockImplementation(() => new Promise((resolve) => { handToken = resolve; }));
    const dock = result.current.joinDock({ biome: 'river', phase: 'ready' }, jest.fn());
    const chan = __mock.current.channels[__mock.current.channels.length - 1];
    // The real client throws on a push before the join has gone out (the mock does too).
    expect(() => dock.update({ biome: 'river', phase: 'casting' })).not.toThrow();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    dock.update({ biome: 'river', phase: 'waiting' });
    expect(chan.subscribe).not.toHaveBeenCalled();
    expect(chan.track).not.toHaveBeenCalled();

    await act(async () => { handToken(); });
    await waitFor(() => expect(chan.track).toHaveBeenCalledTimes(1));
    expect(chan.track).toHaveBeenCalledWith({ biome: 'river', phase: 'waiting', at: expect.any(Number) });
    // From here on updates go straight out.
    dock.update({ biome: 'river', phase: 'reeling' });
    expect(chan.track).toHaveBeenLastCalledWith({ biome: 'river', phase: 'reeling', at: expect.any(Number) });
    dock.leave();
  });

  test('an announcement the socket can\'t carry is not an unhandled error', async () => {
    const result = await setupSignedIn();
    const dock = result.current.joinDock({ biome: 'river', phase: 'ready' }, jest.fn());
    const chan = __mock.current.channels[__mock.current.channels.length - 1];
    await waitFor(() => expect(chan.track).toHaveBeenCalledTimes(1));
    chan.track.mockImplementation(() => Promise.reject(new Error('timed out')));
    expect(() => dock.update({ biome: 'bay', phase: 'casting' })).not.toThrow();
    chan.track.mockImplementation(() => { throw new Error('socket gone'); });
    expect(() => dock.update({ biome: 'bay', phase: 'waiting' })).not.toThrow();
    await act(async () => { await Promise.resolve(); });
    dock.leave();
  });

  test('an id nobody owns cannot make the dock re-read the roster forever', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { data: [{ id: 'user-1', display_name: 'Andre', avatar_url: '' }], error: null });
    result.current.joinDock({ biome: 'river', phase: 'ready' }, jest.fn());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const before = __mock.current.fromCalls.filter((table) => table === 'profiles').length;
    for (let round = 0; round < 10; round += 1) {
      // eslint-disable-next-line no-await-in-loop
      await act(async () => { await __mock.current.emitPresenceSync({ ghost: [{ biome: 'bay', phase: 'ready' }] }); await Promise.resolve(); });
    }
    expect(__mock.current.fromCalls.filter((table) => table === 'profiles').length - before).toBeLessThanOrEqual(3);
  });

  test('rejoining straight after leaving waits for the old channel to go and subscribes a fresh one', async () => {
    const result = await setupSignedIn();
    const first = result.current.joinDock({ name: 'Andre', biome: 'river', phase: 'ready' }, jest.fn());
    const oldChan = __mock.current.channels[__mock.current.channels.length - 1];
    await act(async () => { await Promise.resolve(); });
    first.leave();
    // A leave is asynchronous in the real client; the topic is still registered here.
    oldChan.removed = false;
    const onSync = jest.fn();
    const second = result.current.joinDock({ name: 'Andre', biome: 'bay', phase: 'ready' }, onSync);
    second.update({ name: 'Andre', biome: 'bay', phase: 'casting' });
    expect(__mock.current.removeChannel).toHaveBeenLastCalledWith(oldChan);
    await waitFor(() => expect(__mock.current.channels[__mock.current.channels.length - 1]).not.toBe(oldChan));
    const newChan = __mock.current.channels[__mock.current.channels.length - 1];
    await waitFor(() => expect(newChan.track).toHaveBeenCalled());
    expect(newChan.subscribe).toHaveBeenCalledTimes(1);
    // The payload queued before the channel existed is what gets announced.
    expect(newChan.track).toHaveBeenCalledWith(expect.objectContaining({ biome: 'bay', phase: 'casting' }));
    expect(oldChan.subscribe).toHaveBeenCalledTimes(1);
  });

  test('where the members-only rules are missing, the dock falls back to an open channel and still says nothing personal', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { data: [{ id: 'user-1', display_name: 'Andre', avatar_url: '' }, { id: 'user-2', display_name: 'Kevin', avatar_url: '' }], error: null });
    __mock.current.setJoinAnswer(({ isPrivate }) => (isPrivate
      ? ['CHANNEL_ERROR', joinRefusal('Unauthorized: You do not have permissions to read from this Channel topic: cast-and-catch-dock')]
      : 'SUBSCRIBED'));
    const onSync = jest.fn();
    const dock = result.current.joinDock({ name: 'Andre', avatarUrl: 'https://example.com/andre.jpg', biome: 'river', phase: 'ready' }, onSync);
    const refused = __mock.current.channels[__mock.current.channels.length - 1];
    await waitFor(() => expect(__mock.current.channels[__mock.current.channels.length - 1]).not.toBe(refused));
    const open = __mock.current.channels[__mock.current.channels.length - 1];
    expect(__mock.current.removeChannel).toHaveBeenCalledWith(refused);
    expect(refused.track).not.toHaveBeenCalled();
    expect(open.name).toBe('cast-and-catch-dock');
    expect(open.options).toEqual({ config: { presence: { key: 'user-1' } } });
    await waitFor(() => expect(open.track).toHaveBeenCalledWith({ biome: 'river', phase: 'ready', at: expect.any(Number) }));

    // The roster and the updates follow the channel that is actually open.
    await act(async () => { await __mock.current.emitPresenceSync({ 'user-2': [{ name: 'Somebody Else', biome: 'bay', phase: 'reeling' }] }); });
    expect(onSync).toHaveBeenLastCalledWith([{ userId: 'user-2', name: 'Kevin', avatarUrl: '', biome: 'bay', phase: 'reeling' }]);
    dock.update({ name: 'Andre', biome: 'bay', phase: 'casting' });
    expect(open.track).toHaveBeenLastCalledWith({ biome: 'bay', phase: 'casting', at: expect.any(Number) });
    dock.leave();
    expect(__mock.current.removeChannel).toHaveBeenLastCalledWith(open);
  });
});

describe('backups', () => {
  test('getBackupStatus tidies what the database answers, and is null when it can\'t be asked', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('rpc:backup_status', { data: { key: { fingerprint: 'ab'.repeat(32), created_at: '2026-11-25T10:00:00Z' }, last_run: { finished_at: '2026-11-26T08:23:40Z', fingerprint: 'ab'.repeat(32), bytes: 7054, rows: 112, tables: 35 }, runs_30d: 2 }, error: null });
    await expect(result.current.getBackupStatus()).resolves.toEqual({
      key: { fingerprint: 'ab'.repeat(32), createdAt: '2026-11-25T10:00:00Z' },
      lastRun: { finishedAt: '2026-11-26T08:23:40Z', fingerprint: 'ab'.repeat(32), bytes: 7054, rows: 112, tables: 35 },
      runs30d: 2,
    });
    __mock.setResponse('rpc:backup_status', { data: { key: null, last_run: null, runs_30d: 0 }, error: null });
    await expect(result.current.getBackupStatus()).resolves.toEqual({ key: null, lastRun: null, runs30d: 0 });
    // Anyone but the admin is refused by the database; the page is told "couldn't check".
    __mock.setResponse('rpc:backup_status', { data: null, error: { message: 'Only the club admin can see the backups.' } });
    await expect(result.current.getBackupStatus()).resolves.toBeNull();
  });

  test('saveBackupKey sends the public half and hands back the fingerprint the database worked out', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('rpc:set_backup_key', { data: 'cd'.repeat(32), error: null });
    const pem = '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n';
    await expect(result.current.saveBackupKey(pem)).resolves.toEqual({ error: null, fingerprint: 'cd'.repeat(32) });
    expect(__mock.current.rpc).toHaveBeenCalledWith('set_backup_key', { new_public_key: pem });

    __mock.setResponse('rpc:set_backup_key', { data: null, error: { message: 'That is not a public key.' } });
    const refused = await act(async () => result.current.saveBackupKey('nonsense'));
    expect(refused.error.message).toBe('That is not a public key.');
    expect(result.current.notice).toBe('That is not a public key.');
  });
});

describe('live channels', () => {
  const NOT_ALLOWED = 'Unauthorized: You do not have permissions to read from this Channel topic: club-channel-check';
  const PRIVATE_ONLY = 'PrivateOnly: This project only allows private channels';
  afterEach(() => { window.localStorage.removeItem('fishyfriends:live-channels'); });

  test('the activity feed joins members-only too, and signed out it isn\'t opened at all', async () => {
    const result = await setupSignedIn();
    const before = __mock.current.channels.length;
    const unsubscribe = result.current.subscribeToActivity(jest.fn());
    const chan = __mock.current.channels[__mock.current.channels.length - 1];
    expect(__mock.current.channels.length).toBe(before + 1);
    expect(chan.name).toBe('home-activity-feed');
    expect(chan.options).toEqual({ config: { private: true } });
    await waitFor(() => expect(chan.subscribe).toHaveBeenCalledTimes(1));
    unsubscribe();
    expect(__mock.current.removeChannel).toHaveBeenCalledWith(chan);

    // Signed out there is no feed, no dock and nothing to check.
    __mock.reset();
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: null } });
    const { result: signedOut } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(signedOut.current.loading).toBe(false));
    signedOut.current.subscribeToActivity(jest.fn())();
    signedOut.current.joinDock({ biome: 'river' }, jest.fn()).leave();
    await expect(signedOut.current.checkLiveChannels()).resolves.toEqual({ verdict: 'unknown', membersOnly: null, open: null });
    expect(__mock.current.channels).toHaveLength(0);
  });

  test('checkLiveChannels reports where the project stands and remembers it for Home', async () => {
    const result = await setupSignedIn();
    // Members-only works; open channels are still accepted.
    const first = await result.current.checkLiveChannels();
    expect(first.verdict).toBe('open');
    expect(first.membersOnly).toEqual({ outcome: 'joined', reason: '' });
    expect(first.open).toEqual({ outcome: 'joined', reason: '' });
    const asked = __mock.current.channels.slice(-2);
    expect(asked.map((chan) => [chan.name, Boolean(chan.options.config.private)])).toEqual([['club-channel-check', true], ['club-open-channel-check', false]]);
    expect(asked.every((chan) => chan.removed)).toBe(true);

    // Home asks without insisting on a fresh answer: nothing is joined for it.
    const made = __mock.current.channels.length;
    await expect(result.current.checkLiveChannels({ fresh: false })).resolves.toEqual({ verdict: 'open', membersOnly: null, open: null });
    expect(__mock.current.channels.length).toBe(made);

    // The owner turns open channels off: the admin page asks again and is told so.
    __mock.current.setJoinAnswer(({ isPrivate }) => (isPrivate ? 'SUBSCRIBED' : ['CHANNEL_ERROR', joinRefusal(PRIVATE_ONLY)]));
    const second = await result.current.checkLiveChannels();
    expect(second.verdict).toBe('closed');
    expect(second.open).toEqual({ outcome: 'refused', reason: PRIVATE_ONLY });
    await expect(result.current.checkLiveChannels({ fresh: false })).resolves.toEqual(expect.objectContaining({ verdict: 'closed' }));
  });

  test('checkLiveChannels says when members-only channels are refused, in the server\'s words', async () => {
    const result = await setupSignedIn();
    __mock.current.setJoinAnswer(({ isPrivate }) => (isPrivate ? ['CHANNEL_ERROR', joinRefusal(NOT_ALLOWED)] : 'SUBSCRIBED'));
    const answer = await result.current.checkLiveChannels();
    expect(answer.verdict).toBe('not-ready');
    expect(answer.membersOnly).toEqual({ outcome: 'refused', reason: NOT_ALLOWED });
  });
});

describe('the derby prize', () => {
  const builderFor = (table) => {
    const index = __mock.current.from.mock.calls.map(([name]) => name).lastIndexOf(table);
    return __mock.current.from.mock.results[index].value;
  };
  const wednesday = new Date('2026-09-09T12:00:00Z');

  test('claimDerbyWin pays the pennant to whoever topped last week\'s final board, once', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', derby_wins: [] }, error: null });
    __mock.setResponse('profiles', { data: [], error: null });
    __mock.setResponse('game_catches', { data: [
      { id: 'a', user_id: 'user-2', angler_name: 'Kevin', size_in: '20.0', created_at: '2026-09-02T10:00:00Z' },
      { id: 'b', user_id: 'user-1', angler_name: 'Andre', size_in: '26.5', created_at: '2026-09-03T10:00:00Z' },
    ], error: null });
    const outcome = await result.current.claimDerbyWin(wednesday);
    expect(outcome.won).toBe(true);
    expect(outcome.derby.key).toBe('2026-W36');
    expect(outcome.sizeIn).toBe(26.5);
    expect(builderFor('game_catches').gte).toHaveBeenCalledWith('created_at', '2026-08-31T00:00:00.000Z');
    expect(builderFor('game_catches').lt).toHaveBeenCalledWith('created_at', '2026-09-07T00:00:00.000Z');
    expect(builderFor('game_profiles').update).toHaveBeenCalledWith(expect.objectContaining({ derby_wins: ['2026-W36'] }));

    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', derby_wins: ['2026-W36'] }, error: null });
    await expect(result.current.claimDerbyWin(wednesday)).resolves.toEqual(expect.objectContaining({ won: false, alreadyClaimed: true }));
  });

  test('claimDerbyWin gives nothing to the runner-up or on an empty week', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('game_profiles', { data: { user_id: 'user-1', derby_wins: [] }, error: null });
    __mock.setResponse('profiles', { data: [], error: null });
    __mock.setResponse('game_catches', { data: [
      { id: 'a', user_id: 'user-2', angler_name: 'Kevin', size_in: '30.0', created_at: '2026-09-02T10:00:00Z' },
      { id: 'b', user_id: 'user-1', angler_name: 'Andre', size_in: '26.5', created_at: '2026-09-03T10:00:00Z' },
    ], error: null });
    const lost = await result.current.claimDerbyWin(wednesday);
    expect(lost.won).toBe(false);
    expect(lost.winner.anglerName).toBe('Kevin');
    expect(builderFor('game_profiles').update).not.toHaveBeenCalled();
    __mock.setResponse('game_catches', { data: [], error: null });
    await expect(result.current.claimDerbyWin(wednesday)).resolves.toEqual(expect.objectContaining({ won: false, winner: null }));
  });
});

describe('listBugReports', () => {
  test('returns the reports Supabase provides', async () => {
    const result = await setupSignedIn();
    const rows = [{ id: 'br-1', angler_name: 'Andre', body: 'Broken thing' }];
    __mock.setResponse('bug_reports', { data: rows, error: null });

    const reports = await result.current.listBugReports();

    expect(reports).toEqual(rows);
    expect(__mock.current.from).toHaveBeenCalledWith('bug_reports');
  });

  test('falls back to an empty list on a Supabase error', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('bug_reports', { data: null, error: { message: 'select failed' } });

    const reports = await result.current.listBugReports();

    expect(reports).toEqual([]);
  });
});

describe('fishing licenses', () => {
  test('listFishingLicenses attaches a signed URL to any license with a stored photo', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', {
      data: [{ id: 'lic-1', user_id: 'user-1', state: 'New Jersey', expires_at: '2026-12-31', photo_path: 'user-1/1.jpg' }],
      error: null,
    });

    const licenses = await result.current.listFishingLicenses();

    expect(licenses[0].photo_url).toBe('https://example.com/signed-photo.jpg');
    expect(__mock.current.storageCreateSignedUrl).toHaveBeenCalledWith('user-1/1.jpg', 3600);
  });

  test('listFishingLicenses skips signing when a license has no photo', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', {
      data: [{ id: 'lic-1', user_id: 'user-1', state: 'New Jersey', expires_at: '2026-12-31', photo_path: '' }],
      error: null,
    });

    const licenses = await result.current.listFishingLicenses();

    expect(licenses[0].photo_url).toBe('');
    expect(__mock.current.storageCreateSignedUrl).not.toHaveBeenCalled();
  });

  test('listFishingLicenses falls back to an empty list on a Supabase error', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', { data: null, error: { message: 'select failed' } });

    const licenses = await result.current.listFishingLicenses();

    expect(licenses).toEqual([]);
  });

  test('uploadFishingLicense inserts a license row without uploading anything when no photo is given', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', { data: { id: 'lic-new', state: 'New Jersey', expires_at: '2026-12-31', photo_path: '' }, error: null });

    const response = await result.current.uploadFishingLicense({ state: 'New Jersey', licenseNumber: 'ABC123', issuedAt: '2026-01-01', expiresAt: '2026-12-31' });

    expect(response.error).toBeNull();
    expect(__mock.current.storageUpload).not.toHaveBeenCalled();
    expect(__mock.current.from).toHaveBeenCalledWith('fishing_licenses');
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('fishing_licenses')];
    expect(call.value.insert).toHaveBeenCalledWith(expect.objectContaining({
      user_id: 'user-1', state: 'New Jersey', license_number: 'ABC123', issued_at: '2026-01-01', expires_at: '2026-12-31', photo_path: '',
    }));
  });

  test('uploadFishingLicense uploads a photo to a user-scoped path and returns a signed URL', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', { data: { id: 'lic-new', state: 'New Jersey', expires_at: '2026-12-31', photo_path: 'user-1/123-license.png' }, error: null });
    const file = new File(['bytes'], 'license.png', { type: 'image/png' });

    const response = await result.current.uploadFishingLicense({ state: 'New Jersey', expiresAt: '2026-12-31', file });

    expect(response.error).toBeNull();
    expect(__mock.current.storageUpload).toHaveBeenCalledWith(expect.stringMatching(/^user-1\//), expect.anything(), expect.objectContaining({ upsert: true }));
    expect(response.license.photo_url).toBe('https://example.com/signed-photo.jpg');
  });

  test('uploadFishingLicense uploads a scanned PDF without running it through image compression', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', { data: { id: 'lic-new', state: 'New Jersey', expires_at: '2026-12-31', photo_path: 'user-1/123-license.pdf' }, error: null });
    const file = new File(['%PDF-1.4'], 'license.pdf', { type: 'application/pdf' });

    const response = await result.current.uploadFishingLicense({ state: 'New Jersey', expiresAt: '2026-12-31', file });

    expect(response.error).toBeNull();
    expect(__mock.current.storageUpload).toHaveBeenCalledWith(
      expect.stringMatching(/^user-1\/.*\.pdf$/),
      file,
      expect.objectContaining({ contentType: 'application/pdf' }),
    );
  });

  test('uploadFishingLicense surfaces a Supabase error instead of throwing', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', { data: null, error: { message: 'insert failed' } });

    const response = await result.current.uploadFishingLicense({ state: 'New Jersey', expiresAt: '2026-12-31' });

    expect(response.error.message).toBe('insert failed');
  });

  test('deleteFishingLicense removes the stored photo and the row', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', { data: null, error: null });

    const response = await result.current.deleteFishingLicense('lic-1', 'user-1/1.jpg');

    expect(response.error).toBeNull();
    expect(__mock.current.storageRemove).toHaveBeenCalledWith(['user-1/1.jpg']);
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('fishing_licenses')];
    expect(call.value.delete).toHaveBeenCalled();
  });

  test('deleteFishingLicense skips the storage call when there is no photo', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', { data: null, error: null });

    await result.current.deleteFishingLicense('lic-1', '');

    expect(__mock.current.storageRemove).not.toHaveBeenCalled();
  });
});

describe('updateFishingLicense', () => {
  test('updates the row in place without touching storage when no new file is given', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', { data: { id: 'lic-1', state: 'New Jersey', expires_at: '2027-01-01', photo_path: 'user-1/old.jpg' }, error: null });

    const response = await result.current.updateFishingLicense({ id: 'lic-1', previousPhotoPath: 'user-1/old.jpg', state: 'New Jersey', licenseNumber: 'NJ-2', issuedAt: '2026-01-01', expiresAt: '2027-01-01' });

    expect(response.error).toBeNull();
    expect(__mock.current.storageUpload).not.toHaveBeenCalled();
    expect(__mock.current.storageRemove).not.toHaveBeenCalled();
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('fishing_licenses')];
    expect(call.value.update).toHaveBeenCalledWith(expect.objectContaining({
      state: 'New Jersey', license_number: 'NJ-2', issued_at: '2026-01-01', expires_at: '2027-01-01',
    }));
  });

  test('uploads a renewed file to a fresh path and removes the old one only after the row commits', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', { data: { id: 'lic-1', state: 'New Jersey', expires_at: '2028-01-01', photo_path: 'user-1/new.pdf' }, error: null });
    const file = new File(['%PDF-1.4'], 'renewed.pdf', { type: 'application/pdf' });

    const response = await result.current.updateFishingLicense({ id: 'lic-1', previousPhotoPath: 'user-1/old.pdf', state: 'New Jersey', expiresAt: '2028-01-01', file });

    expect(response.error).toBeNull();
    expect(__mock.current.storageUpload).toHaveBeenCalledWith(expect.stringMatching(/^user-1\/.*\.pdf$/), file, expect.objectContaining({ contentType: 'application/pdf' }));
    expect(__mock.current.storageRemove).toHaveBeenCalledWith(['user-1/old.pdf']);
    expect(response.license.photo_url).toBe('https://example.com/signed-photo.jpg');
  });

  test('does not remove the previous file when the update fails', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_licenses', { data: null, error: { message: 'update failed' } });
    const file = new File(['bytes'], 'renewed.png', { type: 'image/png' });

    const response = await result.current.updateFishingLicense({ id: 'lic-1', previousPhotoPath: 'user-1/old.png', state: 'New Jersey', expiresAt: '2028-01-01', file });

    expect(response.error.message).toBe('update failed');
    expect(__mock.current.storageRemove).not.toHaveBeenCalled();
  });
});

describe('waypoint maps', () => {
  test('listMyWaypointMaps tags ownership and counts waypoints/accepted members per map', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_maps', {
      data: [
        { id: 'map-1', owner_id: 'user-1', name: 'My Spots' },
        { id: 'map-2', owner_id: 'user-2', name: "Kevin's Spots" },
      ],
      error: null,
    });
    __mock.setResponse('waypoints', { data: [{ id: 'wp-1', map_id: 'map-1' }, { id: 'wp-2', map_id: 'map-1' }, { id: 'wp-3', map_id: 'map-2' }], error: null });
    __mock.setResponse('waypoint_map_members', { data: [{ map_id: 'map-2', status: 'accepted' }, { map_id: 'map-2', status: 'pending' }], error: null });

    const maps = await result.current.listMyWaypointMaps();

    expect(maps).toEqual([
      { id: 'map-1', owner_id: 'user-1', name: 'My Spots', isOwner: true, waypointCount: 2, memberCount: 0 },
      { id: 'map-2', owner_id: 'user-2', name: "Kevin's Spots", isOwner: false, waypointCount: 1, memberCount: 1 },
    ]);
  });

  test('getWaypointMap tags whether the current user owns it', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_maps', { data: { id: 'map-1', owner_id: 'user-2', name: "Kevin's Spots" }, error: null });

    const map = await result.current.getWaypointMap('map-1');

    expect(map).toEqual({ id: 'map-1', owner_id: 'user-2', name: "Kevin's Spots", isOwner: false });
  });

  test('getWaypointMap returns null when the row is missing (or RLS hides it)', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_maps', { data: null, error: null });

    expect(await result.current.getWaypointMap('map-1')).toBeNull();
  });

  test('createWaypointMap inserts owned by the current user and returns it pre-tagged', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_maps', { data: { id: 'map-new', owner_id: 'user-1', name: 'My Spots', description: '' }, error: null });

    const response = await result.current.createWaypointMap({ name: 'My Spots' });

    expect(response.error).toBeNull();
    expect(response.map).toEqual({ id: 'map-new', owner_id: 'user-1', name: 'My Spots', description: '', isOwner: true, waypointCount: 0, memberCount: 0 });
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoint_maps')];
    expect(call.value.insert).toHaveBeenCalledWith({ owner_id: 'user-1', name: 'My Spots', description: '' });
  });

  test('createWaypointMap passes a database error back with its code intact', async () => {
    const result = await setupSignedIn();
    const rlsError = { message: 'new row violates row-level security policy for table "waypoint_maps"', code: '42501', details: null, hint: null };
    __mock.setResponse('waypoint_maps', { data: null, error: rlsError });

    const response = await result.current.createWaypointMap({ name: 'My Spots' });

    expect(response.error).toEqual(rlsError);
    expect(response.map).toBeUndefined();
  });

  test('deleteWaypointMap scopes the delete to the current owner', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_maps', { data: null, error: null });

    const response = await result.current.deleteWaypointMap('map-1');

    expect(response.error).toBeNull();
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoint_maps')];
    expect(call.value.delete).toHaveBeenCalled();
    expect(call.value.eq).toHaveBeenCalledWith('owner_id', 'user-1');
  });

  test('listMapMembers joins each member row against their profile', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_map_members', { data: [{ id: 'mem-1', map_id: 'map-1', user_id: 'user-2', status: 'accepted' }], error: null });
    __mock.setResponse('profiles', { data: [{ id: 'user-2', display_name: 'Kevin', avatar_url: '' }], error: null });

    const members = await result.current.listMapMembers('map-1');

    expect(members[0].profile).toEqual({ id: 'user-2', display_name: 'Kevin', avatar_url: '' });
  });

  test('inviteToWaypointMap snapshots the map name and marks the invite pending', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_map_members', { data: { id: 'mem-new' }, error: null });

    await result.current.inviteToWaypointMap('map-1', 'My Spots', 'user-2');

    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoint_map_members')];
    expect(call.value.insert).toHaveBeenCalledWith({ map_id: 'map-1', map_name: 'My Spots', user_id: 'user-2', invited_by: 'user-1', status: 'pending' });
  });

  test('inviteToWaypointMap sends the invitee a notification, never read back', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_map_members', { data: { id: 'mem-new' }, error: null });

    await result.current.inviteToWaypointMap('map-1', 'My Spots', 'user-2');

    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('notifications')];
    expect(call.value.insert).toHaveBeenCalledWith(expect.objectContaining({ recipient_id: 'user-2', actor_id: 'user-1', type: 'map_invite', target_type: 'waypoint_map', target_id: 'map-1', preview: 'My Spots' }));
    // Only the recipient can read a notification, so reading it back would fail RLS.
    expect(call.value.select).not.toHaveBeenCalled();
  });

  test('respondToWaypointInvite accepts by updating status, and declines by deleting the row', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_map_members', { data: { id: 'mem-1', status: 'accepted' }, error: null });

    await result.current.respondToWaypointInvite('mem-1', true);
    let call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoint_map_members')];
    expect(call.value.update).toHaveBeenCalledWith({ status: 'accepted' });

    await result.current.respondToWaypointInvite('mem-1', false);
    call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoint_map_members')];
    expect(call.value.delete).toHaveBeenCalled();
  });

  test('listMyWaypointInvites resolves the inviter\'s display name', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_map_members', { data: [{ id: 'mem-1', map_id: 'map-1', map_name: 'My Spots', invited_by: 'user-2', status: 'pending' }], error: null });
    __mock.setResponse('profiles', { data: [{ id: 'user-2', display_name: 'Kevin' }], error: null });

    const invites = await result.current.listMyWaypointInvites();

    expect(invites[0]).toEqual(expect.objectContaining({ map_name: 'My Spots', inviterName: 'Kevin' }));
  });

  test('removeMapMember deletes the membership row', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoint_map_members', { data: null, error: null });

    const response = await result.current.removeMapMember('mem-1');

    expect(response.error).toBeNull();
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoint_map_members')];
    expect(call.value.delete).toHaveBeenCalled();
  });
});

describe('waypoints', () => {
  test('addWaypoint stamps the current display name and defaults source to manual', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoints', { data: { id: 'wp-new', name: 'Reef Spot' }, error: null });

    const response = await result.current.addWaypoint({ mapId: 'map-1', name: 'Reef Spot', lat: 40.1, lng: -74.2, notes: 'Good at dusk' });

    expect(response.error).toBeNull();
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoints')];
    expect(call.value.insert).toHaveBeenCalledWith({
      map_id: 'map-1', created_by: 'user-1', created_by_name: 'Andre', name: 'Reef Spot', lat: 40.1, lng: -74.2, notes: 'Good at dusk', source: 'manual',
    });
  });

  test('importWaypoints bulk-inserts every point, tagged gpx by default', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoints', { data: [{ id: 'wp-1' }, { id: 'wp-2' }], error: null });
    const points = [
      { name: 'Reef Spot', lat: 40.1, lng: -74.2, notes: 'Dusk bite' },
      { name: 'Wreck', lat: 40.2, lng: -74.3, notes: '' },
    ];

    const response = await result.current.importWaypoints({ mapId: 'map-1', points });

    expect(response.error).toBeNull();
    expect(response.waypoints).toHaveLength(2);
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoints')];
    expect(call.value.insert).toHaveBeenCalledWith([
      { map_id: 'map-1', created_by: 'user-1', created_by_name: 'Andre', name: 'Reef Spot', lat: 40.1, lng: -74.2, notes: 'Dusk bite', source: 'gpx' },
      { map_id: 'map-1', created_by: 'user-1', created_by_name: 'Andre', name: 'Wreck', lat: 40.2, lng: -74.3, notes: '', source: 'gpx' },
    ]);
  });

  test('importWaypoints tags points from a KML/My Maps import as kml', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoints', { data: [{ id: 'wp-1' }], error: null });

    await result.current.importWaypoints({ mapId: 'map-1', points: [{ name: 'Deep Pool', lat: 40.77, lng: -74.72, notes: 'Black River' }], source: 'kml' });

    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoints')];
    expect(call.value.insert).toHaveBeenCalledWith([
      { map_id: 'map-1', created_by: 'user-1', created_by_name: 'Andre', name: 'Deep Pool', lat: 40.77, lng: -74.72, notes: 'Black River', source: 'kml' },
    ]);
  });

  test('importWaypoints refuses a source the database would reject, without a round trip', async () => {
    const result = await setupSignedIn();
    const callsBefore = __mock.current.fromCalls.length;

    const response = await result.current.importWaypoints({ mapId: 'map-1', points: [{ name: 'X', lat: 1, lng: 1, notes: '' }], source: 'shapefile' });

    expect(response.error.message).toMatch(/unknown import source/i);
    expect(__mock.current.fromCalls.length).toBe(callsBefore);
  });

  test('deleteWaypoint deletes the row', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoints', { data: null, error: null });

    const response = await result.current.deleteWaypoint('wp-1');

    expect(response.error).toBeNull();
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoints')];
    expect(call.value.delete).toHaveBeenCalled();
  });
});

describe('trips', () => {
  const lastCall = (table) => __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf(table)];
  const form = {
    name: ' Montauk run ', location: 'Montauk Point', state: 'New York', startsOn: '2026-10-10', endsOn: '2026-10-12',
    targetSpecies: ['Striped Bass', ' ', 'Bluefish'], accommodation: 'Beach house', accommodationUrl: 'airbnb.com/rooms/1', notes: '', maxSpots: '6',
  };

  test('createTrip inserts the trip for its creator and opts them in', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trips', { data: { id: 'trip-1', name: 'Montauk run' }, error: null });
    __mock.setResponse('trip_attendees', { data: null, error: null });

    const response = await result.current.createTrip(form);

    expect(response.error).toBeNull();
    expect(lastCall('trips').value.insert).toHaveBeenCalledWith({
      name: 'Montauk run', location: 'Montauk Point', state: 'New York', starts_on: '2026-10-10', ends_on: '2026-10-12',
      target_species: ['Striped Bass', 'Bluefish'], accommodation: 'Beach house', accommodation_url: 'https://airbnb.com/rooms/1',
      notes: '', max_spots: 6, rsvp_by: null, created_by: 'user-1', created_by_name: 'Andre',
    });
    expect(lastCall('trip_attendees').value.insert).toHaveBeenCalledWith({ trip_id: 'trip-1', user_id: 'user-1', angler_name: 'Andre' });
  });

  test('refuses an accommodation link that is not a web address, before any request', async () => {
    const result = await setupSignedIn();
    const before = __mock.current.fromCalls.length;
    const response = await result.current.createTrip({ ...form, accommodationUrl: 'javascript:alert(1)' });
    expect(response.error.message).toMatch(/has to be a web address/i);
    expect(__mock.current.fromCalls.length).toBe(before);
  });

  test('a blank spot limit means no limit; a non-number is refused', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trips', { data: { id: 'trip-1' }, error: null });
    await result.current.createTrip({ ...form, maxSpots: '' });
    expect(lastCall('trips').value.insert).toHaveBeenCalledWith(expect.objectContaining({ max_spots: null }));
    expect((await result.current.createTrip({ ...form, maxSpots: '0' })).error.message).toMatch(/whole number/i);
  });

  test('updateTrip only touches a trip the current angler created', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trips', { data: { id: 'trip-1' }, error: null });
    await result.current.updateTrip('trip-1', form);
    expect(lastCall('trips').value.update).toHaveBeenCalledWith(expect.objectContaining({ name: 'Montauk run' }));
    expect(lastCall('trips').value.eq).toHaveBeenCalledWith('created_by', 'user-1');
  });

  test('listTrips attaches each trip its attendees', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trips', { data: [{ id: 'trip-1' }, { id: 'trip-2' }], error: null });
    __mock.setResponse('trip_attendees', { data: [{ id: 'a1', trip_id: 'trip-1', user_id: 'user-1' }, { id: 'a2', trip_id: 'trip-1', user_id: 'user-2' }], error: null });
    const trips = await result.current.listTrips();
    expect(trips.map((trip) => trip.attendees.length)).toEqual([2, 0]);
  });

  test('joinTrip opts the current angler in under their own name; leaveTrip removes only their row', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trip_attendees', { data: { id: 'a1' }, error: null });
    await result.current.joinTrip('trip-1');
    expect(lastCall('trip_attendees').value.insert).toHaveBeenCalledWith({ trip_id: 'trip-1', user_id: 'user-1', angler_name: 'Andre' });
    await result.current.leaveTrip('trip-1');
    expect(lastCall('trip_attendees').value.eq).toHaveBeenCalledWith('user_id', 'user-1');
  });

  test('addTripExpense records it as paid by the current angler, in cents', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trip_expenses', { data: { id: 'e1' }, error: null });
    await result.current.addTripExpense({ tripId: 'trip-1', description: ' House ', amountCents: 60000 });
    expect(lastCall('trip_expenses').value.insert).toHaveBeenCalledWith({ trip_id: 'trip-1', paid_by: 'user-1', paid_by_name: 'Andre', description: 'House', amount_cents: 60000 });
    expect((await result.current.addTripExpense({ tripId: 'trip-1', description: 'Bait', amountCents: 0 })).error.message).toMatch(/enter an amount/i);
    expect((await result.current.addTripExpense({ tripId: 'trip-1', description: ' ', amountCents: 100 })).error.message).toMatch(/what the expense was for/i);
  });

  test('recordTripSettlement records who paid whom, stamped with who recorded it', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trip_settlements', { data: { id: 's1' }, error: null });
    await result.current.recordTripSettlement({ tripId: 'trip-1', from: { userId: 'user-2', name: 'Kevin' }, to: { userId: 'user-1', name: 'Andre' }, amountCents: 18000 });
    expect(lastCall('trip_settlements').value.insert).toHaveBeenCalledWith({
      trip_id: 'trip-1', from_user: 'user-2', from_name: 'Kevin', to_user: 'user-1', to_name: 'Andre', amount_cents: 18000, created_by: 'user-1',
    });
  });

  test('an RSVP deadline after the trip ends is refused; one before it is saved', async () => {
    const result = await setupSignedIn();
    expect((await result.current.createTrip({ ...form, rsvpBy: '2026-10-13' })).error.message).toMatch(/on or before the trip ends/i);
    __mock.setResponse('trips', { data: { id: 'trip-1' }, error: null });
    await result.current.createTrip({ ...form, rsvpBy: '2026-10-01' });
    expect(lastCall('trips').value.insert).toHaveBeenCalledWith(expect.objectContaining({ rsvp_by: '2026-10-01' }));
  });

  test('joining notifies the trip creator, without reading the notification back', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trip_attendees', { data: { id: 'a1' }, error: null });
    __mock.setResponse('notifications', { data: null, error: null });
    await result.current.joinTrip('trip-1', { creatorId: 'user-9', tripName: 'Montauk run' });
    await waitFor(() => expect(__mock.current.fromCalls).toContain('notifications'));
    const call = lastCall('notifications');
    expect(call.value.insert).toHaveBeenCalledWith([
      { recipient_id: 'user-9', actor_id: 'user-1', actor_name: 'Andre', type: 'trip_join', target_type: 'trip', target_id: 'trip-1', preview: 'Montauk run' },
    ]);
    expect(call.value.select).not.toHaveBeenCalled();
  });

  test('joining your own trip notifies nobody', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trip_attendees', { data: { id: 'a1' }, error: null });
    await result.current.joinTrip('trip-1', { creatorId: 'user-1', tripName: 'Montauk run' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(__mock.current.fromCalls).not.toContain('notifications');
  });

  test('an expense notifies everyone going except the payer, in one insert', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trip_expenses', { data: { id: 'e1' }, error: null });
    __mock.setResponse('notifications', { data: null, error: null });
    await result.current.addTripExpense({ tripId: 'trip-1', description: 'Bait', amountCents: 4550, notifyUserIds: ['user-1', 'user-2', 'user-3', 'user-2'] });
    await waitFor(() => expect(__mock.current.fromCalls).toContain('notifications'));
    const rows = lastCall('notifications').value.insert.mock.calls[0][0];
    expect(rows.map((row) => row.recipient_id)).toEqual(['user-2', 'user-3']);
    expect(rows[0]).toEqual(expect.objectContaining({ type: 'trip_expense', target_type: 'trip', target_id: 'trip-1', preview: 'Bait · $45.50' }));
  });

  test('listVenmoHandles maps people to their Venmo username, leaving out anyone without one', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('profiles', { data: [{ id: 'user-2', venmo_handle: 'Kevin-M' }, { id: 'user-3', venmo_handle: '' }], error: null });
    await expect(result.current.listVenmoHandles(['user-2', 'user-3'])).resolves.toEqual({ 'user-2': 'Kevin-M' });
  });

  test('packing list: add, claim for yourself, let go', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trip_items', { data: { id: 'i1', name: 'Cooler' }, error: null });
    await result.current.addTripItem({ tripId: 'trip-1', name: ' Cooler ' });
    expect(lastCall('trip_items').value.insert).toHaveBeenCalledWith({ trip_id: 'trip-1', name: 'Cooler', created_by: 'user-1' });
    await result.current.setTripItemClaim('i1', true);
    expect(lastCall('trip_items').value.update).toHaveBeenCalledWith({ claimed_by: 'user-1', claimed_by_name: 'Andre' });
    await result.current.setTripItemClaim('i1', false);
    expect(lastCall('trip_items').value.update).toHaveBeenCalledWith({ claimed_by: null, claimed_by_name: '' });
    expect((await result.current.addTripItem({ tripId: 'trip-1', name: ' ' })).error.message).toMatch(/name the item/i);
  });

  test('claiming an item someone else already has says so', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trip_items', { data: null, error: null });
    expect((await result.current.setTripItemClaim('i1', true)).error.message).toMatch(/someone else already has/i);
  });

  test('logTripCatch records the catch with an optional length, and validates it', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trip_catches', { data: { id: 'c1' }, error: null });
    await result.current.logTripCatch({ tripId: 'trip-1', species: ' Striped Bass ', lengthIn: '31.5', caughtAt: '2026-10-11' });
    expect(lastCall('trip_catches').value.insert).toHaveBeenCalledWith({
      trip_id: 'trip-1', user_id: 'user-1', angler_name: 'Andre', species: 'Striped Bass', length_in: 31.5, caught_at: '2026-10-11', photo_url: '',
    });
    await result.current.logTripCatch({ tripId: 'trip-1', species: 'Bluefish', lengthIn: '' });
    expect(lastCall('trip_catches').value.insert).toHaveBeenCalledWith(expect.objectContaining({ length_in: null, caught_at: null }));
    expect((await result.current.logTripCatch({ tripId: 'trip-1', species: 'Bluefish', lengthIn: 'big' })).error.message).toMatch(/number of inches/i);
    expect((await result.current.logTripCatch({ tripId: 'trip-1', species: ' ' })).error.message).toMatch(/name the species/i);
  });

  test('saveMyPaymentContacts normalizes and upserts your own row, without reading it back', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('payment_contacts', { data: null, error: null });
    const response = await result.current.saveMyPaymentContacts({ zelle: ' Andre@Example.com ', appleCashPhone: '(555) 555-0101' });
    expect(response).toEqual({ error: null, contacts: { zelle: 'andre@example.com', apple_cash_phone: '+15555550101' } });
    const call = lastCall('payment_contacts');
    expect(call.value.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'user-1', zelle: 'andre@example.com', apple_cash_phone: '+15555550101' }));
    expect(call.value.select).not.toHaveBeenCalled();
  });

  test('saveMyPaymentContacts refuses bad details before any request', async () => {
    const result = await setupSignedIn();
    const before = __mock.current.fromCalls.length;
    expect((await result.current.saveMyPaymentContacts({ zelle: 'nope', appleCashPhone: '' })).error.message).toMatch(/email or US phone/i);
    expect((await result.current.saveMyPaymentContacts({ zelle: '', appleCashPhone: '555-01' })).error.message).toMatch(/10-digit/i);
    expect(__mock.current.fromCalls.length).toBe(before);
  });

  test('listPaymentContacts maps people to what they shared', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('payment_contacts', { data: [{ user_id: 'user-2', zelle: 'kev@example.com', apple_cash_phone: '' }], error: null });
    await expect(result.current.listPaymentContacts(['user-2', 'user-3'])).resolves.toEqual({ 'user-2': { zelle: 'kev@example.com', appleCashPhone: '' } });
  });
});

describe('stored photos (signed links, and deleting what a deleted catch leaves behind)', () => {
  const stored = (bucket, path, version = '1') => `https://project.example.test/storage/v1/object/public/${bucket}/${path}?v=${version}`;
  const removedFrom = () => __mock.current.storage.from.mock.calls.map(([bucket]) => bucket);

  test('a photo link is asked of storage for a week, as one request for the page', async () => {
    const result = await setupSignedIn();
    const [first, second] = await Promise.all([
      result.current.photoLinks.resolve(stored('avatars', 'user-2/avatar.jpg')),
      result.current.photoLinks.resolve(stored('avatars', 'user-3/avatar.jpg')),
    ]);
    expect(first).toBe('https://project.example.test/storage/v1/object/sign/avatars/user-2/avatar.jpg?token=signed&v=1');
    expect(second).toContain('/object/sign/avatars/user-3/avatar.jpg');
    expect(__mock.current.storageCreateSignedUrls).toHaveBeenCalledTimes(1);
    expect(__mock.current.storageCreateSignedUrls).toHaveBeenCalledWith('avatars', ['user-2/avatar.jpg', 'user-3/avatar.jpg'], 7 * 24 * 60 * 60);
  });

  test('a refusal from storage is no link, not an exception', async () => {
    const result = await setupSignedIn();
    __mock.current.storageCreateSignedUrls.mockResolvedValue({ data: null, error: { message: 'not a member' } });
    await expect(result.current.photoLinks.resolve(stored('avatars', 'user-4/avatar.jpg'))).resolves.toBeNull();
  });

  test('signing out forgets the links: the next person at this browser starts with none', async () => {
    const result = await setupSignedIn();
    const address = stored('avatars', 'user-5/avatar.jpg');
    await result.current.photoLinks.resolve(address);
    expect(result.current.photoLinks.peek(address)).not.toBeNull();
    await act(async () => { await result.current.signOut(); });
    expect(result.current.photoLinks.peek(address)).toBeNull();
  });

  test('deleting your catch deletes its photo from storage', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catches', { data: [{ user_id: 'user-1', photo_url: stored('fish-year-catches', 'user-1/bass-17.jpg') }], error: null });
    const response = await result.current.deleteFishYearCatch('fy-1');
    expect(response.error).toBeNull();
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('fish_year_catches')];
    expect(call.value.select).toHaveBeenCalledWith('user_id, photo_url');
    await waitFor(() => expect(__mock.current.storageRemove).toHaveBeenCalledWith(['user-1/bass-17.jpg']));
    expect(removedFrom()).toContain('fish-year-catches');
  });

  test('a personal best, a tournament entry and a trip catch take their photos with them too', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('personal_bests', { data: [{ user_id: 'user-1', photo_url: stored('personal-bests', 'user-1/pb.jpg') }], error: null });
    __mock.setResponse('tournament_entries', { data: [{ user_id: 'user-1', photo_url: stored('tournament-entries', 'user-1/entry.jpg') }], error: null });
    __mock.setResponse('trip_catches', { data: [{ user_id: 'user-1', photo_url: stored('trip-catches', 'user-1/trip.jpg') }], error: null });
    await act(async () => { await result.current.deletePersonalBest('pb-1'); });
    await result.current.deleteTournamentEntry('entry-1');
    await result.current.deleteTripCatch('catch-1');
    await waitFor(() => expect(__mock.current.storageRemove).toHaveBeenCalledTimes(3));
    expect(__mock.current.storageRemove.mock.calls.map(([paths]) => paths[0])).toEqual(['user-1/pb.jpg', 'user-1/entry.jpg', 'user-1/trip.jpg']);
  });

  test('nothing is removed for somebody else\'s catch, a legacy photo, an address elsewhere, or a catch with no photo', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('trip_catches', { data: [
      { user_id: 'user-2', photo_url: stored('trip-catches', 'user-2/theirs.jpg') },
      { user_id: 'user-1', photo_url: stored('photos', 'old/legacy.jpg') },
      { user_id: 'user-1', photo_url: 'https://elsewhere.example/user-1/x.jpg' },
      { user_id: 'user-1', photo_url: stored('trip-catches', 'user-2/not-my-folder.jpg') },
      { user_id: 'user-1', photo_url: '' },
    ], error: null });
    await result.current.deleteTripCatch('catch-1');
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(__mock.current.storageRemove).not.toHaveBeenCalled();
  });

  test('a failed delete removes no photo', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catches', { data: null, error: new Error('nope') });
    await act(async () => { await result.current.deleteFishYearCatch('fy-1'); });
    expect(__mock.current.storageRemove).not.toHaveBeenCalled();
  });

  test('replacing a personal best\'s photo removes the one it replaced', async () => {
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', user_id: 'user-1', species: 'Striped Bass', photo_url: stored('personal-bests', 'user-1/old.jpg') }], error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.personalBests).toHaveLength(1));

    __mock.current.storageGetPublicUrl.mockReturnValue({ data: { publicUrl: 'https://project.example.test/storage/v1/object/public/personal-bests/user-1/new.jpg' } });
    __mock.setResponse('personal_bests', { data: { id: 'pb-1', user_id: 'user-1', species: 'Striped Bass', photo_url: stored('personal-bests', 'user-1/new.jpg', '2') }, error: null });
    const file = new File(['bytes'], 'bass.jpg', { type: 'image/jpeg' });
    await act(async () => { await result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '40 in', file }); });

    await waitFor(() => expect(__mock.current.storageRemove).toHaveBeenCalledWith(['user-1/old.jpg']));
    expect(__mock.current.storageRemove).toHaveBeenCalledTimes(1);
  });

  test('editing a personal best without a new photo leaves its photo alone', async () => {
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', user_id: 'user-1', species: 'Striped Bass', photo_url: stored('personal-bests', 'user-1/old.jpg') }], error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.personalBests).toHaveLength(1));

    __mock.setResponse('personal_bests', { data: { id: 'pb-1', user_id: 'user-1', species: 'Striped Bass', size_label: '41 in', photo_url: stored('personal-bests', 'user-1/old.jpg') }, error: null });
    await act(async () => { await result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '41 in' }); });
    expect(__mock.current.storageRemove).not.toHaveBeenCalled();
  });

  test('a new avatar in another format removes the old file; the same file name is simply overwritten', async () => {
    __mock.setResponse('profiles', { data: { ...fakeProfileRow, avatar_url: stored('avatars', 'user-1/avatar.png') }, error: null });
    __mock.setResponse('personal_bests', { data: [], error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.profile.avatar_url).toContain('avatar.png'));

    __mock.current.storageGetPublicUrl.mockReturnValue({ data: { publicUrl: 'https://project.example.test/storage/v1/object/public/avatars/user-1/avatar.jpg' } });
    await act(async () => { await result.current.uploadAvatar(new File(['bytes'], 'me.jpg', { type: 'image/jpeg' })); });
    await waitFor(() => expect(__mock.current.storageRemove).toHaveBeenCalledWith(['user-1/avatar.png']));

    __mock.current.storageRemove.mockClear();
    await act(async () => { await result.current.uploadAvatar(new File(['bytes'], 'me-again.jpg', { type: 'image/jpeg' })); });
    expect(__mock.current.storageRemove).not.toHaveBeenCalled();
  });

  test('the admin\'s switch: asks how photos are served, and flips it through the database', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('rpc:photo_privacy', { data: false, error: null });
    await expect(result.current.getPhotoPrivacy()).resolves.toBe(false);
    __mock.setResponse('rpc:photo_privacy', { data: null, error: { message: 'no' } });
    await expect(result.current.getPhotoPrivacy()).resolves.toBeNull();

    __mock.setResponse('rpc:set_photo_privacy', { data: true, error: null });
    await expect(result.current.setPhotoPrivacy(true)).resolves.toEqual({ error: null, isPrivate: true });
    expect(__mock.current.rpc).toHaveBeenCalledWith('set_photo_privacy', { make_private: true });

    __mock.setResponse('rpc:set_photo_privacy', { data: null, error: new Error('Only the club admin can change how photos are served.') });
    const refused = await act(async () => result.current.setPhotoPrivacy(false));
    expect(refused.error.message).toMatch(/only the club admin/i);
  });

  describe('testing a private link before the switch', () => {
    const RealImage = global.Image;
    afterEach(() => { global.Image = RealImage; });
    function fakeImages(outcome) {
      const loaded = [];
      global.Image = class {
        set src(value) { loaded.push(value); setTimeout(() => (outcome === 'load' ? this.onload?.() : this.onerror?.()), 0); }
      };
      return loaded;
    }

    test('signs the smallest stored photo and loads it', async () => {
      const result = await setupSignedIn();
      const loaded = fakeImages('load');
      __mock.current.storageList.mockImplementation(async (bucket, prefix) => {
        if (bucket !== 'avatars') return { data: [], error: null };
        if (!prefix) return { data: [{ name: 'user-2' }], error: null };
        return { data: [{ id: 'f1', name: 'big.jpg', metadata: { size: 900000 } }, { id: 'f2', name: 'small.jpg', metadata: { size: 1200 } }], error: null };
      });
      await expect(result.current.testPhotoLink()).resolves.toBe('works');
      expect(__mock.current.storageCreateSignedUrl).toHaveBeenCalledWith('user-2/small.jpg', 60);
      expect(loaded).toEqual(['https://example.com/signed-photo.jpg']);
    });

    test('reports a link that does not open, a refusal to sign, and an empty store', async () => {
      const result = await setupSignedIn();
      await expect(result.current.testPhotoLink()).resolves.toBe('none');

      __mock.current.storageList.mockImplementation(async (bucket, prefix) => (bucket === 'avatars' && !prefix
        ? { data: [{ id: 'f1', name: 'a.jpg', metadata: { size: 10 } }], error: null } : { data: [], error: null }));
      fakeImages('error');
      await expect(result.current.testPhotoLink()).resolves.toBe('failed');

      __mock.current.storageCreateSignedUrl.mockResolvedValue({ data: null, error: { message: 'no' } });
      await expect(result.current.testPhotoLink()).resolves.toBe('failed');
    });
  });
});

describe('what the database will hold (limits from migration 0043)', () => {
  test('an imported pin with a paragraph for a name or a novel for notes is cut to fit, not refused', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('waypoints', { data: [{ id: 'wp-1' }], error: null });
    await result.current.importWaypoints({ mapId: 'map-1', points: [{ name: 'N'.repeat(500), lat: 40, lng: -74, notes: 'x'.repeat(9000) }, { lat: 41, lng: -75 }] });
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('waypoints')];
    const [rows] = call.value.insert.mock.calls[0];
    expect(rows[0].name).toHaveLength(200);
    expect(rows[0].notes).toHaveLength(4000);
    expect(rows[1]).toEqual(expect.objectContaining({ name: 'Waypoint', notes: '' }));
  });

  test('a long comment still notifies: the notification carries a preview, not the whole comment', async () => {
    const result = await setupSignedIn();
    const long = 'word '.repeat(300).trim();
    __mock.setResponse('personal_best_comments', { data: { id: 'c-1', author_name: 'Andre', body: long }, error: null });
    __mock.setResponse('notifications', { error: null });
    await result.current.addComment('pb-1', long, 'user-2');
    const builder = __mock.current.from.mock.results[__mock.current.fromCalls.indexOf('notifications')].value;
    const [row] = builder.insert.mock.calls[0];
    expect(row.preview).toHaveLength(280);
    expect(long.startsWith(row.preview)).toBe(true);
  });

  test('a bug report is cut to what a report can hold', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('bug_reports', { data: { id: 'bug-1' }, error: null });
    await result.current.submitBugReport({ body: 'b'.repeat(12000) });
    const call = __mock.current.from.mock.results[__mock.current.fromCalls.lastIndexOf('bug_reports')];
    expect(call.value.insert.mock.calls[0][0].body).toHaveLength(10000);
  });
});

describe('passwords: reset links, changes, breach checks, signing out everywhere', () => {
  const { webcrypto } = require('crypto');
  const { TextEncoder: NodeTextEncoder } = require('util');
  const { arrivedBy } = require('../lib/supabase');
  const RealCrypto = Object.getOwnPropertyDescriptor(window, 'crypto');
  const RealEncoder = global.TextEncoder;
  const RealFetch = window.fetch;
  // SHA-1('password1234') = E6B6AFBD6D76BB5D2041542D7D2E3FAC5BB05593
  const BREACHED = 'password1234';
  const BREACHED_SUFFIX = 'FBD6D76BB5D2041542D7D2E3FAC5BB05593';

  function breachService() {
    Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
    global.TextEncoder = NodeTextEncoder;
    window.fetch = jest.fn(async (url) => ({ ok: true, text: async () => (String(url).endsWith('/E6B6A') ? `${BREACHED_SUFFIX}:321\r\n0018A45C4D1DEF81644B54AB7F969B88D65:0` : '0018A45C4D1DEF81644B54AB7F969B88D65:0') }));
    return window.fetch;
  }
  afterEach(() => {
    if (RealCrypto) Object.defineProperty(window, 'crypto', RealCrypto); else delete window.crypto;
    global.TextEncoder = RealEncoder;
    window.fetch = RealFetch;
    arrivedBy.recovery = false;
    arrivedBy.problem = '';
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  async function signedOut() {
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: null } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    return result;
  }

  test('the breach service hashes this test\'s password the way the test expects', async () => {
    const digest = await webcrypto.subtle.digest('SHA-1', new NodeTextEncoder().encode(BREACHED));
    const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
    expect(hex).toBe(`E6B6A${BREACHED_SUFFIX}`);
  });

  test('a reset link is asked for with the site\'s own address to come back to', async () => {
    const result = await signedOut();
    const response = await result.current.requestPasswordReset('  andre@example.com ');
    expect(response.error).toBeNull();
    expect(__mock.current.auth.resetPasswordForEmail).toHaveBeenCalledWith('andre@example.com', { redirectTo: `${window.location.origin}/` });
    expect((await result.current.requestPasswordReset(' ')).error.message).toMatch(/type the email/i);
    expect(__mock.current.auth.resetPasswordForEmail).toHaveBeenCalledTimes(1);
  });

  test('arriving by a reset link puts the account in recovery until a new password is set', async () => {
    arrivedBy.recovery = true;
    const result = await setupSignedIn();
    expect(result.current.passwordRecovery).toBe(true);
    expect(result.current.shouldShowTour).toBe(false);

    const response = await act(async () => result.current.setRecoveredPassword('tight-lines-42'));
    expect(response.error).toBeNull();
    expect(__mock.current.auth.updateUser).toHaveBeenCalledWith({ password: 'tight-lines-42' });
    // Everyone else signed in to the account is signed out; this device stays in.
    expect(__mock.current.auth.signOut).toHaveBeenCalledWith({ scope: 'others' });
    expect(result.current.passwordRecovery).toBe(false);
    expect(result.current.user).toEqual(fakeUser);
  });

  test('a reload in the middle of a reset still asks for the new password, and it is over once one is set', async () => {
    arrivedBy.recovery = true;
    const first = await setupSignedIn();
    expect(first.current.passwordRecovery).toBe(true);
    // The reload: the link's tokens are gone from the address, the session is still there.
    arrivedBy.recovery = false;
    const second = await setupSignedIn();
    expect(second.current.passwordRecovery).toBe(true);
    await act(async () => { await second.current.setRecoveredPassword('tight-lines-42'); });
    expect(second.current.passwordRecovery).toBe(false);
    expect(window.sessionStorage.getItem('fishyfriends:password-recovery')).toBeNull();
    const third = await setupSignedIn();
    expect(third.current.passwordRecovery).toBe(false);
  });

  test('signing out in the middle of a reset ends it', async () => {
    arrivedBy.recovery = true;
    const result = await setupSignedIn();
    await act(async () => { await result.current.signOut(); });
    expect(result.current.passwordRecovery).toBe(false);
    expect(window.sessionStorage.getItem('fishyfriends:password-recovery')).toBeNull();
  });

  test('the recovery event from the client does the same, whenever it fires', async () => {
    const result = await setupSignedIn();
    expect(result.current.passwordRecovery).toBe(false);
    const listener = __mock.current.auth.onAuthStateChange.mock.calls[0][0];
    await act(async () => { await listener('PASSWORD_RECOVERY', { user: fakeUser }); });
    expect(result.current.passwordRecovery).toBe(true);
  });

  test('a reset link that was dead on arrival leaves nobody in recovery, and says why', async () => {
    arrivedBy.recovery = true;
    arrivedBy.problem = 'otp_expired';
    const result = await signedOut();
    expect(result.current.passwordRecovery).toBe(false);
    expect(result.current.notice).toMatch(/expired or was already used/i);
  });

  test('a new password that is too short, built from the name, or in breach dumps is refused before it is sent', async () => {
    arrivedBy.recovery = true;
    breachService();
    const result = await setupSignedIn();
    expect((await result.current.setRecoveredPassword('short')).error.message).toMatch(/at least 10 characters/i);
    expect((await result.current.setRecoveredPassword('andre-the-angler')).error.message).toMatch(/name or email/i);
    expect((await result.current.setRecoveredPassword(BREACHED)).error.message).toMatch(/data breaches \(321 times\)/i);
    expect(__mock.current.auth.updateUser).not.toHaveBeenCalled();
    expect(result.current.passwordRecovery).toBe(true);
  });

  test('only five characters of the hash go to the breach service, never the password', async () => {
    arrivedBy.recovery = true;
    const fetchSpy = breachService();
    const result = await setupSignedIn();
    await act(async () => { await result.current.setRecoveredPassword('tight-lines-42'); });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/^https:\/\/api\.pwnedpasswords\.com\/range\/[0-9A-F]{5}$/);
    expect(JSON.stringify(options)).not.toContain('tight-lines-42');
  });

  test('changing the password checks the current one first', async () => {
    const result = await setupSignedIn();
    __mock.current.auth.signInWithPassword.mockResolvedValue({ data: { user: fakeUser }, error: null });
    const response = await act(async () => result.current.changePassword('old-password-1', 'tight-lines-42'));
    expect(response.error).toBeNull();
    expect(__mock.current.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'andre@example.com', password: 'old-password-1' });
    expect(__mock.current.auth.updateUser).toHaveBeenCalledWith({ password: 'tight-lines-42' });
    expect(__mock.current.auth.signOut).toHaveBeenCalledWith({ scope: 'others' });
  });

  test('a wrong current password changes nothing', async () => {
    const result = await setupSignedIn();
    __mock.current.auth.signInWithPassword.mockResolvedValue({ data: {}, error: { message: 'Invalid login credentials' } });
    const response = await result.current.changePassword('not-it', 'tight-lines-42');
    expect(response.error.message).toMatch(/isn't your current password/i);
    expect(__mock.current.auth.updateUser).not.toHaveBeenCalled();
  });

  test('a new password is judged before the current one is even checked', async () => {
    const result = await setupSignedIn();
    expect((await result.current.changePassword('', 'tight-lines-42')).error.message).toMatch(/current password/i);
    expect((await result.current.changePassword('same-password-1', 'same-password-1')).error.message).toMatch(/already have/i);
    expect((await result.current.changePassword('old-password-1', 'short')).error.message).toMatch(/at least 10 characters/i);
    expect(__mock.current.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  test('a failure from the server on the change is passed on, and nobody is signed out', async () => {
    const result = await setupSignedIn();
    __mock.current.auth.signInWithPassword.mockResolvedValue({ data: { user: fakeUser }, error: null });
    __mock.current.auth.updateUser.mockResolvedValue({ data: null, error: new Error('New password should be different from the old password.') });
    const response = await result.current.changePassword('old-password-1', 'tight-lines-42');
    expect(response.error.message).toMatch(/should be different/i);
    expect(__mock.current.auth.signOut).not.toHaveBeenCalled();
  });

  test('signing up with a weak or breached password is refused before an account is asked for', async () => {
    breachService();
    const result = await signedOut();
    expect((await result.current.signUp('new@example.com', 'hunter2', 'Newcomer')).error.message).toMatch(/at least 10 characters/i);
    expect((await result.current.signUp('new@example.com', 'newcomer-fishing', 'Newcomer')).error.message).toMatch(/name or email/i);
    expect((await result.current.signUp('new@example.com', BREACHED, 'Newcomer')).error.message).toMatch(/data breaches/i);
    expect(__mock.current.auth.signUp).not.toHaveBeenCalled();
  });

  test('signing in with a breached password still signs in, and raises the nudge to change it', async () => {
    breachService();
    const result = await signedOut();
    __mock.current.auth.signInWithPassword.mockResolvedValue({ data: { user: fakeUser, session: { user: fakeUser } }, error: null });
    const response = await act(async () => result.current.signIn('andre@example.com', BREACHED));
    expect(response.error).toBeNull();
    await waitFor(() => expect(result.current.passwordWarning).toBe(true));
    // It names the account, never the password.
    expect(window.localStorage.getItem('fishyfriends:password-warning')).toBe('user-1');
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(BREACHED);
  });

  test('a sound password raises nothing, and a check that can\'t be made is no objection', async () => {
    breachService();
    const result = await signedOut();
    __mock.current.auth.signInWithPassword.mockResolvedValue({ data: { user: fakeUser, session: { user: fakeUser } }, error: null });
    await act(async () => { await result.current.signIn('andre@example.com', 'tight-lines-42'); });
    await waitFor(() => expect(window.fetch).toHaveBeenCalled());
    expect(result.current.passwordWarning).toBe(false);

    window.fetch = jest.fn().mockRejectedValue(new Error('offline'));
    await act(async () => { await result.current.signIn('andre@example.com', BREACHED); });
    await waitFor(() => expect(window.fetch).toHaveBeenCalled());
    expect(result.current.passwordWarning).toBe(false);
  });

  test('the nudge survives a reload for that account and is gone once the password is changed', async () => {
    window.localStorage.setItem('fishyfriends:password-warning', 'user-1');
    const result = await setupSignedIn();
    await waitFor(() => expect(result.current.passwordWarning).toBe(true));
    __mock.current.auth.signInWithPassword.mockResolvedValue({ data: { user: fakeUser }, error: null });
    await act(async () => { await result.current.changePassword('old-password-1', 'tight-lines-42'); });
    expect(result.current.passwordWarning).toBe(false);
    expect(window.localStorage.getItem('fishyfriends:password-warning')).toBeNull();
  });

  test('somebody else\'s nudge is not shown to this account', async () => {
    window.localStorage.setItem('fishyfriends:password-warning', 'user-9');
    const result = await setupSignedIn();
    expect(result.current.passwordWarning).toBe(false);
  });

  test('signing out everywhere ends every session and forgets the account here', async () => {
    const result = await setupSignedIn();
    const response = await act(async () => result.current.signOutEverywhere());
    expect(response.error).toBeNull();
    expect(__mock.current.auth.signOut).toHaveBeenCalledWith({ scope: 'global' });
    expect(result.current.user).toBeNull();
    expect(result.current.membershipStatus).toBeNull();
  });

  test('if every session can\'t be ended, it says so and this one stays signed in', async () => {
    const result = await setupSignedIn();
    __mock.current.auth.signOut.mockResolvedValue({ error: new Error('Network down') });
    const response = await act(async () => result.current.signOutEverywhere());
    expect(response.error.message).toBe('Network down');
    expect(result.current.user).toEqual(fakeUser);
  });
});

describe('the club\'s river gauges', () => {
  const builderFor = (table) => {
    const index = __mock.current.from.mock.calls.map(([name]) => name).lastIndexOf(table);
    return __mock.current.from.mock.results[index].value;
  };
  const gauge = { id: 'g1', site_no: '01396500', river: 'South Branch Raritan', place: 'near High Bridge', state: 'NJ', position: 1, added_by: null, added_by_name: '' };

  test('the list comes in the club\'s order: by position, then by when a gauge was added', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('river_gauges', { data: [gauge], error: null });
    await expect(result.current.listRiverGauges()).resolves.toEqual([gauge]);
    expect(builderFor('river_gauges').order.mock.calls).toEqual([['position', { ascending: true }], ['created_at', { ascending: true }]]);
  });

  test('a list that can\'t be read is empty, and says why', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('river_gauges', { data: null, error: { message: 'permission denied for table river_gauges' } });
    let rows;
    await act(async () => { rows = await result.current.listRiverGauges(); });
    expect(rows).toEqual([]);
    expect(result.current.notice).toBe('permission denied for table river_gauges');
  });

  test('adding a gauge writes it tidied, under this account, and hands back the row', async () => {
    const result = await setupSignedIn();
    const written = { ...gauge, id: 'g2', site_no: '01445500', river: 'Pequest River', place: 'at Pequest', position: 1000, added_by: 'user-1', added_by_name: 'Andre' };
    __mock.setResponse('river_gauges', { data: written, error: null });
    let response;
    await act(async () => { response = await result.current.addRiverGauge({ siteNo: ' 01445500 ', river: '  Pequest River ', place: ' at Pequest ', state: 'nj' }); });
    expect(response).toEqual({ error: null, gauge: written });
    // Nothing the club's order or the database's own columns depend on is sent: no position, no id.
    expect(builderFor('river_gauges').insert).toHaveBeenCalledWith({ site_no: '01445500', river: 'Pequest River', place: 'at Pequest', state: 'NJ', added_by: 'user-1', added_by_name: 'Andre' });
  });

  test('a station number that isn\'t one, a missing river or a missing state never reaches the database', async () => {
    const result = await setupSignedIn();
    const before = __mock.current.fromCalls.filter((table) => table === 'river_gauges').length;
    expect((await result.current.addRiverGauge({ siteNo: '1234', river: 'Pequest River', place: '', state: 'NJ' })).error.message).toMatch(/8 to 15 digits/);
    expect((await result.current.addRiverGauge({ siteNo: '01445500; drop table', river: 'Pequest River', place: '', state: 'NJ' })).error.message).toMatch(/8 to 15 digits/);
    expect((await result.current.addRiverGauge({ siteNo: '01445500', river: '   ', place: '', state: 'NJ' })).error.message).toMatch(/river name/);
    expect((await result.current.addRiverGauge({ siteNo: '01445500', river: 'Pequest River', place: '', state: 'New Jersey' })).error.message).toMatch(/state/);
    expect(__mock.current.fromCalls.filter((table) => table === 'river_gauges').length).toBe(before);
  });

  test('names longer than the database takes are cut to fit rather than refused', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('river_gauges', { data: gauge, error: null });
    await act(async () => { await result.current.addRiverGauge({ siteNo: '01445500', river: 'R'.repeat(200), place: 'p'.repeat(300), state: 'NJ' }); });
    const sent = builderFor('river_gauges').insert.mock.calls[0][0];
    expect(sent.river).toHaveLength(80);
    expect(sent.place).toHaveLength(120);
  });

  test('a gauge that is already on the list says so in plain words', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('river_gauges', { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "river_gauges_site_no_key"' } });
    let response;
    await act(async () => { response = await result.current.addRiverGauge({ siteNo: '01396500', river: 'South Branch Raritan', place: '', state: 'NJ' }); });
    expect(response.error.message).toBe('That gauge is already on the club\'s list.');
    expect(response.gauge).toBeUndefined();
  });

  test('the day\'s limit, or any other refusal, comes back as the database worded it', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('river_gauges', { data: null, error: { code: 'P0001', message: 'That is more gauges than one account can add in a day. Try again tomorrow.' } });
    let response;
    await act(async () => { response = await result.current.addRiverGauge({ siteNo: '01445500', river: 'Pequest River', place: '', state: 'NJ' }); });
    expect(response.error.message).toMatch(/more gauges than one account can add in a day/);
  });

  test('removing a gauge asks for the removed row back, so a refusal can be told from a success', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('river_gauges', { data: [{ id: 'g2' }], error: null });
    let response;
    await act(async () => { response = await result.current.removeRiverGauge('g2'); });
    expect(response).toEqual({ error: null });
    const builder = builderFor('river_gauges');
    expect(builder.delete).toHaveBeenCalled();
    expect(builder.eq).toHaveBeenCalledWith('id', 'g2');
    expect(builder.select).toHaveBeenCalledWith('id');
  });

  test('a gauge the database would not remove (someone else\'s, or the club\'s own) is reported as refused', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('river_gauges', { data: [], error: null });
    let response;
    await act(async () => { response = await result.current.removeRiverGauge('g1'); });
    expect(response.error.message).toBe('Only whoever added a gauge, or the admin, can remove it.');
  });
});

describe('the club\'s fishing places (the forecast page\'s list)', () => {
  const builderFor = (table) => {
    const index = __mock.current.from.mock.calls.map(([name]) => name).lastIndexOf(table);
    return __mock.current.from.mock.results[index].value;
  };
  // (The database hands a numeric column back as text.)
  const stored = { id: 'p1', name: 'Sandy Hook', kind: 'surf', lat: '40.450', lng: '-73.985', position: 1, added_by: null, added_by_name: '' };

  test('the list comes in the club\'s order, with positions as numbers the page can do arithmetic on', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_places', { data: [stored], error: null });
    await expect(result.current.listFishingPlaces()).resolves.toEqual([{ ...stored, lat: 40.45, lng: -73.985 }]);
    expect(builderFor('fishing_places').order.mock.calls).toEqual([['position', { ascending: true }], ['created_at', { ascending: true }]]);
  });

  test('a list that can\'t be read is empty, and says why', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_places', { data: null, error: { message: 'permission denied for table fishing_places' } });
    let rows;
    await act(async () => { rows = await result.current.listFishingPlaces(); });
    expect(rows).toEqual([]);
    expect(result.current.notice).toBe('permission denied for table fishing_places');
  });

  test('adding a place writes it tidied, under this account, to about a hundred metres', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_places', { data: { ...stored, id: 'p2', name: 'Manasquan Inlet', lat: '40.103', lng: '-74.033', position: 1000, added_by: 'user-1', added_by_name: 'Andre' }, error: null });
    let response;
    await act(async () => { response = await result.current.addFishingPlace({ name: '  Manasquan   Inlet ', kind: 'surf', lat: 40.10349271, lng: -74.03266118 }); });
    expect(response.error).toBeNull();
    expect(response.place).toMatchObject({ id: 'p2', name: 'Manasquan Inlet', lat: 40.103, lng: -74.033 });
    // Nothing the club's order or the database's own columns depend on is sent: no position, no id.
    expect(builderFor('fishing_places').insert).toHaveBeenCalledWith({ name: 'Manasquan Inlet', kind: 'surf', lat: 40.103, lng: -74.033, added_by: 'user-1', added_by_name: 'Andre' });
  });

  test('no name, a kind of water the page has no rules for, or nowhere on the map never reaches the database', async () => {
    const result = await setupSignedIn();
    const before = __mock.current.fromCalls.filter((table) => table === 'fishing_places').length;
    expect((await result.current.addFishingPlace({ name: '   ', kind: 'surf', lat: 40, lng: -74 })).error.message).toBe('Give the place a name.');
    expect((await result.current.addFishingPlace({ name: 'The pond', kind: 'pond', lat: 40, lng: -74 })).error.message).toBe('Say what kind of water it is.');
    expect((await result.current.addFishingPlace({ name: 'The pond', kind: 'lake', lat: null, lng: null })).error.message).toBe('Put the pin on the map where the place is.');
    expect((await result.current.addFishingPlace({ name: 'The pond', kind: 'lake', lat: '', lng: '' })).error.message).toMatch(/pin on the map/);
    expect((await result.current.addFishingPlace({ name: 'The pond', kind: 'lake', lat: 95, lng: -74 })).error.message).toMatch(/pin on the map/);
    expect((await result.current.addFishingPlace({ name: 'The pond', kind: 'lake', lat: 'north', lng: -74 })).error.message).toMatch(/pin on the map/);
    expect(__mock.current.fromCalls.filter((table) => table === 'fishing_places').length).toBe(before);
  });

  test('a name longer than the database takes is cut to fit rather than refused', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_places', { data: stored, error: null });
    await act(async () => { await result.current.addFishingPlace({ name: 'N'.repeat(200), kind: 'lake', lat: 40, lng: -74 }); });
    expect(builderFor('fishing_places').insert.mock.calls[0][0].name).toHaveLength(80);
  });

  test('a place that is already on the list says so in plain words', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_places', { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "fishing_places_name_kind_key"' } });
    let response;
    await act(async () => { response = await result.current.addFishingPlace({ name: 'Sandy Hook', kind: 'surf', lat: 40.45, lng: -73.985 }); });
    expect(response.error.message).toBe('That place is already on the club\'s list.');
    expect(response.place).toBeUndefined();
  });

  test('removing a place the database lets go of succeeds; one it keeps says who can', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fishing_places', { data: [{ id: 'p2' }], error: null });
    let response;
    await act(async () => { response = await result.current.removeFishingPlace('p2'); });
    expect(response).toEqual({ error: null });
    expect(builderFor('fishing_places').eq).toHaveBeenCalledWith('id', 'p2');
    __mock.setResponse('fishing_places', { data: [], error: null });
    await act(async () => { response = await result.current.removeFishingPlace('p1'); });
    expect(response.error.message).toBe('Only whoever added a place, or the admin, can remove it.');
  });

  // A river on the list can name the gauge on it (migration 0054).
  describe('a river and its gauge', () => {
    const written = (method) => {
      const calls = __mock.current.from.mock.results.filter((entry, index) => __mock.current.fromCalls[index] === 'fishing_places' && entry.value[method].mock.calls.length);
      return calls[calls.length - 1].value;
    };

    test('a river is added with its gauge; any other water is added without, whatever was sent', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fishing_places', { data: { id: 'p1', name: 'Paulins Kill', kind: 'river', lat: '41', lng: '-74.9', gauge_site_no: '01443500' }, error: null });
      await result.current.addFishingPlace({ name: 'Paulins Kill', kind: 'river', lat: 41, lng: -74.9, gaugeSiteNo: '01443500' });
      expect(written('insert').insert.mock.calls[0][0]).toMatchObject({ kind: 'river', gauge_site_no: '01443500' });

      await result.current.addFishingPlace({ name: 'Swartswood', kind: 'lake', lat: 41, lng: -74.8, gaugeSiteNo: '01443500' });
      expect(written('insert').insert.mock.calls[0][0]).not.toHaveProperty('gauge_site_no');
      await result.current.addFishingPlace({ name: 'Flat Brook', kind: 'river', lat: 41, lng: -74.8 });
      expect(written('insert').insert.mock.calls[0][0]).not.toHaveProperty('gauge_site_no');
    });

    test('pairing a place sets the one column, and hands back the place with its numbers as numbers', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fishing_places', { data: [{ id: 'p1', name: 'Paulins Kill', kind: 'river', lat: '41.000', lng: '-74.900', gauge_site_no: '01443500' }], error: null });
      const response = await result.current.setFishingPlaceGauge('p1', '01443500');
      expect(response).toEqual({ error: null, place: { id: 'p1', name: 'Paulins Kill', kind: 'river', lat: 41, lng: -74.9, gauge_site_no: '01443500' } });
      const builder = written('update');
      expect(builder.update).toHaveBeenCalledWith({ gauge_site_no: '01443500' });
      expect(builder.eq).toHaveBeenCalledWith('id', 'p1');
    });

    test('taking the pairing off writes nothing in its place', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fishing_places', { data: [{ id: 'p1', lat: '41', lng: '-74.9', gauge_site_no: null }], error: null });
      await result.current.setFishingPlaceGauge('p1', '');
      expect(written('update').update).toHaveBeenCalledWith({ gauge_site_no: null });
    });

    test('a place that is somebody else\'s is left as it was, and the caller is told who can', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fishing_places', { data: [], error: null });
      const response = await result.current.setFishingPlaceGauge('p1', '01443500');
      expect(response.error.message).toBe('Only whoever added a place, or the admin, can pair it with a gauge.');
    });

    test('what the database refuses is said in plain words', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fishing_places', { data: null, error: { code: '23503', message: 'violates foreign key constraint' } });
      expect((await result.current.setFishingPlaceGauge('p1', '09999999')).error.message).toBe('That gauge isn\'t on the club\'s list any more.');
      __mock.setResponse('fishing_places', { data: null, error: { code: '23514', message: 'violates check constraint' } });
      expect((await result.current.setFishingPlaceGauge('p1', '01443500')).error.message).toBe('Only a river can be paired with a gauge.');
    });
  });

  test('the crew\'s catches since a day are read from the four tables a catch is logged to, a row each', async () => {
    const result = await setupSignedIn();
    __mock.setResponse('fish_year_catches', { data: [{ user_id: 'a', species: 'Striped Bass', caught_at: '2026-11-28' }], error: null });
    __mock.setResponse('personal_bests', { data: [{ user_id: 'a', species: 'Striped Bass', caught_at: '2026-11-28' }, { user_id: 'b', species: '', caught_at: '2026-11-20' }], error: null });
    __mock.setResponse('tournament_entries', { data: null, error: { message: 'permission denied' } });
    __mock.setResponse('trip_catches', { data: [{ user_id: 'c', species: 'Tautog', caught_at: '2026-11-30T00:00:00Z' }, { user_id: 'c', species: 'Tautog', caught_at: null }], error: null });
    const rows = await result.current.listCrewCatches('2026-11-03');
    expect(rows).toEqual([
      { userId: 'a', species: 'Striped Bass', day: '2026-11-28', source: 'fish_year' },
      { userId: 'a', species: 'Striped Bass', day: '2026-11-28', source: 'best' },
      { userId: 'c', species: 'Tautog', day: '2026-11-30', source: 'trip' },
    ]);
    for (const table of ['fish_year_catches', 'personal_bests', 'tournament_entries', 'trip_catches']) {
      expect(builderFor(table).select).toHaveBeenCalledWith('user_id, species, caught_at');
      expect(builderFor(table).gte).toHaveBeenCalledWith('caught_at', '2026-11-03');
    }
  });

  test('a day that isn\'t one asks nothing', async () => {
    const result = await setupSignedIn();
    const before = __mock.current.fromCalls.length;
    await expect(result.current.listCrewCatches('last month')).resolves.toEqual([]);
    await expect(result.current.listCrewCatches()).resolves.toEqual([]);
    expect(__mock.current.fromCalls.length).toBe(before);
  });
});

describe('passkeys: Face ID, Touch ID or a screen lock instead of the password', () => {
  // The browser the tests run in has no passkey API. This gives it one for a test, and takes
  // it away again.
  function capableBrowser() {
    const hadCredentials = Object.getOwnPropertyDescriptor(window.navigator, 'credentials');
    window.PublicKeyCredential = function PublicKeyCredential() {};
    Object.defineProperty(window.navigator, 'credentials', { configurable: true, value: { get: () => {}, create: () => {} } });
    return () => {
      delete window.PublicKeyCredential;
      if (hadCredentials) Object.defineProperty(window.navigator, 'credentials', hadCredentials); else delete window.navigator.credentials;
    };
  }
  const refusal = (code, more = {}) => ({ name: 'AuthApiError', code, message: `server said ${code}`, status: 422, ...more });
  const closedPrompt = { name: 'NotAllowedError', code: 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY', message: 'The operation either timed out or was not allowed.' };
  let restoreBrowser = () => {};

  beforeEach(() => { window.localStorage.clear(); restoreBrowser = capableBrowser(); });
  afterEach(() => { restoreBrowser(); jest.useRealTimers(); });

  test('nothing is offered until the project has them switched on', async () => {
    const result = await setupSignedIn();
    expect(result.current.passkeysOn).toBe(false);
    expect(result.current.canUsePasskeys).toBe(false);
    // Nothing is asked of the project until a page that offers passkeys asks.
    expect(__mock.authSettingsAsked).toBe(0);
    let on;
    await act(async () => { on = await result.current.checkPasskeys(); });
    expect(on).toBe(false);
    expect(result.current.passkeysOn).toBe(false);
    expect(result.current.canUsePasskeys).toBe(false);
  });

  test('the switch is read from the project\'s public settings, once a visit, and remembered on the device', async () => {
    const result = await setupSignedIn();
    __mock.setAuthSettings({ passkeys_enabled: true });
    let on;
    await act(async () => { on = await result.current.checkPasskeys(); });
    expect(on).toBe(true);
    expect(result.current.passkeysOn).toBe(true);
    expect(result.current.canUsePasskeys).toBe(true);
    await act(async () => { await result.current.checkPasskeys(); await result.current.checkPasskeys(); });
    expect(__mock.authSettingsAsked).toBe(1);
    expect(window.localStorage.getItem('fishyfriends:passkeys-on')).toBe('1');
  });

  test('a device that heard them on last time offers them at once, and stops if they have been switched off since', async () => {
    window.localStorage.setItem('fishyfriends:passkeys-on', '1');
    const result = await setupSignedIn();
    expect(result.current.passkeysOn).toBe(true);
    expect(result.current.canUsePasskeys).toBe(true);
    await act(async () => { await result.current.checkPasskeys(); });
    expect(result.current.passkeysOn).toBe(false);
    expect(window.localStorage.getItem('fishyfriends:passkeys-on')).toBeNull();
  });

  test('settings that couldn\'t be read change nothing, and are asked for again next time', async () => {
    window.localStorage.setItem('fishyfriends:passkeys-on', '1');
    const result = await setupSignedIn();
    __mock.setAuthSettings(null);
    let on;
    await act(async () => { on = await result.current.checkPasskeys(); });
    expect(on).toBe(true);
    expect(result.current.passkeysOn).toBe(true);
    __mock.setAuthSettings({ passkeys_enabled: true });
    await act(async () => { await result.current.checkPasskeys(); });
    expect(__mock.authSettingsAsked).toBe(2);
  });

  test('only exactly "true" switches them on', async () => {
    const result = await setupSignedIn();
    __mock.setAuthSettings({ passkeys_enabled: 'yes', external: { email: true } });
    await act(async () => { await result.current.checkPasskeys(); });
    expect(result.current.passkeysOn).toBe(false);
  });

  test('a browser that can\'t do passkeys isn\'t offered them where the club has them on', async () => {
    restoreBrowser();
    restoreBrowser = () => {};
    const result = await setupSignedIn();
    __mock.setAuthSettings({ passkeys_enabled: true });
    await act(async () => { await result.current.checkPasskeys(); });
    expect(result.current.passkeysOn).toBe(true);
    expect(result.current.canUsePasskeys).toBe(false);
  });

  test('signing in with one asks Supabase, with no email typed, and notes that this device has one', async () => {
    __mock.reset();
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    let response;
    await act(async () => { response = await result.current.signInWithPasskey(); });
    expect(response).toEqual({ error: null });
    expect(__mock.current.auth.signInWithPasskey).toHaveBeenCalledWith();
    expect(__mock.current.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('fishyfriends:passkey-here')).toBe('1');
  });

  test('a prompt the member closed is reported as that, quietly, and nothing is remembered', async () => {
    __mock.reset();
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    __mock.current.auth.signInWithPasskey.mockResolvedValue({ data: null, error: closedPrompt });
    let response;
    await act(async () => { response = await result.current.signInWithPasskey(); });
    expect(response.cancelled).toBe(true);
    expect(response.error.message).toBe('No passkey was used. Try again, or sign in with your password.');
    expect(window.localStorage.getItem('fishyfriends:passkey-here')).toBeNull();
  });

  test('an answer with no session in it is a failure, not a sign-in', async () => {
    __mock.reset();
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    __mock.current.auth.signInWithPasskey.mockResolvedValue({ data: { session: null, user: null }, error: null });
    let response;
    await act(async () => { response = await result.current.signInWithPasskey(); });
    expect(response.error.message).toBe('That didn\'t work. Sign in with your password.');
    expect(window.localStorage.getItem('fishyfriends:passkey-here')).toBeNull();
  });

  test('a client that throws instead of answering is caught and worded like any other failure', async () => {
    __mock.reset();
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    __mock.current.auth.signInWithPasskey.mockRejectedValue(new Error('Passkey support is experimental and must be enabled'));
    let response;
    await act(async () => { response = await result.current.signInWithPasskey(); });
    expect(response.error.message).toBe('That didn\'t work. Sign in with your password.');
  });

  test('the project answering that passkeys are off stops them being offered, there and then', async () => {
    window.localStorage.setItem('fishyfriends:passkeys-on', '1');
    __mock.reset();
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.canUsePasskeys).toBe(true);
    __mock.current.auth.signInWithPasskey.mockResolvedValue({ data: null, error: refusal('passkey_disabled') });
    let response;
    await act(async () => { response = await result.current.signInWithPasskey(); });
    expect(response.error.message).toMatch(/isn't switched on for the club right now/);
    expect(result.current.passkeysOn).toBe(false);
    expect(result.current.canUsePasskeys).toBe(false);
    expect(window.localStorage.getItem('fishyfriends:passkeys-on')).toBeNull();
  });

  test('a passkey that is no longer on the account: the device stops saying it has one', async () => {
    window.localStorage.setItem('fishyfriends:passkey-here', '1');
    __mock.reset();
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    __mock.current.auth.signInWithPasskey.mockResolvedValue({ data: null, error: refusal('webauthn_credential_not_found') });
    let response;
    await act(async () => { response = await result.current.signInWithPasskey(); });
    expect(response.error.message).toMatch(/isn't on your account any more/);
    expect(response.cancelled).toBe(false);
    expect(window.localStorage.getItem('fishyfriends:passkey-here')).toBeNull();
  });

  test('the account\'s passkeys come newest first', async () => {
    const result = await setupSignedIn();
    __mock.current.auth.passkey.list.mockResolvedValue({ data: [
      { id: 'pk-old', friendly_name: 'Laptop', created_at: '2026-01-05T12:00:00Z' },
      { id: 'pk-new', friendly_name: 'iCloud Keychain', created_at: '2026-11-20T12:00:00Z', last_used_at: '2026-11-27T12:00:00Z' },
    ], error: null });
    const response = await result.current.listPasskeys();
    expect(response.error).toBeNull();
    expect(response.passkeys.map((passkey) => passkey.id)).toEqual(['pk-new', 'pk-old']);
  });

  test('a list that can\'t be read is an error, not an empty list', async () => {
    const result = await setupSignedIn();
    __mock.current.auth.passkey.list.mockResolvedValue({ data: null, error: refusal('unexpected_failure', { status: 500 }) });
    const response = await result.current.listPasskeys();
    expect(response.passkeys).toBeNull();
    expect(response.error.message).toBe('Your passkeys couldn\'t be read. Try again in a moment.');
  });

  test('adding one checks the current password first, then asks the device', async () => {
    const result = await setupSignedIn();
    let response;
    await act(async () => { response = await result.current.addPasskey('old-password-1'); });
    expect(__mock.current.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'andre@example.com', password: 'old-password-1' });
    expect(__mock.current.auth.registerPasskey).toHaveBeenCalledTimes(1);
    // The password is checked before the device is asked for anything.
    expect(__mock.current.auth.signInWithPassword.mock.invocationCallOrder[0]).toBeLessThan(__mock.current.auth.registerPasskey.mock.invocationCallOrder[0]);
    expect(response).toEqual({ error: null, passwordOk: true, passkey: { id: 'passkey-new', friendly_name: 'iCloud Keychain', created_at: '2026-11-28T15:00:00Z' } });
    expect(window.localStorage.getItem('fishyfriends:passkey-here')).toBe('1');
  });

  test('with the wrong password nothing is added and the device is never asked', async () => {
    const result = await setupSignedIn();
    __mock.current.auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } });
    let response;
    await act(async () => { response = await result.current.addPasskey('not-it'); });
    expect(response.error.message).toBe('That isn\'t your current password.');
    expect(response.passwordOk).toBeUndefined();
    expect(__mock.current.auth.registerPasskey).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('fishyfriends:passkey-here')).toBeNull();
  });

  test('with no password, and none checked a moment ago, it asks for one', async () => {
    const result = await setupSignedIn();
    let response;
    await act(async () => { response = await result.current.addPasskey(''); });
    expect(response).toMatchObject({ needsPassword: true });
    expect(response.error.message).toBe('Type your current password.');
    expect(__mock.current.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(__mock.current.auth.registerPasskey).not.toHaveBeenCalled();
  });

  test('a second try within five minutes needs no password; after that, or after a passkey was added, it does', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-28T15:00:00Z'));
    const result = await setupSignedIn();
    __mock.current.auth.registerPasskey.mockResolvedValue({ data: null, error: closedPrompt });
    let response;
    await act(async () => { response = await result.current.addPasskey('old-password-1'); });
    expect(response).toMatchObject({ cancelled: true, passwordOk: true });
    expect(response.error.message).toBe('No passkey was added. Nothing has changed.');

    // Four minutes on: straight to the device.
    jest.setSystemTime(new Date('2026-11-28T15:04:00Z'));
    await act(async () => { response = await result.current.addPasskey(''); });
    expect(response).toMatchObject({ cancelled: true, passwordOk: true });
    expect(__mock.current.auth.signInWithPassword).toHaveBeenCalledTimes(1);
    expect(__mock.current.auth.registerPasskey).toHaveBeenCalledTimes(2);

    // Six minutes on from the check: the password again.
    jest.setSystemTime(new Date('2026-11-28T15:06:00Z'));
    await act(async () => { response = await result.current.addPasskey(''); });
    expect(response).toMatchObject({ needsPassword: true });
    expect(__mock.current.auth.registerPasskey).toHaveBeenCalledTimes(2);

    // And one check adds one passkey: after a success the next one asks afresh.
    __mock.current.auth.registerPasskey.mockResolvedValue({ data: { id: 'pk-9', friendly_name: 'Laptop', created_at: '2026-11-28T15:07:00Z' }, error: null });
    await act(async () => { response = await result.current.addPasskey('old-password-1'); });
    expect(response.error).toBeNull();
    await act(async () => { response = await result.current.addPasskey(''); });
    expect(response).toMatchObject({ needsPassword: true });
  });

  test('a checked password is no use to the next account to sign in on the same tab', async () => {
    const result = await setupSignedIn();
    __mock.current.auth.registerPasskey.mockResolvedValue({ data: null, error: closedPrompt });
    await act(async () => { await result.current.addPasskey('old-password-1'); });
    // Somebody else signs in here before the five minutes are up.
    const listener = __mock.current.auth.onAuthStateChange.mock.calls[0][0];
    await act(async () => { await listener('SIGNED_IN', { user: { id: 'user-2', email: 'marta@example.com' } }); });
    await waitFor(() => expect(result.current.user.id).toBe('user-2'));
    let response;
    await act(async () => { response = await result.current.addPasskey(''); });
    expect(response).toMatchObject({ needsPassword: true });
    expect(__mock.current.auth.registerPasskey).toHaveBeenCalledTimes(1);
    // Their own password opens it for them.
    await act(async () => { response = await result.current.addPasskey('martas-password-1'); });
    expect(__mock.current.auth.signInWithPassword).toHaveBeenLastCalledWith({ email: 'marta@example.com', password: 'martas-password-1' });
    expect(response).toMatchObject({ passwordOk: true });
  });

  test('a refusal from the server after the password was right keeps the password checked', async () => {
    const result = await setupSignedIn();
    __mock.current.auth.registerPasskey.mockResolvedValue({ data: null, error: refusal('too_many_passkeys') });
    let response;
    await act(async () => { response = await result.current.addPasskey('old-password-1'); });
    expect(response).toMatchObject({ cancelled: false, passwordOk: true });
    expect(response.error.message).toMatch(/as many passkeys as one account can have/);
    expect(window.localStorage.getItem('fishyfriends:passkey-here')).toBeNull();
  });

  test('a name is tidied and cut to what the form allows, and an empty one is refused before anything is sent', async () => {
    const result = await setupSignedIn();
    let response;
    await act(async () => { response = await result.current.renamePasskey('pk-1', `  My   iPhone ${'x'.repeat(200)}`); });
    const sent = __mock.current.auth.passkey.update.mock.calls[0][0];
    expect(sent.passkeyId).toBe('pk-1');
    expect(sent.friendlyName).toHaveLength(80);
    expect(sent.friendlyName.startsWith('My iPhone x')).toBe(true);
    expect(response.error).toBeNull();
    expect(response.passkey).toMatchObject({ id: 'pk-1', friendly_name: sent.friendlyName });
    await act(async () => { response = await result.current.renamePasskey('pk-1', '   '); });
    expect(response.error.message).toMatch(/Give it a name/);
    expect(__mock.current.auth.passkey.update).toHaveBeenCalledTimes(1);
  });

  test('a rename the server refuses says so', async () => {
    const result = await setupSignedIn();
    __mock.current.auth.passkey.update.mockResolvedValue({ data: null, error: refusal('unexpected_failure', { status: 500 }) });
    let response;
    await act(async () => { response = await result.current.renamePasskey('pk-1', 'My iPhone'); });
    expect(response.error.message).toBe('The name couldn\'t be saved. Try again in a moment.');
  });

  test('removing one takes it off the account; the device forgets it has one only when it was the last', async () => {
    window.localStorage.setItem('fishyfriends:passkey-here', '1');
    const result = await setupSignedIn();
    let response;
    await act(async () => { response = await result.current.removePasskey('pk-1'); });
    expect(response).toEqual({ error: null });
    expect(__mock.current.auth.passkey.delete).toHaveBeenCalledWith({ passkeyId: 'pk-1' });
    expect(window.localStorage.getItem('fishyfriends:passkey-here')).toBe('1');
    await act(async () => { response = await result.current.removePasskey('pk-2', { last: true }); });
    expect(window.localStorage.getItem('fishyfriends:passkey-here')).toBeNull();
  });

  test('a removal the server refuses changes nothing on the device', async () => {
    window.localStorage.setItem('fishyfriends:passkey-here', '1');
    const result = await setupSignedIn();
    __mock.current.auth.passkey.delete.mockResolvedValue({ data: null, error: refusal('unexpected_failure', { status: 500 }) });
    let response;
    await act(async () => { response = await result.current.removePasskey('pk-1', { last: true }); });
    expect(response.error.message).toBe('The passkey couldn\'t be removed. Try again in a moment.');
    expect(window.localStorage.getItem('fishyfriends:passkey-here')).toBe('1');
  });

  test('signed out, there are no passkeys to list, add, rename or remove', async () => {
    __mock.reset();
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(await result.current.listPasskeys()).toEqual({ passkeys: [], error: null });
    expect((await result.current.addPasskey('old-password-1')).error.message).toBe('Sign in first.');
    expect((await result.current.renamePasskey('pk-1', 'x')).error.message).toBe('Sign in first.');
    expect((await result.current.removePasskey('pk-1')).error.message).toBe('Sign in first.');
    expect(__mock.current.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(__mock.current.auth.registerPasskey).not.toHaveBeenCalled();
    expect(__mock.current.auth.passkey.list).not.toHaveBeenCalled();
  });
});

// Spot caught (migration 0050): where a catch's photo says it was taken. Who may read a spot
// is the database's to decide (supabase/security/attack-tests.mjs); what is tested here is
// what this code asks it for and writes to it.
describe('spot caught (where a catch\'s photo says it was taken)', () => {
  const photo = () => new File(['bytes'], 'fish.jpg', { type: 'image/jpeg' });
  const place = { lat: 40.4612, lng: -73.9977 };
  const builders = (table) => __mock.current.fromCalls.map((name, index) => (name === table ? __mock.current.from.mock.results[index].value : null)).filter(Boolean);
  const savedSpot = (more = {}) => ({ data: { id: 'spot-1', user_id: 'user-1', lat: 40.4612, lng: -73.9977, is_private: false, ...more }, error: null });

  async function signedInWithBests(bests, spots = null) {
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: bests, error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    if (spots) __mock.setResponse('catch_spots', { data: spots, error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.personalBests).toHaveLength(bests.length));
    return result;
  }

  describe('saving one with a catch', () => {
    test('a Fish Year catch with a photo keeps the spot handed over, shared unless said otherwise', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1', species: 'Striped Bass' }, error: null }]);
      __mock.setResponse('catch_spots', savedSpot());

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Striped Bass', caughtAt: '2026-06-12', file: photo(), spot: { ...place, isPrivate: false } });

      expect(response.error).toBeNull();
      const [spots] = builders('catch_spots');
      expect(spots.insert).toHaveBeenCalledWith({ user_id: 'user-1', fish_year_catch_id: 'fy-1', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false });
      // The catch comes back with its spot on it, for the page that is showing the board.
      expect(response.catchEntry).toEqual({ id: 'fy-1', species: 'Striped Bass', spot: { id: 'spot-1', user_id: 'user-1', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false } });
      expect(response.spotFailed).toBeUndefined();
    });

    test('a rough spot is snapped to its grid point before it is sent, whatever the form handed over', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1', species: 'Cod' }, error: null }]);
      __mock.setResponse('catch_spots', { data: { id: 'spot-1', user_id: 'user-1', lat: 40.46, lng: -74, is_private: false, is_rough: true }, error: null });

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), spot: { ...place, isPrivate: false, isRough: true } });

      // The exact place never leaves the phone.
      expect(builders('catch_spots')[0].insert).toHaveBeenCalledWith({ user_id: 'user-1', fish_year_catch_id: 'fy-1', lat: 40.46, lng: -74, is_private: false, is_rough: true });
      expect(response.catchEntry.spot).toEqual({ id: 'spot-1', user_id: 'user-1', lat: 40.46, lng: -74, is_private: false, is_rough: true });
    });

    test('kept private when the poster says so', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);
      __mock.setResponse('catch_spots', savedSpot({ is_private: true }));

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), spot: { ...place, isPrivate: true } });

      expect(builders('catch_spots')[0].insert).toHaveBeenCalledWith(expect.objectContaining({ is_private: true }));
      expect(response.catchEntry.spot.is_private).toBe(true);
    });

    test('a position is rounded to five decimal places before it is sent', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);
      __mock.setResponse('catch_spots', savedSpot());

      await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), spot: { lat: 40.123456789, lng: -74.987654321 } });

      expect(builders('catch_spots')[0].insert).toHaveBeenCalledWith(expect.objectContaining({ lat: 40.12346, lng: -74.98765 }));
    });

    test('a spot comes off a photo: with no photo, none is saved whatever is handed over', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', spot: { ...place, isPrivate: false } });

      expect(response.error).toBeNull();
      expect(__mock.current.fromCalls).not.toContain('catch_spots');
      expect(response.catchEntry).toEqual({ id: 'fy-1' });
    });

    test('with no spot handed over, or one that is no position, nothing is saved', async () => {
      const result = await setupSignedIn();
      for (const spot of [null, undefined, { lat: 0, lng: 0 }, { lat: 91, lng: 10 }, { lat: 'north', lng: 'west' }]) {
        __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);
        // eslint-disable-next-line no-await-in-loop
        const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), spot });
        expect(response.error).toBeNull();
        expect(response.spotFailed).toBeUndefined();
      }
      expect(__mock.current.fromCalls).not.toContain('catch_spots');
    });

    test('a spot that can\'t be saved never fails the catch: the catch is in, and the form is told', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);
      __mock.setResponse('catch_spots', { data: null, error: new Error('permission denied for table catch_spots') });

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), spot: { ...place, isPrivate: true } });

      expect(response.error).toBeNull();
      expect(response.catchEntry).toEqual({ id: 'fy-1' });
      expect(response.spotFailed).toBe(true);
    });

    test('a catch that isn\'t logged leaves no spot behind', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: null, error: new Error('db is down') }]);

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), spot: { ...place } });

      expect(response.error.message).toBe('db is down');
      expect(__mock.current.fromCalls).not.toContain('catch_spots');
    });

    test('a tournament entry and a trip catch each keep it under their own column', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('tournament_entries', { data: { id: 'entry-1' }, error: null });
      __mock.setResponse('trip_catches', { data: { id: 'tc-1' }, error: null });
      __mock.setResponse('catch_spots', savedSpot());

      const entered = await result.current.submitTournamentEntry({ tournamentId: 't1', species: 'Fluke', size: 22, caughtAt: '2026-06-12', file: photo(), spot: { ...place, isPrivate: false } });
      const onTrip = await result.current.logTripCatch({ tripId: 'trip-1', species: 'Fluke', lengthIn: 22, caughtAt: '2026-06-12', file: photo(), spot: { ...place, isPrivate: false } });

      const [first, second] = builders('catch_spots');
      expect(first.insert).toHaveBeenCalledWith({ user_id: 'user-1', tournament_entry_id: 'entry-1', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false });
      expect(second.insert).toHaveBeenCalledWith({ user_id: 'user-1', trip_catch_id: 'tc-1', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false });
      expect(entered.entry.spot).toEqual(expect.objectContaining(place));
      expect(onTrip.tripCatch.spot).toEqual(expect.objectContaining(place));
    });
  });

  describe('a personal best', () => {
    test('a new best with a photo keeps its spot, and the best in hand carries it', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('personal_bests', { data: { id: 'pb-new', species: 'Striped Bass' }, error: null });
      __mock.setResponse('catch_spots', savedSpot());

      const response = await act(async () => result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '38 in', caughtAt: '2026-06-12', file: photo(), spot: { ...place, isPrivate: false } }));

      const [spots] = builders('catch_spots');
      expect(spots.insert).toHaveBeenCalledWith({ user_id: 'user-1', personal_best_id: 'pb-new', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false });
      // A first best has nothing to take off first.
      expect(spots.delete).not.toHaveBeenCalled();
      expect(response.bestEntry.spot).toEqual({ id: 'spot-1', user_id: 'user-1', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false });
      await waitFor(() => expect(result.current.personalBests.find((best) => best.id === 'pb-new').spot).toEqual(expect.objectContaining(place)));
    });

    test('beaten with a new photo, the old photo\'s spot goes before the new one is put on', async () => {
      const result = await signedInWithBests([{ id: 'pb-1', species: 'Striped Bass', size_label: '30 in', photo_url: '' }], [{ id: 'spot-old', user_id: 'user-1', personal_best_id: 'pb-1', lat: 39.5, lng: -74.5, is_private: true, is_rough: false }]);
      await waitFor(() => expect(result.current.personalBests[0].spot).toEqual({ id: 'spot-old', user_id: 'user-1', lat: 39.5, lng: -74.5, is_private: true, is_rough: false }));
      const before = builders('catch_spots').length;

      __mock.setResponse('personal_bests', { data: { id: 'pb-1', species: 'Striped Bass', size_label: '40 in' }, error: null });
      __mock.setResponse('catch_spots', [{ data: null, error: null }, savedSpot({ id: 'spot-new' })]);
      await act(async () => { await result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '40 in', caughtAt: '2026-07-01', file: photo(), spot: { ...place, isPrivate: false } }); });

      const [removal, addition] = builders('catch_spots').slice(before);
      expect(removal.delete).toHaveBeenCalled();
      expect(removal.eq).toHaveBeenCalledWith('personal_best_id', 'pb-1');
      expect(removal.eq).toHaveBeenCalledWith('user_id', 'user-1');
      expect(addition.insert).toHaveBeenCalledWith({ user_id: 'user-1', personal_best_id: 'pb-1', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false });
      await waitFor(() => expect(result.current.personalBests[0].spot).toEqual({ id: 'spot-new', user_id: 'user-1', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false }));
    });

    test('beaten with a new photo that says nothing of where, the old spot still goes', async () => {
      const result = await signedInWithBests([{ id: 'pb-1', species: 'Striped Bass', size_label: '30 in', photo_url: '' }], [{ id: 'spot-old', user_id: 'user-1', personal_best_id: 'pb-1', lat: 39.5, lng: -74.5, is_private: false, is_rough: false }]);
      await waitFor(() => expect(result.current.personalBests[0].spot).toBeTruthy());
      const before = builders('catch_spots').length;

      __mock.setResponse('personal_bests', { data: { id: 'pb-1', species: 'Striped Bass', size_label: '40 in' }, error: null });
      __mock.setResponse('catch_spots', { data: null, error: null });
      await act(async () => { await result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '40 in', caughtAt: '2026-07-01', file: photo(), spot: null }); });

      const after = builders('catch_spots').slice(before);
      expect(after).toHaveLength(1);
      expect(after[0].delete).toHaveBeenCalled();
      expect(after[0].insert).not.toHaveBeenCalled();
      await waitFor(() => expect(result.current.personalBests[0].size_label).toBe('40 in'));
      expect(result.current.personalBests[0].spot).toBeUndefined();
    });

    test('saved again with no new photo, it keeps the photo it had and the spot that came with it', async () => {
      const result = await signedInWithBests([{ id: 'pb-1', species: 'Striped Bass', size_label: '30 in', photo_url: '' }], [{ id: 'spot-old', user_id: 'user-1', personal_best_id: 'pb-1', lat: 39.5, lng: -74.5, is_private: true, is_rough: false }]);
      await waitFor(() => expect(result.current.personalBests[0].spot).toBeTruthy());
      const before = builders('catch_spots').length;

      __mock.setResponse('personal_bests', { data: { id: 'pb-1', species: 'Striped Bass', size_label: '31 in' }, error: null });
      const response = await act(async () => result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '31 in', caughtAt: '2026-07-01' }));

      expect(builders('catch_spots')).toHaveLength(before);
      expect(response.bestEntry.spot).toEqual({ id: 'spot-old', user_id: 'user-1', lat: 39.5, lng: -74.5, is_private: true, is_rough: false });
      await waitFor(() => expect(result.current.personalBests[0]).toEqual({ id: 'pb-1', species: 'Striped Bass', size_label: '31 in', spot: { id: 'spot-old', user_id: 'user-1', lat: 39.5, lng: -74.5, is_private: true, is_rough: false } }));
    });
  });

  describe('reading them back', () => {
    const rows = [{ id: 'fy-1', user_id: 'user-2', species: 'Fluke' }, { id: 'fy-2', user_id: 'user-1', species: 'Cod' }];

    test('the Fish Year board asks for the spots on its catches, and each lands on its own catch', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', { data: rows, error: null });
      __mock.setResponse('catch_spots', { data: [{ id: 's1', user_id: 'user-2', fish_year_catch_id: 'fy-1', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false }], error: null });
      const before = builders('catch_spots').length;

      const board = await result.current.listFishYearCatches(2026, { spots: true });

      const [asked] = builders('catch_spots').slice(before);
      expect(asked.select).toHaveBeenCalledWith('id, user_id, fish_year_catch_id, lat, lng, is_private, is_rough');
      expect(asked.in).toHaveBeenCalledWith('fish_year_catch_id', ['fy-1', 'fy-2']);
      // Nothing here asks for only the shared ones, or only this account's: which spots come
      // back is the database's to decide, so this code can't get it wrong.
      expect(asked.eq).not.toHaveBeenCalled();
      expect(board[0].spot).toEqual({ id: 's1', user_id: 'user-2', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false });
      expect(board[1]).toEqual(rows[1]);
    });

    test('Home and Profile read the same catches without asking for spots at all', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', { data: rows, error: null });
      const before = builders('catch_spots').length;

      await expect(result.current.listFishYearCatches(2026)).resolves.toEqual(rows);

      expect(builders('catch_spots')).toHaveLength(before);
    });

    test('a long board is asked about eighty catches at a time', async () => {
      const result = await setupSignedIn();
      const many = Array.from({ length: 170 }, (_, index) => ({ id: `fy-${index}`, user_id: 'user-2' }));
      __mock.setResponse('fish_year_catches', { data: many, error: null });
      __mock.setResponse('catch_spots', { data: [], error: null });
      const before = builders('catch_spots').length;

      await result.current.listFishYearCatches(2026, { spots: true });

      const asked = builders('catch_spots').slice(before);
      expect(asked.map((builder) => builder.in.mock.calls[0][1].length)).toEqual([80, 80, 10]);
    });

    test('spots that can\'t be read cost the board nothing but the spots', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', { data: rows, error: null });
      __mock.setResponse('catch_spots', { data: null, error: new Error('relation "catch_spots" does not exist') });
      await expect(result.current.listFishYearCatches(2026, { spots: true })).resolves.toEqual(rows);

      __mock.setResponse('catch_spots', () => { throw new Error('offline'); });
      await expect(result.current.listFishYearCatches(2026, { spots: true })).resolves.toEqual(rows);
    });

    test('an empty board asks for no spots', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', { data: [], error: null });
      const before = builders('catch_spots').length;

      await expect(result.current.listFishYearCatches(2026, { spots: true })).resolves.toEqual([]);

      expect(builders('catch_spots')).toHaveLength(before);
    });

    test('the Crew page\'s bests, a tournament\'s entries and a trip\'s catches each bring theirs', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('profiles', { data: [fakeProfileRow, { id: 'user-2', display_name: 'Kevin' }], error: null });
      __mock.setResponse('personal_bests', { data: [{ id: 'pb-2', user_id: 'user-2', species: 'Steelhead' }], error: null });
      __mock.setResponse('tournament_entries', { data: [{ id: 'entry-1', user_id: 'user-2' }], error: null });
      __mock.setResponse('trip_catches', { data: [{ id: 'tc-1', user_id: 'user-2' }], error: null });
      __mock.setResponse('catch_spots', { data: [
        { id: 's-pb', user_id: 'user-2', personal_best_id: 'pb-2', lat: 41, lng: -72, is_private: false, is_rough: false },
        { id: 's-entry', user_id: 'user-2', tournament_entry_id: 'entry-1', lat: 41.5, lng: -72.5, is_private: false, is_rough: false },
        { id: 's-trip', user_id: 'user-2', trip_catch_id: 'tc-1', lat: 42, lng: -73, is_private: false, is_rough: false },
      ], error: null });
      const before = builders('catch_spots').length;

      const roster = await result.current.listAnglers({ spots: true });
      const entries = await result.current.listTournamentEntries('t1', { spots: true });
      const tripCatches = await result.current.listTripCatches('trip-1');

      expect(roster.find((entry) => entry.profile.id === 'user-2').personalBests[0].spot).toEqual({ id: 's-pb', user_id: 'user-2', lat: 41, lng: -72, is_private: false, is_rough: false });
      expect(entries[0].spot.id).toBe('s-entry');
      expect(tripCatches[0].spot.id).toBe('s-trip');
      expect(builders('catch_spots').slice(before).map((builder) => builder.in.mock.calls[0][0])).toEqual(['personal_best_id', 'tournament_entry_id', 'trip_catch_id']);
    });

    test('the roster a map invitation reads, and Home\'s look at who has entered, ask for none', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('profiles', { data: [fakeProfileRow], error: null });
      __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', user_id: 'user-1', species: 'Cod' }], error: null });
      __mock.setResponse('tournament_entries', { data: [{ id: 'entry-1', user_id: 'user-2' }], error: null });
      const before = builders('catch_spots').length;

      await result.current.listAnglers();
      await result.current.listTournamentEntries('t1');

      expect(builders('catch_spots')).toHaveLength(before);
    });
  });

  describe('changing one afterwards', () => {
    const mine = { id: 'spot-1', user_id: 'user-1', ...place, is_private: false, is_rough: false };

    test('making a spot private makes it private wherever this account posted from that place', async () => {
      const result = await signedInWithBests([{ id: 'pb-1', species: 'Cod' }, { id: 'pb-2', species: 'Fluke' }], [
        { id: 'spot-1', user_id: 'user-1', personal_best_id: 'pb-1', ...place, is_private: false, is_rough: false },
        { id: 'spot-2', user_id: 'user-1', personal_best_id: 'pb-2', lat: 39.5, lng: -74.5, is_private: false, is_rough: false },
      ]);
      await waitFor(() => expect(result.current.personalBests[0].spot).toBeTruthy());
      const before = builders('catch_spots').length;
      __mock.setResponse('catch_spots', { data: [{ id: 'spot-1' }, { id: 'spot-7' }], error: null });

      const response = await act(async () => result.current.setCatchSpotPrivate(mine, true));

      const [write] = builders('catch_spots').slice(before);
      expect(write.update).toHaveBeenCalledWith({ is_private: true });
      // By the place, not by one row's id; and only ever this account's own.
      expect(write.eq.mock.calls).toEqual([['user_id', 'user-1'], ['lat', 40.4612], ['lng', -73.9977], ['is_rough', false]]);
      expect(response).toEqual({ error: null, change: { userId: 'user-1', lat: 40.4612, lng: -73.9977, isRough: false, isPrivate: true }, count: 2 });
      // The bests this account holds follow: the one from that place, and not the other.
      await waitFor(() => expect(result.current.personalBests[0].spot.is_private).toBe(true));
      expect(result.current.personalBests[1].spot.is_private).toBe(false);
    });

    test('sharing it again is the same write the other way', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('catch_spots', { data: [{ id: 'spot-1' }], error: null });

      const response = await act(async () => result.current.setCatchSpotPrivate({ ...mine, is_private: true, is_rough: false }, false));

      expect(builders('catch_spots').pop().update).toHaveBeenCalledWith({ is_private: false });
      expect(response.change).toEqual({ userId: 'user-1', lat: 40.4612, lng: -73.9977, isRough: false, isPrivate: false });
    });

    test('taking a spot off takes it off every catch from that place', async () => {
      const result = await signedInWithBests([{ id: 'pb-1', species: 'Cod' }], [{ id: 'spot-1', user_id: 'user-1', personal_best_id: 'pb-1', ...place, is_private: false, is_rough: false }]);
      await waitFor(() => expect(result.current.personalBests[0].spot).toBeTruthy());
      const before = builders('catch_spots').length;
      __mock.setResponse('catch_spots', { data: [{ id: 'spot-1' }], error: null });

      const response = await act(async () => result.current.removeCatchSpot(mine));

      const [write] = builders('catch_spots').slice(before);
      expect(write.delete).toHaveBeenCalled();
      expect(write.update).not.toHaveBeenCalled();
      expect(write.eq.mock.calls).toEqual([['user_id', 'user-1'], ['lat', 40.4612], ['lng', -73.9977], ['is_rough', false]]);
      expect(response.change).toEqual({ userId: 'user-1', lat: 40.4612, lng: -73.9977, isRough: false, removed: true });
      await waitFor(() => expect(result.current.personalBests[0].spot).toBeUndefined());
    });

    test('somebody else\'s spot is asked about as this account\'s own, so the database changes nothing, and that is said', async () => {
      const result = await setupSignedIn();
      // (What comes back when no row of this account's matches: nothing.)
      __mock.setResponse('catch_spots', { data: [], error: null });

      const response = await act(async () => result.current.setCatchSpotPrivate({ id: 'spot-9', user_id: 'user-2', ...place, is_private: true, is_rough: false }, false));

      expect(builders('catch_spots').pop().eq).toHaveBeenCalledWith('user_id', 'user-1');
      expect(response.error.message).toMatch(/couldn't be changed/);
      expect(response.change).toBeUndefined();
    });

    test('a refusal from the database is handed back as it is', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('catch_spots', { data: null, error: new Error('permission denied') });

      await expect(result.current.removeCatchSpot(mine)).resolves.toEqual({ error: expect.objectContaining({ message: 'permission denied' }) });
    });

    test('something that is not a spot is turned away before anything is asked', async () => {
      const result = await setupSignedIn();
      const before = builders('catch_spots').length;

      expect((await result.current.setCatchSpotPrivate(null, true)).error.message).toMatch(/no position/);
      expect((await result.current.removeCatchSpot({ lat: 0, lng: 0 })).error.message).toMatch(/no position/);

      expect(builders('catch_spots')).toHaveLength(before);
    });
  });

  test('own bests carry their spots from sign-in, for the cards on Profile', async () => {
    const result = await signedInWithBests([{ id: 'pb-1', species: 'Cod' }], [{ id: 'spot-1', user_id: 'user-1', personal_best_id: 'pb-1', ...place, is_private: true, is_rough: false }]);
    await waitFor(() => expect(result.current.personalBests[0].spot).toEqual({ id: 'spot-1', user_id: 'user-1', lat: 40.4612, lng: -73.9977, is_private: true, is_rough: false }));
  });

  test('the app\'s first screen is not held for them: the bests are in hand before their spots have been read', async () => {
    let answer;
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', species: 'Cod' }], error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    __mock.setResponse('catch_spots', () => new Promise((resolve) => { answer = resolve; }));
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.personalBests).toEqual([{ id: 'pb-1', species: 'Cod' }]);

    await act(async () => { answer({ data: [{ id: 'spot-1', user_id: 'user-1', personal_best_id: 'pb-1', ...place, is_private: false, is_rough: false }], error: null }); });
    await waitFor(() => expect(result.current.personalBests[0].spot).toEqual(expect.objectContaining(place)));
  });

  test('spots that arrive after the account has signed out are put on nothing', async () => {
    let answer;
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', species: 'Cod' }], error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    __mock.setResponse('catch_spots', () => new Promise((resolve) => { answer = resolve; }));
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.personalBests).toHaveLength(1));

    const [, onChange] = [null, __mock.current.auth.onAuthStateChange.mock.calls[0][0]];
    await act(async () => { await onChange('SIGNED_OUT', null); });
    expect(result.current.personalBests).toEqual([]);

    await act(async () => { answer({ data: [{ id: 'spot-1', user_id: 'user-1', personal_best_id: 'pb-1', ...place, is_private: true, is_rough: false }], error: null }); });
    expect(result.current.personalBests).toEqual([]);
  });
});

describe('catch weather (what it was doing where a catch\'s photo was taken)', () => {
  const photo = () => new File(['bytes'], 'fish.jpg', { type: 'image/jpeg' });
  const builders = (table) => __mock.current.fromCalls.map((name, index) => (name === table ? __mock.current.from.mock.results[index].value : null)).filter(Boolean);
  // What the form hands over: Open-Meteo's answer for the photo's place and hour, as utils/catchWeather.js shapes it.
  const weather = { day: '2026-06-12', hour: 9, tempF: 71.4, highF: 77, lowF: 68.1, windMph: 18, gustMph: 22.1, windDir: 337, cloudPct: 0, code: 0, rainIn: 0.37, pressureHpa: 1017.3, pressureChange: -1.2 };
  const record = weatherToRow(weather);
  // (The database hands a numeric back as text.)
  const kept = (more = {}) => ({ data: { id: 'w-1', user_id: 'user-1', ...record, temp_f: '71.4', low_f: '68.1', pressure_hpa: '1017.3', ...more }, error: null });
  const asRead = { ...cleanWeather(weather), id: 'w-1', user_id: 'user-1' };

  async function signedInWithBests(bests, records = null) {
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: bests, error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    if (records) __mock.setResponse('catch_weather', { data: records, error: null });
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.personalBests).toHaveLength(bests.length));
    return result;
  }

  describe('saving it with a catch', () => {
    test('a Fish Year catch with a photo keeps the weather handed over, beside the catch', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1', species: 'Striped Bass' }, error: null }]);
      __mock.setResponse('catch_weather', kept());

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Striped Bass', caughtAt: '2026-06-12', file: photo(), weather });

      expect(response.error).toBeNull();
      const [saved] = builders('catch_weather');
      expect(saved.insert).toHaveBeenCalledWith({
        user_id: 'user-1', fish_year_catch_id: 'fy-1', observed_on: '2026-06-12', observed_hour: 9, temp_f: 71.4, high_f: 77, low_f: 68.1,
        wind_mph: 18, gust_mph: 22.1, wind_dir: 337, cloud_pct: 0, weather_code: 0, rain_in: 0.37, pressure_hpa: 1017.3, pressure_change: -1.2,
      });
      expect(saved.select).toHaveBeenCalledWith(WEATHER_COLUMNS);
      // No place is in it: nothing of where the photo was taken goes into this table.
      expect(Object.keys(saved.insert.mock.calls[0][0]).filter((column) => /lat|lng|place|position/.test(column))).toEqual([]);
      // The catch comes back with its weather on it, for the page that is showing the board.
      expect(response.catchEntry).toEqual({ id: 'fy-1', species: 'Striped Bass', weather: asRead });
      expect(response.weatherFailed).toBeUndefined();
    });

    test('a tournament entry and a trip catch keep theirs the same way, each beside its own row', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('tournament_entries', { data: { id: 'entry-1' }, error: null });
      __mock.setResponse('trip_catches', { data: { id: 'tc-1' }, error: null });
      __mock.setResponse('catch_weather', kept());

      const entered = await result.current.submitTournamentEntry({ tournamentId: 't1', species: 'Fluke', size: 22, caughtAt: '2026-06-12', file: photo(), weather });
      const onTrip = await result.current.logTripCatch({ tripId: 'trip-1', species: 'Fluke', lengthIn: 22, caughtAt: '2026-06-12', file: photo(), weather });

      const [first, second] = builders('catch_weather');
      expect(first.insert).toHaveBeenCalledWith(expect.objectContaining({ tournament_entry_id: 'entry-1', observed_on: '2026-06-12' }));
      expect(second.insert).toHaveBeenCalledWith(expect.objectContaining({ trip_catch_id: 'tc-1', observed_on: '2026-06-12' }));
      expect(entered.entry.weather).toEqual(asRead);
      expect(onTrip.tripCatch.weather).toEqual(asRead);
    });

    test('a whole day\'s weather is kept as one: no hour, no temperature of the moment', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);
      __mock.setResponse('catch_weather', kept({ observed_hour: null, temp_f: null, pressure_change: null }));

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), weather: { ...weather, hour: null } });

      expect(builders('catch_weather')[0].insert).toHaveBeenCalledWith(expect.objectContaining({ observed_hour: null, temp_f: null, pressure_change: null, high_f: 77 }));
      expect(response.catchEntry.weather).toMatchObject({ hour: null, tempF: null, highF: 77 });
    });

    test('it is held to what the table keeps before it is sent, whatever is handed over', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);
      __mock.setResponse('catch_weather', kept());

      await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), weather: { ...weather, tempF: 71.44444, windMph: 9999, cloudPct: 250, extra: 'DROP TABLE' } });

      const sent = builders('catch_weather')[0].insert.mock.calls[0][0];
      expect(sent).toMatchObject({ temp_f: 71.4, wind_mph: 300, cloud_pct: 100 });
      expect(sent.extra).toBeUndefined();
    });

    test('weather comes with a photo: with no photo, none is saved whatever is handed over', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', weather });

      expect(response.error).toBeNull();
      expect(__mock.current.fromCalls).not.toContain('catch_weather');
      expect(response.catchEntry).toEqual({ id: 'fy-1' });
    });

    test('with none handed over, or something that isn\'t weather, nothing is saved', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }, { data: null, error: null }, { data: { id: 'fy-2' }, error: null }]);

      const none = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo() });
      const junk = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Fluke', caughtAt: '2026-06-13', file: photo(), weather: { tempF: 70 } });

      expect(__mock.current.fromCalls).not.toContain('catch_weather');
      expect(none.weatherFailed).toBeUndefined();
      expect(junk.weatherFailed).toBeUndefined();
    });

    test('weather that can\'t be saved never fails the catch: the catch is in, and the form is told', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }, { data: null, error: null }, { data: { id: 'fy-2' }, error: null }]);
      __mock.setResponse('catch_weather', { data: null, error: new Error('new row violates row-level security policy') });

      const refused = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), weather });
      expect(refused.error).toBeNull();
      expect(refused.catchEntry).toEqual({ id: 'fy-1' });
      expect(refused.weatherFailed).toBe(true);

      __mock.setResponse('catch_weather', () => { throw new Error('offline'); });
      const offline = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Fluke', caughtAt: '2026-06-13', file: photo(), weather });
      expect(offline.error).toBeNull();
      expect(offline.weatherFailed).toBe(true);
    });

    test('a spot and the weather are saved side by side, and one failing costs the other nothing', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: { id: 'fy-1' }, error: null }]);
      __mock.setResponse('catch_spots', { data: null, error: new Error('refused') });
      __mock.setResponse('catch_weather', kept());

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), spot: { lat: 40.4612, lng: -73.9977, isPrivate: true }, weather });

      expect(response.error).toBeNull();
      expect(response.spotFailed).toBe(true);
      expect(response.weatherFailed).toBeUndefined();
      expect(response.catchEntry).toEqual({ id: 'fy-1', weather: asRead });
    });

    test('a catch that isn\'t logged leaves no weather behind', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', [{ data: null, error: null }, { data: null, error: new Error('refused') }]);

      const response = await result.current.logFishYearCatch({ year: 2026, month: 'June', species: 'Cod', caughtAt: '2026-06-12', file: photo(), weather });

      expect(response.error).toBeTruthy();
      expect(__mock.current.fromCalls).not.toContain('catch_weather');
    });
  });

  describe('a personal best', () => {
    test('a new best with a photo keeps its weather, and the best in hand carries it', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('personal_bests', { data: { id: 'pb-new', species: 'Striped Bass' }, error: null });
      __mock.setResponse('catch_weather', kept());

      const response = await act(async () => result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '38 in', caughtAt: '2026-06-12', file: photo(), weather }));

      const [saved] = builders('catch_weather');
      expect(saved.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'user-1', personal_best_id: 'pb-new', observed_on: '2026-06-12', observed_hour: 9 }));
      // A first best has nothing to take off first.
      expect(saved.delete).not.toHaveBeenCalled();
      expect(response.bestEntry.weather).toEqual(asRead);
      await waitFor(() => expect(result.current.personalBests.find((best) => best.id === 'pb-new').weather).toEqual(asRead));
    });

    test('beaten with a new photo, the old photo\'s weather goes before the new one is put on', async () => {
      const result = await signedInWithBests([{ id: 'pb-1', species: 'Striped Bass', size_label: '30 in', photo_url: '' }], [{ id: 'w-old', user_id: 'user-1', personal_best_id: 'pb-1', ...record, observed_on: '2025-10-04', temp_f: 55 }]);
      await waitFor(() => expect(result.current.personalBests[0].weather).toMatchObject({ id: 'w-old', day: '2025-10-04', tempF: 55 }));
      const before = builders('catch_weather').length;

      __mock.setResponse('personal_bests', { data: { id: 'pb-1', species: 'Striped Bass', size_label: '40 in' }, error: null });
      __mock.setResponse('catch_weather', [{ data: null, error: null }, kept({ id: 'w-new' })]);
      await act(async () => { await result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '40 in', caughtAt: '2026-06-12', file: photo(), weather }); });

      const [removal, addition] = builders('catch_weather').slice(before);
      expect(removal.delete).toHaveBeenCalled();
      expect(removal.eq).toHaveBeenCalledWith('personal_best_id', 'pb-1');
      expect(removal.eq).toHaveBeenCalledWith('user_id', 'user-1');
      expect(addition.insert).toHaveBeenCalledWith(expect.objectContaining({ personal_best_id: 'pb-1', observed_on: '2026-06-12' }));
      await waitFor(() => expect(result.current.personalBests[0].weather).toEqual({ ...asRead, id: 'w-new' }));
    });

    test('beaten with a new photo that has no weather, the old weather still goes', async () => {
      const result = await signedInWithBests([{ id: 'pb-1', species: 'Striped Bass', size_label: '30 in', photo_url: '' }], [{ id: 'w-old', user_id: 'user-1', personal_best_id: 'pb-1', ...record }]);
      await waitFor(() => expect(result.current.personalBests[0].weather).toBeTruthy());
      const before = builders('catch_weather').length;

      __mock.setResponse('personal_bests', { data: { id: 'pb-1', species: 'Striped Bass', size_label: '40 in' }, error: null });
      __mock.setResponse('catch_weather', { data: null, error: null });
      await act(async () => { await result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '40 in', caughtAt: '2026-07-01', file: photo(), weather: null }); });

      const after = builders('catch_weather').slice(before);
      expect(after).toHaveLength(1);
      expect(after[0].delete).toHaveBeenCalled();
      expect(after[0].insert).not.toHaveBeenCalled();
      await waitFor(() => expect(result.current.personalBests[0].size_label).toBe('40 in'));
      expect(result.current.personalBests[0].weather).toBeUndefined();
    });

    test('saved again with no new photo, it keeps the weather that came with the photo it has', async () => {
      const result = await signedInWithBests([{ id: 'pb-1', species: 'Striped Bass', size_label: '30 in', photo_url: '' }], [{ id: 'w-old', user_id: 'user-1', personal_best_id: 'pb-1', ...record }]);
      await waitFor(() => expect(result.current.personalBests[0].weather).toBeTruthy());
      const before = builders('catch_weather').length;

      __mock.setResponse('personal_bests', { data: { id: 'pb-1', species: 'Striped Bass', size_label: '31 in' }, error: null });
      const response = await act(async () => result.current.uploadPersonalBest({ species: 'Striped Bass', sizeLabel: '31 in', caughtAt: '2026-07-01', weather }));

      expect(builders('catch_weather')).toHaveLength(before);
      expect(response.bestEntry.weather).toEqual({ ...asRead, id: 'w-old' });
    });
  });

  describe('reading it back', () => {
    const rows = [{ id: 'fy-1', user_id: 'user-2', species: 'Fluke' }, { id: 'fy-2', user_id: 'user-1', species: 'Cod' }];
    const theirs = { id: 'w-9', user_id: 'user-2', fish_year_catch_id: 'fy-1', ...record };

    test('the Fish Year board asks for the weather on its catches along with their spots, and each lands on its own catch', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', { data: rows, error: null });
      __mock.setResponse('catch_spots', { data: [{ id: 's1', user_id: 'user-2', fish_year_catch_id: 'fy-1', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false }], error: null });
      __mock.setResponse('catch_weather', { data: [theirs], error: null });
      const before = builders('catch_weather').length;

      const board = await result.current.listFishYearCatches(2026, { spots: true });

      const [asked] = builders('catch_weather').slice(before);
      expect(asked.select).toHaveBeenCalledWith(`${WEATHER_COLUMNS}, fish_year_catch_id`);
      expect(asked.in).toHaveBeenCalledWith('fish_year_catch_id', ['fy-1', 'fy-2']);
      // Everybody's: nothing narrows it to this account's.
      expect(asked.eq).not.toHaveBeenCalled();
      expect(board[0]).toEqual({ ...rows[0], spot: { id: 's1', user_id: 'user-2', lat: 40.4612, lng: -73.9977, is_private: false, is_rough: false }, weather: { ...cleanWeather(weather), id: 'w-9', user_id: 'user-2' } });
      expect(board[1]).toEqual(rows[1]);
    });

    test('a catch can have the weather and no spot: the spot was kept private, or left off', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', { data: rows, error: null });
      __mock.setResponse('catch_spots', { data: [], error: null });
      __mock.setResponse('catch_weather', { data: [theirs], error: null });

      const board = await result.current.listFishYearCatches(2026, { spots: true });

      expect(board[0].spot).toBeUndefined();
      expect(board[0].weather).toMatchObject({ day: '2026-06-12', tempF: 71.4 });
    });

    test('Home and Profile read the same catches without asking for weather at all', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', { data: rows, error: null });
      const before = builders('catch_weather').length;

      await expect(result.current.listFishYearCatches(2026)).resolves.toEqual(rows);

      expect(builders('catch_weather')).toHaveLength(before);
    });

    test('a tournament\'s entries, a trip\'s catches and the crew\'s bests bring theirs', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('tournament_entries', { data: [{ id: 'entry-1', user_id: 'user-2' }], error: null });
      __mock.setResponse('trip_catches', { data: [{ id: 'tc-1', user_id: 'user-2' }], error: null });
      __mock.setResponse('profiles', { data: [{ id: 'user-2', display_name: 'Marta' }], error: null });
      __mock.setResponse('personal_bests', { data: [{ id: 'pb-9', user_id: 'user-2', species: 'Cod' }], error: null });
      __mock.setResponse('catch_weather', { data: [{ ...theirs, fish_year_catch_id: null, tournament_entry_id: 'entry-1', trip_catch_id: 'tc-1', personal_best_id: 'pb-9' }], error: null });

      const entries = await result.current.listTournamentEntries('t1', { spots: true });
      const catches = await result.current.listTripCatches('trip-1');
      const anglers = await result.current.listAnglers({ spots: true });

      expect(entries[0].weather).toMatchObject({ day: '2026-06-12' });
      expect(catches[0].weather).toMatchObject({ day: '2026-06-12' });
      expect(anglers[0].personalBests[0].weather).toMatchObject({ day: '2026-06-12' });
    });

    test('a long board is asked about eighty catches at a time', async () => {
      const result = await setupSignedIn();
      const many = Array.from({ length: 170 }, (_, index) => ({ id: `fy-${index}`, user_id: 'user-2' }));
      __mock.setResponse('fish_year_catches', { data: many, error: null });
      __mock.setResponse('catch_weather', { data: [], error: null });
      const before = builders('catch_weather').length;

      await result.current.listFishYearCatches(2026, { spots: true });

      expect(builders('catch_weather').slice(before).map((builder) => builder.in.mock.calls[0][1].length)).toEqual([80, 80, 10]);
    });

    test('weather that can\'t be read costs the board nothing but the weather', async () => {
      const result = await setupSignedIn();
      __mock.setResponse('fish_year_catches', { data: rows, error: null });
      __mock.setResponse('catch_weather', { data: null, error: new Error('relation "catch_weather" does not exist') });
      await expect(result.current.listFishYearCatches(2026, { spots: true })).resolves.toEqual(rows);

      __mock.setResponse('catch_weather', () => { throw new Error('offline'); });
      await expect(result.current.listFishYearCatches(2026, { spots: true })).resolves.toEqual(rows);
    });
  });

  test('own bests carry their weather from sign-in, for the cards on Profile, without the first screen waiting for it', async () => {
    let answer;
    __mock.setResponse('profiles', { data: fakeProfileRow, error: null });
    __mock.setResponse('personal_bests', { data: [{ id: 'pb-1', species: 'Cod' }], error: null });
    __mock.setResponse('custom_species', { data: [], error: null });
    __mock.setResponse('catch_weather', () => new Promise((resolve) => { answer = resolve; }));
    __mock.current.auth.getSession.mockResolvedValue({ data: { session: { user: fakeUser } } });
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.personalBests).toEqual([{ id: 'pb-1', species: 'Cod' }]);

    await act(async () => { answer({ data: [{ id: 'w-1', user_id: 'user-1', personal_best_id: 'pb-1', ...record }], error: null }); });
    await waitFor(() => expect(result.current.personalBests[0].weather).toEqual(asRead));
  });
});

describe('a member\'s Year of Fish', () => {
  // Every query made against a table since the mock was last reset, oldest first.
  const builders = (table) => __mock.current.from.mock.calls.map(([name], index) => (name === table ? __mock.current.from.mock.results[index].value : null)).filter(Boolean);
  const WRITES = ['insert', 'update', 'upsert', 'delete'];
  const board = [
    { id: 'fy1', user_id: 'user-1', year: 2026, month: 'July', species: 'Fluke / Flounder', caught_at: '2026-07-04', photo_url: '', created_at: '2026-07-04T15:00:00Z' },
    { id: 'fy2', user_id: 'marta', year: 2026, month: 'July', species: 'Bluefish', caught_at: '2026-07-05', photo_url: '', created_at: '2026-07-05T15:00:00Z' },
  ];
  const best = { id: 'pb1', user_id: 'user-1', species: 'Striped Bass', size_label: '34 in', caught_at: '2026-05-09', photo_url: '', created_at: '2026-05-09T15:00:00Z' };
  const derby = { id: 't1', name: 'Fluke Derby', unit: 'in', starts_on: '2026-06-01', ends_on: '2026-07-31' };
  const classic = { id: 't2', name: 'Crew Classic', unit: 'in', starts_on: '2026-08-01', ends_on: '2026-08-31' };
  const entries = [
    { id: 'e1', tournament_id: 't1', user_id: 'user-1', species: 'Fluke / Flounder', size: 21.5, caught_at: '2026-07-04', photo_url: '', created_at: '2026-07-04T18:00:00Z' },
    { id: 'e2', tournament_id: 't1', user_id: 'marta', species: 'Fluke / Flounder', size: 23, caught_at: '2026-07-11', photo_url: '', created_at: '2026-07-11T18:00:00Z' },
  ];
  const trip = { id: 'trip1', name: 'Montauk Blitz', location: 'Montauk', starts_on: '2026-07-03', ends_on: '2026-07-05', max_spots: null };
  const attendee = { id: 'a1', trip_id: 'trip1', user_id: 'user-1', angler_name: 'Andre', created_at: '2026-05-01T10:00:00Z' };
  const tripCatch = { id: 'c1', trip_id: 'trip1', user_id: 'user-1', species: 'Bluefish', length_in: 24, caught_at: '2026-07-05', photo_url: '', created_at: '2026-07-05T17:00:00Z' };
  const marlin = { id: 'g1', species: 'bluemarlin', rarity: 'legendary', size_in: 132, created_at: '2026-08-01T12:00:00Z' };

  function script() {
    __mock.setResponse('profiles', { data: [{ id: 'user-1', display_name: 'Andre', avatar_url: '' }, { id: 'marta', display_name: 'Marta', avatar_url: '' }], error: null });
    __mock.setResponse('fish_year_catches', { data: board, error: null });
    __mock.setResponse('personal_bests', { data: [best], error: null });
    __mock.setResponse('tournaments', { data: [derby, classic], error: null });
    // Asked twice: which tournaments the member is in (one of them last year's), then those boards.
    __mock.setResponse('tournament_entries', [{ data: [{ id: 'e1', tournament_id: 't1' }, { id: 'e0', tournament_id: 'last-year' }], error: null }, { data: entries, error: null }]);
    __mock.setResponse('trips', { data: [trip], error: null });
    __mock.setResponse('trip_attendees', { data: [attendee], error: null });
    __mock.setResponse('trip_catches', { data: [tripCatch], error: null });
    __mock.setResponse('waypoints', { data: null, count: 7, error: null });
    __mock.setResponse('game_catches', { data: [marlin], count: 120, error: null });
    __mock.setResponse('game_profiles', { data: { derby_wins: ['2026-W31'] }, error: null });
    // Each of these answers two questions: how many the member gave, and who gave theirs.
    __mock.setResponse('fish_year_catch_likes', { data: [{ catch_id: 'fy1', user_id: 'marta', created_at: '2026-07-05T09:00:00Z' }], count: 4, error: null });
    __mock.setResponse('personal_best_likes', { data: [{ personal_best_id: 'pb1', user_id: 'marta', created_at: '2026-05-10T09:00:00Z' }], count: 5, error: null });
    __mock.setResponse('tournament_entry_likes', { data: [], count: 3, error: null });
    __mock.setResponse('personal_best_comments', { data: [{ personal_best_id: 'pb1', user_id: 'marta', created_at: '2026-05-10T09:05:00Z' }], error: null });
    __mock.setResponse('fish_year_catch_comments', { data: [], error: null });
    __mock.setResponse('tournament_entry_comments', { data: [], error: null });
  }

  test('reads the member\'s own rows and what hangs off them, and hands them over as the rules take them', async () => {
    const result = await setupSignedIn();
    script();
    const { error, data } = await result.current.getYearReview(2026);
    expect(error).toBeNull();
    expect(data.fishYearCatches).toEqual(board);
    expect(data.personalBests).toEqual([best]);
    expect(data.tournaments).toEqual([derby, classic]);
    expect(data.tournamentEntries).toEqual(entries);
    expect(data.trips).toEqual([trip]);
    expect(data.tripAttendees).toEqual([attendee]);
    expect(data.tripCatches).toEqual([tripCatch]);
    expect(data.profiles.map((row) => row.display_name)).toEqual(['Andre', 'Marta']);
    expect(data.likesReceived).toEqual([
      { kind: 'personal_best', targetId: 'pb1', userId: 'marta', createdAt: '2026-05-10T09:00:00Z' },
      { kind: 'fish_year_catch', targetId: 'fy1', userId: 'marta', createdAt: '2026-07-05T09:00:00Z' },
    ]);
    expect(data.commentsReceived).toEqual([{ kind: 'personal_best', targetId: 'pb1', userId: 'marta', createdAt: '2026-05-10T09:05:00Z' }]);
    expect(data.likesGiven).toBe(12);
    expect(data.waypoints).toBe(7);
    expect(data.game).toEqual({ total: 120, notable: [marlin], derbyWins: ['2026-W31'] });
  });

  test('asks only for the year, only for what is the member\'s, and for a board only where they are on it', async () => {
    const result = await setupSignedIn();
    script();
    await result.current.getYearReview(2026);
    expect(builders('fish_year_catches').pop().eq.mock.calls).toEqual([['year', 2026]]);
    expect(builders('personal_bests').pop().eq.mock.calls).toEqual([['user_id', 'user-1']]);
    const tournaments = builders('tournaments').pop();
    expect(tournaments.lte.mock.calls).toEqual([['starts_on', '2026-12-31']]);
    expect(tournaments.gte.mock.calls).toEqual([['ends_on', '2026-01-01']]);
    const [mine, boards] = builders('tournament_entries').slice(-2);
    expect(mine.eq.mock.calls).toEqual([['user_id', 'user-1']]);
    // The derby, which they entered: not the classic they didn't, nor a tournament from another year.
    expect(boards.in.mock.calls).toEqual([['tournament_id', ['t1']]]);
    expect(builders('trip_attendees').pop().in.mock.calls).toEqual([['trip_id', ['trip1']]]);
    expect(builders('trip_catches').pop().eq.mock.calls).toEqual([['user_id', 'user-1']]);
    // Likes and comments: on the member's own posts, by their ids.
    expect(builders('fish_year_catch_likes').pop().in.mock.calls).toEqual([['catch_id', ['fy1']]]);
    expect(builders('personal_best_comments').pop().in.mock.calls).toEqual([['personal_best_id', ['pb1']]]);
    expect(builders('tournament_entry_likes').pop().in.mock.calls).toEqual([['tournament_entry_id', ['e1']]]);
  });

  test('counts what could run to thousands of rows where it is, between the year\'s first midnight and the next year\'s', async () => {
    const result = await setupSignedIn();
    script();
    await result.current.getYearReview(2026);
    const from = new Date(2026, 0, 1).toISOString();
    const until = new Date(2027, 0, 1).toISOString();
    const counted = (table, column) => builders(table).find((builder) => builder.select.mock.calls.some(([columns, options]) => columns === column && options?.head === true && options?.count === 'exact'));
    for (const [table, column] of [['waypoints', 'created_by'], ['game_catches', 'user_id'], ['fish_year_catch_likes', 'user_id'], ['personal_best_likes', 'user_id'], ['tournament_entry_likes', 'user_id']]) {
      const builder = counted(table, column);
      expect(builder.eq.mock.calls).toEqual([[column, 'user-1']]);
      expect(builder.gte.mock.calls).toEqual([['created_at', from]]);
      expect(builder.lt.mock.calls).toEqual([['created_at', until]]);
    }
    // Of the game, only the catches worth naming are fetched.
    const notable = builders('game_catches').find((builder) => builder.in.mock.calls.length > 0);
    expect(notable.in.mock.calls).toEqual([['rarity', ['legendary', 'epic']]]);
    expect(notable.limit.mock.calls).toEqual([[200]]);
  });

  test('writes nothing: not even the game profile a first visit to the game would make', async () => {
    const result = await setupSignedIn();
    script();
    __mock.setResponse('game_profiles', { data: null, error: null });
    __mock.current.from.mockClear();
    const { data } = await result.current.getYearReview(2026);
    expect(data.game.derbyWins).toEqual([]);
    const asked = __mock.current.from.mock.results.map((entry) => entry.value);
    expect(asked.length).toBeGreaterThan(10);
    for (const builder of asked) for (const write of WRITES) expect(builder[write]).not.toHaveBeenCalled();
  });

  test('a long list of posts is asked about a piece at a time', async () => {
    const result = await setupSignedIn();
    script();
    const many = Array.from({ length: 170 }, (_, index) => ({ ...board[0], id: `fy-${index}` }));
    __mock.setResponse('fish_year_catches', { data: many, error: null });
    await result.current.getYearReview(2026);
    const asked = builders('fish_year_catch_likes').filter((builder) => builder.in.mock.calls.length > 0).map((builder) => builder.in.mock.calls[0][1].length);
    expect(asked).toEqual([80, 80, 10]);
  });

  test('a year with nothing in it comes back empty, not as an error', async () => {
    const result = await setupSignedIn();
    for (const table of ['profiles', 'fish_year_catches', 'personal_bests', 'tournaments', 'tournament_entries', 'trips', 'trip_catches']) __mock.setResponse(table, { data: [], error: null });
    const { error, data } = await result.current.getYearReview(2026);
    expect(error).toBeNull();
    expect(data).toMatchObject({ fishYearCatches: [], personalBests: [], tournaments: [], tournamentEntries: [], trips: [], tripAttendees: [], tripCatches: [], likesReceived: [], commentsReceived: [], likesGiven: 0, waypoints: 0, game: { total: 0, notable: [], derbyWins: [] } });
    // With nothing of theirs to ask about, the second round asks nothing.
    expect(builders('trip_attendees')).toEqual([]);
    expect(builders('personal_best_comments')).toEqual([]);
  });

  test('catches that can\'t be read are an error, never an empty year', async () => {
    const result = await setupSignedIn();
    script();
    __mock.setResponse('fish_year_catches', { data: null, error: { message: 'permission denied for table fish_year_catches' } });
    const answer = await result.current.getYearReview(2026);
    expect(answer.error).toEqual({ message: 'permission denied for table fish_year_catches' });
    expect(answer.data).toBeUndefined();
  });

  test('a side of the year that can\'t be read costs its slide, not the year', async () => {
    const result = await setupSignedIn();
    script();
    for (const table of ['waypoints', 'game_catches', 'game_profiles', 'fish_year_catch_likes', 'personal_best_likes', 'tournament_entry_likes', 'personal_best_comments']) __mock.setResponse(table, { data: null, count: null, error: { message: 'timeout' } });
    const { error, data } = await result.current.getYearReview(2026);
    expect(error).toBeNull();
    expect(data).toMatchObject({ likesReceived: [], commentsReceived: [], likesGiven: 0, waypoints: 0, game: { total: 0, notable: [], derbyWins: [] } });
    expect(data.fishYearCatches).toEqual(board);
  });
});
