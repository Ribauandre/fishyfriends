// When the Year of Fish (a member's year in review, src/YearOfFish.js) is put in front of
// people, and which year it is about. Small and on its own so Home can ask without pulling in
// the review itself.
//
// It is offered through December, for the year that is ending ("so far": it keeps counting
// until New Year's Eve), and through January, for the year that just ended. The rest of the
// year it isn't there at all: the owner wanted it "special to this time of year", so there is
// no link to it on Profile (there was, all year round) and its address goes Home.

// Who it is in front of. 'members' is everybody in the club, and is what it has been since the
// owner said "Open it" (2 December 2026), having looked at their own year on their own phone
// first. 'admin' is the preview they looked at it through: only the club's admin is shown the
// way in or can open it. It is still here for the next time something about the story changes
// enough to want looking at alone first — set it back, deploy, look, and open it again
// (reviewSeason.test.js holds the word, so it is never changed by accident).
//
// This is the app's to decide and not the database's: the story shows a member nothing they
// couldn't already see in the app, so there is nothing in it to keep from anybody, only a
// moment to choose. Who the admin is comes from the database (isAdmin, from my_membership()),
// never from a name or an address written down here.
export const REVIEW_AUDIENCE = 'members';

// Whether somebody is one of the people it is in front of: the banner and the page ask this.
export const reviewOpenTo = ({ isAdmin } = {}, audience = REVIEW_AUDIENCE) => audience === 'members' || Boolean(isAdmin);

// While it is a preview the ways in say so, so the admin knows the crew can't see them yet.
export const reviewIsPreview = (audience = REVIEW_AUDIENCE) => audience !== 'members';

// The club's records start here; an address for an earlier year has nothing to show.
export const FIRST_REVIEW_YEAR = 2025;

export const reviewPath = (year) => (year ? `/year-of-fish/${year}` : '/year-of-fish');

// `today` is the viewer's own date, YYYY-MM-DD.
export function reviewSeason(today) {
  const year = Number(String(today).slice(0, 4));
  const month = Number(String(today).slice(5, 7));
  if (month === 12) return { year, featured: true, final: false };
  if (month === 1) return { year: year - 1, featured: true, final: true };
  return { year, featured: false, final: false };
}

// The year an address asks for, if it is one there can be a review of: four digits, from the
// club's first year to this one. Anything else is null (and the page shows the season's own).
export function reviewYear(param, today) {
  if (!/^\d{4}$/.test(String(param || ''))) return null;
  const year = Number(param);
  const thisYear = Number(String(today).slice(0, 4));
  return year >= FIRST_REVIEW_YEAR && year <= thisYear ? year : null;
}

// A year is closed once its last day has gone by, where the viewer is.
export const yearIsOver = (year, today) => String(today) > `${year}-12-31`;

// Whether the story is there to be opened today, by this person: in its season, by whoever it
// is in front of. Out of season it is there for nobody — with one exception, which is what a
// preview before the season is for: under a preview the admin can open it by its address at
// any time of year (there is no banner to lead them to it then).
export function reviewAvailable({ isAdmin } = {}, today, audience = REVIEW_AUDIENCE) {
  if (!reviewOpenTo({ isAdmin }, audience)) return false;
  return reviewSeason(today).featured || (reviewIsPreview(audience) && Boolean(isAdmin));
}
