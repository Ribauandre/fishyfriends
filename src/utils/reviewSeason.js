// When the Year of Fish (a member's year in review, src/YearOfFish.js) is put in front of
// people, and which year it is about. Small and on its own so Home and Profile can ask
// without pulling in the review itself.
//
// It is offered through December, for the year that is ending ("so far": it keeps counting
// until New Year's Eve), and through January, for the year that just ended. The rest of the
// year it is still there to be opened — the year so far — but nothing points at it.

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
