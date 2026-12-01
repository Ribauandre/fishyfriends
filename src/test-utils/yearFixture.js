// A member's 2026, as the provider's getYearReview hands it over (plus who is asking and when):
// the fixture the Year of Fish's rules and its page are both tested against.
//
// In every table a fish can be logged to. Robin fished most Saturdays:
//
//   Jan 14  yellow perch            Fish Year
//   March   brown trout             Fish Year (carried over from the old log: a month, no day)
//   Mar 21  brown trout, 19"        a personal best — the same fish as March's
//   Apr 18  brown trout             Fish Year
//   May 9   striped bass, 34 in     Fish Year and a personal best
//   Jun 20  fluke, 19 in            Fish Year and the Fluke Derby
//   Jul 4   three fluke on a trip   the biggest (21.5) also on the Fish Year board and the derby
//   Jul 5   bluefish, 24 in         the same trip
//   Aug 15  bluefish                Fish Year
//   Sep 12  striped bass            Fish Year
//   Oct 24  tautog, 18 in           Fish Year, a personal best, and a trip
//   Nov 7   striped bass, 14 lb     Fish Year and the Striper Showdown
//   Nov 28  yellow perch, 11 in     the Winter Perch Classic, which is still running
//
// Fourteen fish, six species, ten months of twelve.
export const ME = 'me';
export const fy = (id, userId, month, species, caughtAt, more = {}) => ({ id, user_id: userId, year: 2026, month, species, caught_at: caughtAt, photo_url: '', created_at: `${caughtAt || '2026-06-01'}T15:00:00Z`, ...more });
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const others = (userId, months) => months.map((month) => fy(`${userId}-${month}`, userId, MONTH_NAMES[month], 'Bluegill', `2026-${String(month + 1).padStart(2, '0')}-10`));

