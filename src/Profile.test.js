import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Profile from './Profile';
import { useAuth } from './context/AuthContext';
import { announceCatches } from './utils/catchEvents';

jest.mock('./context/AuthContext', () => ({ useAuth: jest.fn() }));

// Profile is two pages: "You" (the card, licenses, personal bests, Fish Bingo) at /profile, and
// "Account" (details, getting paid, passkeys, password, bug report) at /profile/account.
function renderProfile(part = 'you', at = part === 'account' ? '/profile/account' : '/profile') {
  return render(<MemoryRouter initialEntries={[at]}><Routes>
    <Route path="/profile" element={<Profile />} />
    <Route path="/profile/account" element={<><Profile part="account" /><Where /></>} />
  </Routes></MemoryRouter>);
}
function Where() {
  const location = useLocation();
  return <span data-testid="where">{location.pathname}{location.hash}</span>;
}

function makeBaseAuth(overrides = {}) {
  return {
    user: { id: 'user-1', email: 'andre@example.com' },
    profile: { display_name: 'Andre', home_water: '', favorite_species: '', bio: '', avatar_url: '' },
    personalBests: [],
    customSpecies: [],
    updateProfile: jest.fn(),
    uploadAvatar: jest.fn(),
    signOut: jest.fn(),
    notice: '',
    setNotice: jest.fn(),
    submitBugReport: jest.fn(),
    listFishingLicenses: jest.fn().mockResolvedValue([]),
    uploadFishingLicense: jest.fn(),
    updateFishingLicense: jest.fn(),
    deleteFishingLicense: jest.fn(),
    getMyPaymentContacts: jest.fn().mockResolvedValue({ zelle: '', apple_cash_phone: '' }),
    deletePersonalBest: jest.fn().mockResolvedValue({ error: null }),
    listFishYearCatches: jest.fn().mockResolvedValue([]),
    listTournaments: jest.fn().mockResolvedValue([]),
    listTrips: jest.fn().mockResolvedValue([]),
    listComments: jest.fn().mockResolvedValue([]),
    addComment: jest.fn(),
    deleteComment: jest.fn(),
    listLikes: jest.fn().mockResolvedValue([]),
    likeTarget: jest.fn().mockResolvedValue({ error: null }),
    unlikeTarget: jest.fn().mockResolvedValue({ error: null }),
    saveMyPaymentContacts: jest.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  useAuth.mockReturnValue(makeBaseAuth());
});


// It was a link on the profile card all year round. The owner asked for it to be "special to
// this time of year", so Home's banner in its season is the only way in.
test('the profile card has no way into the Year of Fish, for a member or for the admin', () => {
  const member = renderProfile();
  expect(screen.queryByRole('link', { name: /Year of Fish/ })).toBeNull();
  expect(screen.queryByText(/Year of Fish/i)).toBeNull();
  member.unmount();
  useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true }));
  renderProfile();
  expect(screen.queryByRole('link', { name: /Year of Fish/ })).toBeNull();
  expect(screen.queryByText(/Preview/)).toBeNull();
  // (The admin's own link is still there: it was the Year of Fish's neighbour.)
  expect(screen.getByRole('link', { name: /Club admin/ })).toHaveAttribute('href', '/admin');
});

