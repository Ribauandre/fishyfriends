import { REVIEW_AUDIENCE, reviewAvailable, reviewIsPreview, reviewOpenTo } from './reviewSeason';

// When it is offered and for which year is tested with the review itself (yearReview.test.js).
// This is who it is offered to.
describe('who the Year of Fish is open to', () => {
  test('as a preview it is the admin\'s alone', () => {
    expect(reviewOpenTo({ isAdmin: true }, 'admin')).toBe(true);
    expect(reviewOpenTo({ isAdmin: false }, 'admin')).toBe(false);
    expect(reviewOpenTo({}, 'admin')).toBe(false);
    expect(reviewOpenTo(undefined, 'admin')).toBe(false);
    expect(reviewIsPreview('admin')).toBe(true);
  });

  test('opened to the crew it is every member\'s, the admin\'s too, and no longer called a preview', () => {
    expect(reviewOpenTo({ isAdmin: false }, 'members')).toBe(true);
    expect(reviewOpenTo({ isAdmin: true }, 'members')).toBe(true);
    expect(reviewOpenTo({}, 'members')).toBe(true);
    expect(reviewOpenTo(undefined, 'members')).toBe(true);
    expect(reviewIsPreview('members')).toBe(false);
  });

  test('a word nobody chose opens nothing to the crew', () => {
    expect(reviewOpenTo({ isAdmin: false }, 'everyone')).toBe(false);
    expect(reviewOpenTo({ isAdmin: false }, '')).toBe(false);
    expect(reviewOpenTo({ isAdmin: true }, 'everyone')).toBe(true);
    expect(reviewIsPreview('everyone')).toBe(true);
  });

  // The switch itself, as shipped. It was 'admin' while the owner looked at their own year on
  // their own phone ("Just me first"), and went to 'members' when they said "Open it". Setting
  // it back for another preview is a deliberate edit, and this goes with it.
  test('it is open to the crew: every member has their Year of Fish', () => {
    expect(REVIEW_AUDIENCE).toBe('members');
    expect(reviewOpenTo({ isAdmin: false })).toBe(true);
    expect(reviewOpenTo({ isAdmin: true })).toBe(true);
    expect(reviewOpenTo()).toBe(true);
    expect(reviewIsPreview()).toBe(false);
  });
});

// The owner wanted it "special to this time of year": it is there through December and
// January and at no other time, for anybody — not a link on Profile all year, as it first was.
describe('when the Year of Fish can be opened', () => {
  const member = { isAdmin: false };
  const admin = { isAdmin: true };

  test('in its season, by whoever it is in front of', () => {
    for (const day of ['2026-12-01', '2026-12-31', '2027-01-01', '2027-01-31']) {
      expect(reviewAvailable(member, day, 'members')).toBe(true);
      expect(reviewAvailable(admin, day, 'members')).toBe(true);
    }
  });

  test('out of season, by nobody', () => {
    for (const day of ['2027-02-01', '2026-06-15', '2026-11-30']) {
      expect(reviewAvailable(member, day, 'members')).toBe(false);
      expect(reviewAvailable(admin, day, 'members')).toBe(false);
      expect(reviewAvailable(undefined, day, 'members')).toBe(false);
    }
  });

  test('under a preview it is the admin\'s alone in season, and the admin can look at it before the season too', () => {
    expect(reviewAvailable(admin, '2026-12-10', 'admin')).toBe(true);
    expect(reviewAvailable(member, '2026-12-10', 'admin')).toBe(false);
    // (A preview in November is how December's is looked at before the crew sees it.)
    expect(reviewAvailable(admin, '2026-11-20', 'admin')).toBe(true);
    expect(reviewAvailable(member, '2026-11-20', 'admin')).toBe(false);
  });

  test('as shipped: open to the crew, in its season only', () => {
    expect(reviewAvailable(member, '2026-12-02')).toBe(true);
    expect(reviewAvailable(member, '2027-01-31')).toBe(true);
    expect(reviewAvailable(member, '2027-02-01')).toBe(false);
    expect(reviewAvailable(admin, '2027-03-15')).toBe(false);
  });
});
