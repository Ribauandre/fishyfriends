import { daysBetween, homeAgenda } from './homeAgenda';

const base = { today: '2026-07-20', userId: 'me', fishYear: 2026, profile: { avatar_url: 'a.jpg', home_water: 'Barnegat Bay' } };
const keys = (items) => items.map((item) => item.key);

test('days between two local dates', () => {
  expect(daysBetween('2026-07-20', '2026-07-25')).toBe(5);
  expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
});

test('nothing to do is an empty list', () => {
  expect(homeAgenda({ ...base, myFishYearCatches: [{ month: 'July' }] })).toEqual([]);
});

test('asks for this month\'s Fish Year fish until there is one, and it opens the catch form', () => {
  const [item] = homeAgenda(base);
  expect(item).toMatchObject({ key: 'fish-year', title: 'No fish logged for July yet', action: 'log' });
  expect(item.detail).toMatch(/11 days left/);
  expect(homeAgenda({ ...base, today: '2027-01-05' }).map((i) => i.key)).not.toContain('fish-year');
});

test('map invites, your trips, RSVPs closing soon and running tournaments', () => {
  const items = homeAgenda({
    ...base,
    myFishYearCatches: [{ month: 'July' }],
    invites: [{ id: 'i1', inviterName: 'Kevin', map_name: 'Backwater Spots' }],
    trips: [
      { id: 'mine', name: 'Montauk run', starts_on: '2026-07-25', ends_on: '2026-07-27', location: 'Montauk', attendees: [{ user_id: 'me' }] },
      { id: 'past', name: 'Old trip', starts_on: '2026-06-01', ends_on: '2026-06-02', attendees: [{ user_id: 'me' }] },
      { id: 'open', name: 'Canyon trip', starts_on: '2026-08-10', ends_on: '2026-08-11', rsvp_by: '2026-07-22', created_by: 'kevin', attendees: [] },
      { id: 'later', name: 'Fall trip', starts_on: '2026-10-10', ends_on: '2026-10-11', rsvp_by: '2026-09-30', created_by: 'kevin', attendees: [] },
    ],
    tournaments: [
      { id: 't1', name: 'Fluke Derby', starts_on: '2026-07-01', ends_on: '2026-07-31' },
      { id: 't2', name: 'Spring Classic', starts_on: '2026-04-01', ends_on: '2026-04-30' },
    ],
    myTournamentIds: [],
  });
  expect(keys(items)).toEqual(['invite-i1', 'trip-mine', 'rsvp-open', 'tournament-t1']);
  expect(items[0]).toMatchObject({ title: 'Kevin shared a waypoint map', to: '/waypoints' });
  expect(items[1]).toMatchObject({ title: 'Montauk run in 5 days', to: '/trips/mine' });
  expect(items[2].title).toBe('RSVP for Canyon trip closes in 2 days');
  expect(items[3]).toMatchObject({ title: 'Fluke Derby ends in 11 days', detail: 'You haven\'t entered yet.' });
});

test('a trip that is on says so, and an entered tournament says you are on the board', () => {
  const items = homeAgenda({
    ...base,
    myFishYearCatches: [{ month: 'July' }],
    trips: [{ id: 'now', name: 'Montauk run', starts_on: '2026-07-19', ends_on: '2026-07-21', attendees: [{ user_id: 'me' }] }],
    tournaments: [{ id: 't1', name: 'Fluke Derby', starts_on: '2026-07-01', ends_on: '2026-07-20' }],
    myTournamentIds: ['t1'],
  });
  expect(items.map((item) => item.title)).toEqual(['Montauk run is on', 'Fluke Derby ends today']);
  expect(items[1].detail).toMatch(/on the board/);
});

test('an unfinished profile gets a nudge, pointing at the half of Profile that is missing something', () => {
  const caught = { ...base, myFishYearCatches: [{ month: 'July' }] };
  // No photo: the card, on "You".
  expect(homeAgenda({ ...caught, profile: { home_water: '' } })).toEqual([expect.objectContaining({ key: 'profile', to: '/profile', detail: expect.stringContaining('a photo and your home water') })]);
  expect(homeAgenda({ ...caught, profile: { home_water: 'Barnegat Bay' } })).toEqual([expect.objectContaining({ key: 'profile', to: '/profile', detail: expect.stringMatching(/^Add a photo so/) })]);
  // A photo but no home water: the details, on "Account".
  expect(homeAgenda({ ...caught, profile: { avatar_url: 'a.jpg', home_water: '' } })).toEqual([expect.objectContaining({ key: 'profile', to: '/profile/account', detail: expect.stringContaining('home water') })]);
  expect(keys(homeAgenda(caught))).toEqual([]);
});

test('for the admin, sign-ups waiting to be let in come first and point at the admin page', () => {
  const items = homeAgenda({ ...base, waitingToJoin: 2 });
  expect(items[0]).toMatchObject({ key: 'members-waiting', title: '2 people are waiting to join', to: '/admin' });
  expect(homeAgenda({ ...base, waitingToJoin: 1 })[0].title).toBe('1 person is waiting to join');
  expect(keys(homeAgenda({ ...base, waitingToJoin: 0 }))).not.toContain('members-waiting');
});

test('a password that is in breach dumps goes to the top of the list, linking to where it is changed', () => {
  const items = homeAgenda({ ...base, waitingToJoin: 2, passwordWarning: true });
  expect(items[0]).toEqual(expect.objectContaining({ key: 'password', title: 'Change your password', to: '/profile/account#password' }));
  expect(keys(homeAgenda({ ...base, passwordWarning: false }))).not.toContain('password');
});

test('the admin is reminded while photos still open by address, and not once they are private', () => {
  const items = homeAgenda({ ...base, photosOpen: true });
  expect(items.find((item) => item.key === 'photos-open')).toEqual(expect.objectContaining({ title: 'Photos still open by address', to: '/admin' }));
  expect(keys(homeAgenda({ ...base, photosOpen: false }))).not.toContain('photos-open');
});

test('the admin is told when nothing is backing up the records, or the nightly backup has stopped', () => {
  expect(homeAgenda({ ...base, backups: 'no-key' }).find((item) => item.key === 'backups-off')).toEqual(expect.objectContaining({ to: '/admin#backups' }));
  expect(homeAgenda({ ...base, backups: 'stale', backupsSince: 'Nov 16, 2026' }).find((item) => item.key === 'backups-stopped')).toEqual(expect.objectContaining({ title: 'No backup since Nov 16, 2026', to: '/admin#backups' }));
  expect(homeAgenda({ ...base, backups: 'never' }).find((item) => item.key === 'backups-stopped').title).toBe('The nightly backup isn\'t running');
  for (const quiet of ['fine', 'waiting', 'unknown', '']) {
    expect(keys(homeAgenda({ ...base, backups: quiet })).filter((key) => key.startsWith('backups'))).toEqual([]);
  }
});

test('the admin is reminded while the project still accepts open live channels, with a link to the steps', () => {
  const items = homeAgenda({ ...base, liveChannelsOpen: true });
  expect(items.find((item) => item.key === 'live-channels-open')).toEqual(expect.objectContaining({ title: 'Live channels still open to outsiders', to: '/admin#live-channels' }));
  expect(keys(homeAgenda({ ...base, liveChannelsOpen: false }))).not.toContain('live-channels-open');
  expect(keys(homeAgenda(base))).not.toContain('live-channels-open');
});