test('submitting a bug report clears the field and shows a thank-you message', async () => {
  const submitBugReport = jest.fn().mockResolvedValue({ error: null, report: { id: 'br-1' } });
  useAuth.mockReturnValue(makeBaseAuth({ submitBugReport }));
  renderProfile('account');

  // The form waits folded under its heading: reporting a bug is rare.
  const heading = screen.getByRole('button', { name: /report a bug/i });
  expect(heading).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByLabelText(/what happened/i)).not.toBeInTheDocument();
  await userEvent.click(heading);
  const field = screen.getByLabelText(/what happened/i);
  await userEvent.type(field, 'The like button does nothing.');
  await userEvent.click(screen.getByRole('button', { name: /reel it in/i }));

  await waitFor(() => expect(submitBugReport).toHaveBeenCalledWith({ body: 'The like button does nothing.' }));
  expect(await screen.findByText(/we'll get it untangled/i)).toBeInTheDocument();
  expect(field).toHaveValue('');
});

test('shows the server error message and keeps the description when reporting fails', async () => {
  const submitBugReport = jest.fn().mockResolvedValue({ error: new Error('Sign in before reporting a bug.') });
  useAuth.mockReturnValue(makeBaseAuth({ submitBugReport }));
  renderProfile('account');

  await userEvent.click(screen.getByRole('button', { name: /report a bug/i }));
  const field = screen.getByLabelText(/what happened/i);
  await userEvent.type(field, 'Broken thing');
  await userEvent.click(screen.getByRole('button', { name: /reel it in/i }));

  expect(await screen.findByText(/sign in before reporting a bug/i)).toBeInTheDocument();
  expect(field).toHaveValue('Broken thing');
});

describe('two pages under the avatar', () => {
  test('"You" is the card, then licenses, personal bests and Fish Bingo, with none of the settings', async () => {
    renderProfile();
    const order = [document.querySelector('.profile-card'), document.getElementById('licenses'), document.getElementById('personal-bests'), document.getElementById('fish-bingo')];
    order.forEach((node) => expect(node).toBeInTheDocument());
    for (let i = 1; i < order.length; i += 1) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByLabelText(/display name/i)).toBeNull();
    expect(document.getElementById('getting-paid')).toBeNull();
    expect(document.getElementById('password')).toBeNull();
    expect(document.getElementById('report-a-bug')).toBeNull();
    await screen.findByText(/no licenses on file yet/i);
  });

  test('"Account" is the details, getting paid back, the password and the bug report, with none of the rest', () => {
    renderProfile('account');
    expect(screen.getByLabelText(/display name/i)).toHaveValue('Andre');
    const order = [screen.getByLabelText(/display name/i).closest('form'), document.getElementById('getting-paid'), document.getElementById('password'), document.getElementById('report-a-bug')];
    for (let i = 1; i < order.length; i += 1) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('.profile-card')).toBeNull();
    expect(document.getElementById('licenses')).toBeNull();
    expect(document.getElementById('personal-bests')).toBeNull();
    expect(document.getElementById('fish-bingo')).toBeNull();
  });

  test('an address from before the split still lands on its section', () => {
    const paid = renderProfile('you', '/profile#getting-paid');
    expect(screen.getByTestId('where')).toHaveTextContent('/profile/account#getting-paid');
    expect(document.getElementById('getting-paid')).toBeInTheDocument();
    paid.unmount();
    renderProfile('you', '/profile#report-a-bug');
    expect(screen.getByRole('button', { name: /report a bug/i })).toHaveAttribute('aria-expanded', 'true');
  });

  test('and one that names the wrong half goes to the right one', async () => {
    renderProfile('account', '/profile/account#licenses');
    expect(screen.queryByTestId('where')).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Fishing licenses' })).toBeInTheDocument();
  });

  test('saving the details keeps the photo the card last saved', async () => {
    const updateProfile = jest.fn().mockResolvedValue({ error: null });
    useAuth.mockReturnValue(makeBaseAuth({ profile: { display_name: 'Andre', home_water: '', avatar_url: 'https://project.example.test/storage/v1/object/public/avatars/user-1/avatar.jpg?v=2' }, updateProfile }));
    renderProfile('account');
    await userEvent.type(screen.getByLabelText(/home water/i), 'Barnegat Bay');
    await userEvent.click(screen.getByRole('button', { name: /save profile/i }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ home_water: 'Barnegat Bay', avatar_url: expect.stringContaining('avatar.jpg?v=2') })));
  });

  test('the home water field offers the club\'s fishing places, and says what picking one does', async () => {
    const listFishingPlaces = jest.fn().mockResolvedValue([{ id: 'p1', name: 'Sandy Hook', kind: 'surf' }, { id: 'p2', name: 'Raritan Bay', kind: 'bay' }]);
    useAuth.mockReturnValue(makeBaseAuth({ listFishingPlaces }));
    renderProfile('account');
    const field = screen.getByLabelText(/home water/i);
    await waitFor(() => expect(field).toHaveAttribute('list', 'club-waters'));
    expect([...document.querySelectorAll('#club-waters option')].map((option) => option.value)).toEqual(['Sandy Hook', 'Raritan Bay']);
    expect(screen.getByText(/pick one of the club's places/i)).toBeInTheDocument();
    // Still free text: any water can be typed. One of the club's is recognised however it is typed.
    await userEvent.type(field, 'raritan bay');
    expect(screen.getByText(/one of the club's places: home will say how today looks there/i)).toBeInTheDocument();
  });

  test('with no places on the club\'s list the field is as it was', () => {
    renderProfile('account');
    expect(screen.getByLabelText(/home water/i)).not.toHaveAttribute('list');
    expect(document.getElementById('club-waters')).toBeNull();
  });

  test('a new photo shows on the card as soon as it is saved', async () => {
    const uploadAvatar = jest.fn().mockResolvedValue({ error: null, avatarUrl: 'https://project.example.test/storage/v1/object/public/avatars/user-1/avatar.png?v=3' });
    useAuth.mockReturnValue(makeBaseAuth({ uploadAvatar }));
    renderProfile();
    expect(document.querySelector('.profile-card .avatar')).toHaveTextContent('A');
    await userEvent.upload(document.querySelector('.avatar-upload input'), new File(['x'], 'me.png', { type: 'image/png' }));
    await waitFor(() => expect(document.querySelector('.profile-card .avatar img')).toHaveAttribute('src', expect.stringContaining('avatar.png?v=3')));
  });
});

describe('fishing licenses', () => {
  test('shows an empty state when no licenses are on file', async () => {
    useAuth.mockReturnValue(makeBaseAuth());
    renderProfile();
    expect(await screen.findByText(/no licenses on file yet/i)).toBeInTheDocument();
  });

  test('lists licenses with a status badge and flags how many need attention', async () => {
    useAuth.mockReturnValue(makeBaseAuth({
      listFishingLicenses: jest.fn().mockResolvedValue([
        { id: 'lic-1', state: 'New Jersey', license_number: 'ABC123', expires_at: '2099-01-01', photo_path: '' },
        { id: 'lic-2', state: 'New York', license_number: '', expires_at: '2020-01-01', photo_path: '' },
      ]),
    }));
    renderProfile();
    expect(await screen.findByText('New Jersey')).toBeInTheDocument();
    expect(screen.getByText('#ABC123')).toBeInTheDocument();
    expect(screen.getByText('New York')).toBeInTheDocument();
    expect(screen.getByText('Expired')).toBeInTheDocument();
    expect(screen.getByText(/1 needs attention/i)).toBeInTheDocument();
  });

  test('adding a license calls uploadFishingLicense and adds it to the list', async () => {
    const uploadFishingLicense = jest.fn().mockResolvedValue({
      error: null,
      license: { id: 'lic-new', state: 'New Jersey', license_number: '', expires_at: '2099-01-01', photo_path: '' },
    });
    useAuth.mockReturnValue(makeBaseAuth({ uploadFishingLicense }));
    renderProfile();
    await screen.findByText(/no licenses on file yet/i);

    await userEvent.click(screen.getByRole('button', { name: /add a license/i }));
    await userEvent.selectOptions(screen.getByLabelText(/^state$/i), 'New Jersey');
    const expiresInput = screen.getByLabelText(/^expires$/i);
    await userEvent.type(expiresInput, '2099-01-01');
    await userEvent.click(screen.getByRole('button', { name: /^add license/i }));

    await waitFor(() => expect(uploadFishingLicense).toHaveBeenCalledWith(expect.objectContaining({ state: 'New Jersey', expiresAt: '2099-01-01' })));
    await waitFor(() => expect(screen.queryByRole('button', { name: /close add license form/i })).not.toBeInTheDocument(), { timeout: 3000 });
    expect(screen.getByText('New Jersey')).toBeInTheDocument();
  });

  test('shows the server error and keeps the form open when adding a license fails', async () => {
    const uploadFishingLicense = jest.fn().mockResolvedValue({ error: new Error('License photos must be smaller than 5 MB.') });
    useAuth.mockReturnValue(makeBaseAuth({ uploadFishingLicense }));
    renderProfile();
    await screen.findByText(/no licenses on file yet/i);

    await userEvent.click(screen.getByRole('button', { name: /add a license/i }));
    await userEvent.selectOptions(screen.getByLabelText(/^state$/i), 'New Jersey');
    const expiresInput = screen.getByLabelText(/^expires$/i);
    await userEvent.type(expiresInput, '2099-01-01');
    await userEvent.click(screen.getByRole('button', { name: /^add license/i }));

    expect(await screen.findByText(/smaller than 5 mb/i)).toBeInTheDocument();
  });

  test('"Show to warden" opens a big status view for that license', async () => {
    useAuth.mockReturnValue(makeBaseAuth({
      listFishingLicenses: jest.fn().mockResolvedValue([
        { id: 'lic-1', state: 'New Jersey', license_number: 'ABC123', expires_at: '2099-01-01', photo_path: '' },
      ]),
    }));
    renderProfile();
    await userEvent.click(await screen.findByRole('button', { name: /show to warden/i }));
    expect(screen.getByRole('dialog', { name: /new jersey fishing license/i })).toBeInTheDocument();
    expect(screen.getByText('✓ VALID')).toBeInTheDocument();
  });

  test('"Show to warden" links to the PDF instead of rendering it as an image when the license was uploaded as a PDF', async () => {
    useAuth.mockReturnValue(makeBaseAuth({
      listFishingLicenses: jest.fn().mockResolvedValue([
        { id: 'lic-1', state: 'New Jersey', license_number: 'ABC123', expires_at: '2099-01-01', photo_path: 'user-1/1.pdf', photo_url: 'https://example.com/signed.pdf' },
      ]),
    }));
    renderProfile();
    await userEvent.click(await screen.findByRole('button', { name: /show to warden/i }));
    const link = screen.getByRole('link', { name: /view license pdf/i });
    expect(link).toHaveAttribute('href', 'https://example.com/signed.pdf');
    expect(screen.queryByRole('img', { name: /new jersey fishing license/i })).not.toBeInTheDocument();
  });

  test('shows "Renew" instead of "Update" once a license needs attention', async () => {
    useAuth.mockReturnValue(makeBaseAuth({
      listFishingLicenses: jest.fn().mockResolvedValue([
        { id: 'lic-1', state: 'New Jersey', license_number: '', expires_at: '2099-01-01', photo_path: '' },
        { id: 'lic-2', state: 'New York', license_number: '', expires_at: '2020-01-01', photo_path: '' },
      ]),
    }));
    renderProfile();
    expect(await screen.findByRole('button', { name: /^update$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^renew$/i })).toBeInTheDocument();
  });

  test('renewing a license pre-fills the form and replaces the row with the updated license once saved', async () => {
    const updateFishingLicense = jest.fn().mockResolvedValue({
      error: null,
      license: { id: 'lic-1', state: 'New Jersey', license_number: 'ABC123', expires_at: '2099-06-01', photo_path: '' },
    });
    useAuth.mockReturnValue(makeBaseAuth({
      listFishingLicenses: jest.fn().mockResolvedValue([
        { id: 'lic-1', state: 'New Jersey', license_number: 'ABC123', issued_at: '2026-01-01', expires_at: '2020-01-01', photo_path: 'user-1/old.jpg' },
      ]),
      updateFishingLicense,
    }));
    renderProfile();

    await userEvent.click(await screen.findByRole('button', { name: /^renew$/i }));
    expect(screen.getByRole('heading', { name: /update your new jersey license/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^state$/i)).toHaveValue('New Jersey');
    expect(screen.getByLabelText(/license number/i)).toHaveValue('ABC123');
    const expiresInput = screen.getByLabelText(/^expires$/i);
    expect(expiresInput).toHaveValue('2020-01-01');

    await userEvent.clear(expiresInput);
    await userEvent.type(expiresInput, '2099-06-01');
    await userEvent.click(screen.getByRole('button', { name: /^save changes/i }));

    await waitFor(() => expect(updateFishingLicense).toHaveBeenCalledWith(expect.objectContaining({
      id: 'lic-1', previousPhotoPath: 'user-1/old.jpg', state: 'New Jersey', expiresAt: '2099-06-01',
    })));
    await waitFor(() => expect(screen.queryByRole('heading', { name: /update your new jersey license/i })).not.toBeInTheDocument(), { timeout: 3000 });
    expect(screen.getByText('Valid through 2099-06-01')).toBeInTheDocument();
  });

  test('shows the server error and keeps the renew form open when the update fails', async () => {
    const updateFishingLicense = jest.fn().mockResolvedValue({ error: new Error('License files must be smaller than 5 MB.') });
    useAuth.mockReturnValue(makeBaseAuth({
      listFishingLicenses: jest.fn().mockResolvedValue([
        { id: 'lic-1', state: 'New Jersey', license_number: '', expires_at: '2020-01-01', photo_path: '' },
      ]),
      updateFishingLicense,
    }));
    renderProfile();

    await userEvent.click(await screen.findByRole('button', { name: /^renew$/i }));
    await userEvent.click(screen.getByRole('button', { name: /^save changes/i }));

    expect(await screen.findByText(/smaller than 5 mb/i)).toBeInTheDocument();
  });

  test('deleting a license asks for confirmation, then removes it from the list', async () => {
    const deleteFishingLicense = jest.fn().mockResolvedValue({ error: null });
    useAuth.mockReturnValue(makeBaseAuth({
      listFishingLicenses: jest.fn().mockResolvedValue([
        { id: 'lic-1', state: 'New Jersey', license_number: 'ABC123', expires_at: '2099-01-01', photo_path: 'user-1/1.jpg' },
      ]),
      deleteFishingLicense,
    }));
    renderProfile();
    await userEvent.click(await screen.findByRole('button', { name: /delete new jersey license/i }));
    expect(screen.getByText(/are you sure/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^delete license/i }));

    await waitFor(() => expect(deleteFishingLicense).toHaveBeenCalledWith('lic-1', 'user-1/1.jpg'));
    await waitFor(() => expect(screen.queryByText('New Jersey')).not.toBeInTheDocument());
  });
});

describe('Venmo username', () => {
  test('is saved from the Getting paid back card without the "@" people tend to type', async () => {
    const updateProfile = jest.fn().mockResolvedValue({ error: null });
    const saveMyPaymentContacts = jest.fn().mockResolvedValue({ error: null, contacts: { zelle: '', apple_cash_phone: '' } });
    useAuth.mockReturnValue(makeBaseAuth({ updateProfile, saveMyPaymentContacts }));
    renderProfile('account');
    await userEvent.type(screen.getByLabelText(/venmo username/i), '@Andre-Ribau');
    await userEvent.click(screen.getByRole('button', { name: /save payment details/i }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ display_name: 'Andre', venmo_handle: 'Andre-Ribau' })));
    expect(saveMyPaymentContacts).toHaveBeenCalled();
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  test('refuses something that is not a Venmo username, without saving', async () => {
    const updateProfile = jest.fn();
    const saveMyPaymentContacts = jest.fn();
    useAuth.mockReturnValue(makeBaseAuth({ updateProfile, saveMyPaymentContacts }));
    renderProfile('account');
    await userEvent.type(screen.getByLabelText(/venmo username/i), 'not a handle');
    await userEvent.click(screen.getByRole('button', { name: /save payment details/i }));
    expect(await screen.findByText(/5–30 letters/)).toBeInTheDocument();
    expect(updateProfile).not.toHaveBeenCalled();
    expect(saveMyPaymentContacts).not.toHaveBeenCalled();
  });

  test('leaves the profile row alone when Venmo did not change', async () => {
    const updateProfile = jest.fn();
    const saveMyPaymentContacts = jest.fn().mockResolvedValue({ error: null, contacts: { zelle: 'andre@example.com', apple_cash_phone: '' } });
    useAuth.mockReturnValue(makeBaseAuth({ profile: { display_name: 'Andre', venmo_handle: 'Andre-Ribau' }, updateProfile, saveMyPaymentContacts }));
    renderProfile('account');
    expect(screen.getByLabelText(/venmo username/i)).toHaveValue('Andre-Ribau');
    await userEvent.type(screen.getByLabelText(/zelle email or phone/i), 'andre@example.com');
    await userEvent.click(screen.getByRole('button', { name: /save payment details/i }));
    await waitFor(() => expect(saveMyPaymentContacts).toHaveBeenCalled());
    expect(updateProfile).not.toHaveBeenCalled();
  });

  test('saving profile details keeps the saved Venmo username', async () => {
    const updateProfile = jest.fn().mockResolvedValue({ error: null });
    useAuth.mockReturnValue(makeBaseAuth({ profile: { display_name: 'Andre', venmo_handle: 'Andre-Ribau' }, updateProfile }));
    renderProfile('account');
    await userEvent.click(screen.getByRole('button', { name: /save profile/i }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ venmo_handle: 'Andre-Ribau' })));
  });

  test('the profile details form no longer has its own Venmo field', () => {
    renderProfile('account');
    expect(screen.getAllByLabelText(/venmo username/i)).toHaveLength(1);
    expect(screen.getByLabelText(/venmo username/i).closest('section')).toHaveAttribute('id', 'getting-paid');
  });
});