export const YEAR = {
  year: 2026,
  today: '2026-12-01',
  userId: ME,
  profile: { display_name: 'Robin Castell', avatar_url: '' },
  profiles: [
    { id: ME, display_name: 'Robin Castell', avatar_url: '' },
    { id: 'marta', display_name: 'Marta', avatar_url: 'https://project.example.test/storage/v1/object/public/avatars/marta/a.jpg' },
    { id: 'kev', display_name: 'Kev', avatar_url: '' },
    { id: 'sam', display_name: 'Sam', avatar_url: '' },
  ],
  fishYearCatches: [
    fy('fy1', ME, 'January', 'Yellow Perch', '2026-01-14'),
    fy('fy2', ME, 'March', 'Brown Trout', null),
    fy('fy3', ME, 'April', 'Brown Trout', '2026-04-18'),
    fy('fy4', ME, 'May', 'Striped Bass', '2026-05-09'),
    fy('fy5', ME, 'June', 'Fluke / Flounder', '2026-06-20'),
    fy('fy6', ME, 'July', 'Fluke / Flounder', '2026-07-04', { photo_url: 'https://project.example.test/storage/v1/object/public/catch-photos/me/fluke.jpg' }),
    fy('fy7', ME, 'August', 'Bluefish', '2026-08-15'),
    fy('fy8', ME, 'September', 'Striped Bass', '2026-09-12'),
    fy('fy9', ME, 'October', 'Tautog', '2026-10-24'),
    fy('fy10', ME, 'November', 'Striped Bass', '2026-11-07'),
    // Marta has eleven months, Kev four.
    ...others('marta', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
    ...others('kev', [4, 5, 6, 7]),
  ],
  personalBests: [
    { id: 'pb1', user_id: ME, species: 'Striped Bass', size_label: '34 in · 14 lb', caught_at: '2026-05-09', photo_url: 'https://project.example.test/storage/v1/object/public/personal-bests/me/striper.jpg', created_at: '2026-05-09T20:00:00Z' },
    { id: 'pb2', user_id: ME, species: 'Brown Trout', size_label: '19"', caught_at: '2026-03-21', photo_url: '', created_at: '2026-03-21T20:00:00Z' },
    { id: 'pb3', user_id: ME, species: 'Tautog', size_label: '18 in', caught_at: '2026-10-24', photo_url: '', created_at: '2026-10-24T20:00:00Z' },
    // Last year's: not this review's business.
    { id: 'pb4', user_id: ME, species: 'Largemouth Bass', size_label: '5 lb', caught_at: '2025-08-01', photo_url: '', created_at: '2025-08-01T20:00:00Z' },
  ],
  tournaments: [
    { id: 't1', name: 'Fluke Derby', unit: 'in', starts_on: '2026-06-01', ends_on: '2026-07-31' },
    { id: 't2', name: 'Striper Showdown', unit: 'lb', starts_on: '2026-10-01', ends_on: '2026-11-30' },
    { id: 't3', name: 'Winter Perch Classic', unit: 'in', starts_on: '2026-11-15', ends_on: '2026-12-31' },
    { id: 't4', name: 'Crew Classic', unit: 'in', starts_on: '2026-08-01', ends_on: '2026-08-31' },
  ],
  tournamentEntries: [
    { id: 'e1', tournament_id: 't1', user_id: ME, species: 'Fluke / Flounder', size: 21.5, caught_at: '2026-07-04', photo_url: '', created_at: '2026-07-04T18:00:00Z' },
    { id: 'e2', tournament_id: 't1', user_id: ME, species: 'Fluke / Flounder', size: 19, caught_at: '2026-06-20', photo_url: '', created_at: '2026-06-20T18:00:00Z' },
    { id: 'e3', tournament_id: 't1', user_id: 'marta', species: 'Fluke / Flounder', size: 23, caught_at: '2026-07-11', photo_url: '', created_at: '2026-07-11T18:00:00Z' },
    { id: 'e4', tournament_id: 't1', user_id: 'kev', species: 'Fluke / Flounder', size: 20, caught_at: '2026-07-12', photo_url: '', created_at: '2026-07-12T18:00:00Z' },
    { id: 'e5', tournament_id: 't2', user_id: ME, species: 'Striped Bass', size: 14, caught_at: '2026-11-07', photo_url: '', created_at: '2026-11-07T18:00:00Z' },
    { id: 'e6', tournament_id: 't2', user_id: 'marta', species: 'Striped Bass', size: 12, caught_at: '2026-11-01', photo_url: '', created_at: '2026-11-01T18:00:00Z' },
    { id: 'e7', tournament_id: 't2', user_id: 'sam', species: 'Striped Bass', size: 9, caught_at: '2026-10-20', photo_url: '', created_at: '2026-10-20T18:00:00Z' },
    { id: 'e8', tournament_id: 't3', user_id: ME, species: 'Yellow Perch', size: 11, caught_at: '2026-11-28', photo_url: '', created_at: '2026-11-28T18:00:00Z' },
    { id: 'e9', tournament_id: 't3', user_id: 'marta', species: 'Yellow Perch', size: 12.5, caught_at: '2026-11-29', photo_url: '', created_at: '2026-11-29T18:00:00Z' },
    { id: 'e10', tournament_id: 't4', user_id: 'kev', species: 'Bluefish', size: 30, caught_at: '2026-08-08', photo_url: '', created_at: '2026-08-08T18:00:00Z' },
  ],
  trips: [
    { id: 'trip1', name: 'Montauk Blitz', location: 'Montauk', starts_on: '2026-07-03', ends_on: '2026-07-05', max_spots: null },
    { id: 'trip2', name: 'Salmon River Run', location: 'Pulaski', starts_on: '2026-10-23', ends_on: '2026-10-25', max_spots: null },
    // Hasn't started yet.
    { id: 'trip3', name: 'Ice Camp', location: 'Lake Hopatcong', starts_on: '2026-12-20', ends_on: '2026-12-22', max_spots: null },
    // One spot, and Kev got it: Robin is on the waitlist.
    { id: 'trip4', name: 'Canyon Run', location: 'Hudson Canyon', starts_on: '2026-08-21', ends_on: '2026-08-22', max_spots: 1 },
  ],
  tripAttendees: [
    { id: 'a1', trip_id: 'trip1', user_id: ME, angler_name: 'Robin', created_at: '2026-05-01T10:00:00Z' },
    { id: 'a2', trip_id: 'trip1', user_id: 'marta', angler_name: 'Marta', created_at: '2026-05-02T10:00:00Z' },
    { id: 'a3', trip_id: 'trip1', user_id: 'kev', angler_name: 'Kev', created_at: '2026-05-03T10:00:00Z' },
    { id: 'a4', trip_id: 'trip2', user_id: ME, angler_name: 'Robin', created_at: '2026-09-01T10:00:00Z' },
    { id: 'a5', trip_id: 'trip2', user_id: 'marta', angler_name: 'Marta', created_at: '2026-09-02T10:00:00Z' },
    { id: 'a6', trip_id: 'trip3', user_id: ME, angler_name: 'Robin', created_at: '2026-11-01T10:00:00Z' },
    { id: 'a7', trip_id: 'trip3', user_id: 'sam', angler_name: 'Sam', created_at: '2026-11-02T10:00:00Z' },
    { id: 'a8', trip_id: 'trip4', user_id: 'kev', angler_name: 'Kev', created_at: '2026-07-01T10:00:00Z' },
    { id: 'a9', trip_id: 'trip4', user_id: ME, angler_name: 'Robin', created_at: '2026-07-02T10:00:00Z' },
  ],
  tripCatches: [
    { id: 'c1', trip_id: 'trip1', user_id: ME, species: 'Fluke / Flounder', length_in: 21.5, caught_at: '2026-07-04', photo_url: '', created_at: '2026-07-04T17:00:00Z' },
    { id: 'c2', trip_id: 'trip1', user_id: ME, species: 'Fluke / Flounder', length_in: 18, caught_at: '2026-07-04', photo_url: '', created_at: '2026-07-04T17:10:00Z' },
    { id: 'c3', trip_id: 'trip1', user_id: ME, species: 'Fluke / Flounder', length_in: 17, caught_at: '2026-07-04', photo_url: '', created_at: '2026-07-04T17:20:00Z' },
    { id: 'c4', trip_id: 'trip1', user_id: ME, species: 'Bluefish', length_in: 24, caught_at: '2026-07-05', photo_url: '', created_at: '2026-07-05T17:00:00Z' },
    { id: 'c5', trip_id: 'trip2', user_id: ME, species: 'Tautog', length_in: 18, caught_at: '2026-10-24', photo_url: '', created_at: '2026-10-24T17:00:00Z' },
  ],
  likesReceived: [
    { kind: 'fish_year_catch', targetId: 'fy6', userId: 'marta' },
    { kind: 'fish_year_catch', targetId: 'fy6', userId: 'kev' },
    { kind: 'tournament_entry', targetId: 'e1', userId: 'marta' },
    { kind: 'personal_best', targetId: 'pb1', userId: 'marta' },
    { kind: 'personal_best', targetId: 'pb1', userId: 'sam' },
    // His own, which is nobody noticing.
    { kind: 'fish_year_catch', targetId: 'fy4', userId: ME },
  ],
  commentsReceived: [
    { kind: 'personal_best', targetId: 'pb1', userId: 'marta' },
    { kind: 'personal_best', targetId: 'pb1', userId: ME },
  ],
  likesGiven: 12,
  waypoints: 7,
  game: {
    total: 120,
    notable: [
      { id: 'g1', species: 'cobia', rarity: 'epic', size_in: 48 },
      { id: 'g2', species: 'bluemarlin', rarity: 'legendary', size_in: 132 },
    ],
    derbyWins: ['2026-W31', '2025-W50'],
  },
};
