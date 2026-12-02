import { REVIEW_AUDIENCE, reviewIsPreview, reviewOpenTo } from './reviewSeason';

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