describe('Zelle & Apple Cash', () => {
  test('shows what is saved, formatted, and says who can see it', async () => {
    useAuth.mockReturnValue(makeBaseAuth({ getMyPaymentContacts: jest.fn().mockResolvedValue({ zelle: '+15555550101', apple_cash_phone: '+15555550199' }) }));
    renderProfile('account');
    expect(await screen.findByDisplayValue('(555) 555-0101')).toBeInTheDocument();
    expect(screen.getByDisplayValue('(555) 555-0199')).toBeInTheDocument();
    expect(screen.getByText(/only people on a trip with you can see these/i)).toBeInTheDocument();
  });

  test('saves the details and shows the server-side validation message on a bad one', async () => {
    const saveMyPaymentContacts = jest.fn()
      .mockResolvedValueOnce({ error: new Error('Enter a 10-digit US phone number.') })
      .mockResolvedValueOnce({ error: null, contacts: { zelle: 'andre@example.com', apple_cash_phone: '+15555550101' } });
    useAuth.mockReturnValue(makeBaseAuth({ saveMyPaymentContacts }));
    renderProfile('account');
    const zelle = await screen.findByLabelText(/zelle email or phone/i);
    await userEvent.type(zelle, 'Andre@Example.com');
    await userEvent.type(screen.getByLabelText(/apple cash phone/i), '555');
    const panel = screen.getByText('Venmo, Zelle & Apple Cash').closest('section');
    await userEvent.click(within(panel).getByRole('button', { name: /save payment details/i }));
    expect(await screen.findByText(/10-digit US phone/i)).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText(/apple cash phone/i));
    await userEvent.type(screen.getByLabelText(/apple cash phone/i), '5555550101');
    await userEvent.click(within(panel).getByRole('button', { name: /save payment details/i }));
    await waitFor(() => expect(saveMyPaymentContacts).toHaveBeenLastCalledWith({ zelle: 'Andre@Example.com', appleCashPhone: '5555550101' }));
    expect(await screen.findByDisplayValue('(555) 555-0101')).toBeInTheDocument();
    expect(within(panel).getByDisplayValue('andre@example.com')).toBeInTheDocument();
  });
});

describe('passkeys', () => {
  test('are not on Profile where the club hasn\'t switched them on', () => {
    useAuth.mockReturnValue(makeBaseAuth());
    renderProfile('account');
    expect(screen.queryByRole('heading', { name: 'Passkeys' })).toBeNull();
    expect(screen.getByRole('button', { name: /Password & devices/ })).toBeInTheDocument();
  });

  test('where they are on, they sit above the password, with the account\'s own listed', async () => {
    useAuth.mockReturnValue(makeBaseAuth({
      passkeysOn: true, canUsePasskeys: true, checkPasskeys: jest.fn().mockResolvedValue(true),
      listPasskeys: jest.fn().mockResolvedValue({ passkeys: [{ id: 'pk-1', friendly_name: 'iCloud Keychain', created_at: '2026-11-20T12:00:00Z' }], error: null }),
      addPasskey: jest.fn(), renamePasskey: jest.fn(), removePasskey: jest.fn(),
    }));
    renderProfile('account');
    expect(await screen.findByText('iCloud Keychain')).toBeInTheDocument();
    const passkeys = screen.getByRole('heading', { name: 'Passkeys' });
    const password = screen.getByRole('button', { name: /Password & devices/ });
    expect(passkeys.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.getElementById('passkeys')).toContainElement(screen.getByRole('button', { name: /Add a passkey/ }));
  });
});

test('the club admin link is on Profile, for the admin only', () => {
  const { unmount } = renderProfile();
  expect(screen.queryByRole('link', { name: /club admin/i })).not.toBeInTheDocument();
  unmount();
  useAuth.mockReturnValue(makeBaseAuth({ isAdmin: true }));
  renderProfile();
  expect(screen.getByRole('link', { name: /club admin/i })).toHaveAttribute('href', '/admin');
});

describe('your personal bests and species checklist', () => {
  const bests = [{ id: 'pb-1', user_id: 'user-1', species: 'Striped Bass', size_label: '38 in', caught_at: '2026-05-01', photo_url: '' }];

  test('your personal bests are listed on Profile, with an empty state when there are none', async () => {
    const { unmount } = renderProfile();
    expect(screen.getByText(/no personal bests yet/i)).toBeInTheDocument();
    unmount();
    useAuth.mockReturnValue(makeBaseAuth({ personalBests: bests }));
    renderProfile();
    const section = screen.getByText('Personal bests').closest('section');
    expect(within(section).getByText('Striped Bass')).toBeInTheDocument();
    expect(within(section).getByText(/38 in/)).toBeInTheDocument();
  });

  test('Log a personal best opens the one Log a catch form with Personal best ticked', async () => {
    renderProfile();
    await userEvent.click(screen.getByRole('button', { name: /log a personal best/i }));
    const form = screen.getByRole('dialog', { name: /log a catch/i });
    expect(within(form).getByRole('checkbox', { name: /personal best/i })).toBeChecked();
    expect(within(form).getByRole('checkbox', { name: /fish year/i })).not.toBeChecked();
  });

  test('the species checklist is collapsed by default, showing only a caught-count summary', async () => {
    useAuth.mockReturnValue(makeBaseAuth({ personalBests: bests }));
    renderProfile();
    expect(await screen.findByText(/species caught/i)).toBeInTheDocument();
    expect(screen.queryByText('Carp')).not.toBeInTheDocument();
  });

  test('it credits your personal bests and your own Fish Year catches, not anyone else\'s', async () => {
    useAuth.mockReturnValue(makeBaseAuth({
      personalBests: bests,
      listFishYearCatches: jest.fn().mockResolvedValue([
        { id: 'fy-1', user_id: 'user-1', month: 'March', species: 'Carp' },
        { id: 'fy-2', user_id: 'user-2', month: 'April', species: 'Bluegill' },
      ]),
    }));
    renderProfile();
    await userEvent.click(await screen.findByRole('button', { name: /species checklist/i }));
    const board = screen.getByRole('button', { name: /species checklist/i }).closest('section');
    await waitFor(() => expect(within(board).getByText('Carp').closest('.species-cell')).toHaveClass('is-caught'));
    expect(within(board).getByText('Striped Bass').closest('.species-cell')).toHaveClass('is-caught');
    expect(within(board).getByText('Bluegill').closest('.species-cell')).toHaveClass('is-missing');
  });

  test('a fish logged to this year\'s board while Profile is open is counted in Fish Bingo at once', async () => {
    renderProfile();
    const heading = screen.getByRole('button', { name: /species checklist/i });
    const before = Number(heading.textContent.match(/(\d+) of \d+ species caught/)[1]);
    const fish = { id: 'fy-9', user_id: 'user-1', month: 'July', species: 'Bluegill', caught_at: '2026-07-01' };
    act(() => announceCatches('logged', [{ key: 'fishYear', label: 'Fish Year 2026', result: { catchEntry: fish } }]));
    await waitFor(() => expect(heading).toHaveTextContent(`${before + 1} of`));
    act(() => announceCatches('undone', [{ key: 'fishYear', label: 'Fish Year 2026', result: { catchEntry: fish } }]));
    await waitFor(() => expect(heading).toHaveTextContent(`${before} of`));
  });

  test('a link to #fish-bingo opens the checklist', () => {
    renderProfile('you', '/profile#fish-bingo');
    expect(screen.getByRole('button', { name: /species checklist/i })).toHaveAttribute('aria-expanded', 'true');
  });
});

// Your own bests come from the provider with their spots on them (it reads them at sign-in),
// and the provider keeps them up to date when a spot is changed, so this page passes nothing on.
test('a personal best of yours whose photo said where it was taken wears its spot, private or shared', async () => {
  useAuth.mockReturnValue(makeBaseAuth({ personalBests: [
    { id: 'pb-1', user_id: 'user-1', species: 'Striped Bass', size_label: '38 in', caught_at: '2026-06-12', photo_url: '', spot: { id: 's1', user_id: 'user-1', lat: 40.4612, lng: -73.9977, is_private: true } },
    { id: 'pb-2', user_id: 'user-1', species: 'Fluke', size_label: '22 in', caught_at: '2026-07-12', photo_url: '', spot: { id: 's2', user_id: 'user-1', lat: 40.5, lng: -74, is_private: false } },
    { id: 'pb-3', user_id: 'user-1', species: 'Tautog', size_label: '18 in', caught_at: '2026-10-12', photo_url: '' },
  ] }));
  renderProfile();
  const labelOn = (species) => screen.getAllByText(species).map((node) => node.closest('.angler-best')).find(Boolean).querySelector('.spot-caught');
  expect(labelOn('Striped Bass')).toHaveTextContent(/spot caught.*private/i);
  expect(labelOn('Fluke')).toHaveTextContent(/^Spot caught$/);
  expect(labelOn('Tautog')).toBeNull();
  await userEvent.click(labelOn('Striped Bass'));
  expect(screen.getByRole('dialog', { name: "Spot caught: Andre's Striped Bass" })).toHaveTextContent('Only you can see this spot.');
});

test('a personal best of yours logged with its weather wears that too', async () => {
  const weather = { id: 'w1', user_id: 'user-1', day: '2026-01-11', hour: 9, tempF: 38.2, highF: 41, lowF: 30, windMph: 12, gustMph: 20, windDir: 315, cloudPct: 100, code: 3, rainIn: 0, pressureHpa: 1021.4, pressureChange: 1.6 };
  useAuth.mockReturnValue(makeBaseAuth({ personalBests: [
    { id: 'pb-1', user_id: 'user-1', species: 'Striped Bass', size_label: '38 in', caught_at: '2026-01-11', photo_url: '', spot: { id: 's1', user_id: 'user-1', lat: 40.4612, lng: -73.9977, is_private: true }, weather },
    { id: 'pb-3', user_id: 'user-1', species: 'Tautog', size_label: '18 in', caught_at: '2026-10-12', photo_url: '' },
  ] }));
  renderProfile();
  const bestOf = (species) => screen.getAllByText(species).map((node) => node.closest('.angler-best')).find(Boolean);
  expect(bestOf('Striped Bass').querySelector('.catch-weather')).toHaveTextContent(/^38°F · Overcast$/);
  // The spot stays private; the weather beside it is the crew's to see, and says nothing of where.
  expect(bestOf('Striped Bass').querySelector('.spot-caught')).toHaveTextContent(/private/i);
  expect(bestOf('Tautog').querySelector('.catch-weather')).toBeNull();
  await userEvent.click(bestOf('Striped Bass').querySelector('.catch-weather'));
  expect(screen.getByRole('dialog', { name: "Weather: Andre's Striped Bass" })).not.toHaveTextContent(/40\.46|73\.99/);
});
