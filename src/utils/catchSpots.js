// Spot caught: where a catch was landed, when the photo posted with it says (migration 0050,
// components/SpotCaught.js). This file is the arithmetic: what counts as a position, how one
// is written out, which rows a change to one touches. Nothing here reads a photo
// (utils/photoLocation.js) or talks to the database (the provider).

// The column of catch_spots that names the catch, for each kind of catch.
export const SPOT_COLUMNS = {
  fish_year_catch: 'fish_year_catch_id',
  personal_best: 'personal_best_id',
  tournament_entry: 'tournament_entry_id',
  trip_catch: 'trip_catch_id',
};

// Five decimal places is about a metre, which is all a phone knows; the database keeps the
// same (numeric(…, 5)), so a position read back equals the one sent.
const PLACES = 5;
const rounded = (value) => Number(value.toFixed(PLACES));

// A position worth keeping, as { lat, lng }, or null: both numbers there and on the map, and
// not the 0, 0 a camera with no fix writes.
export function cleanSpot(lat, lng) {
  if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') return null;
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const spot = { lat: rounded(latitude), lng: rounded(longitude) };
  return spot.lat === 0 && spot.lng === 0 ? null : spot;
}

export const samePlace = (a, b) => Boolean(a && b) && Number(a.lat) === Number(b.lat) && Number(a.lng) === Number(b.lng);

// "40.45678° N, 74.12345° W": how a position is written for somebody to read, or to type
// into a chartplotter.
export function formatSpot(spot) {
  const place = spot && cleanSpot(spot.lat, spot.lng);
  if (!place) return '';
  const part = (value, positive, negative) => `${Math.abs(value).toFixed(PLACES)}° ${value < 0 ? negative : positive}`;
  return `${part(place.lat, 'N', 'S')}, ${part(place.lng, 'E', 'W')}`;
}

// Rows of one kind of catch, each with the spot that belongs to it as `spot` — the rows of
// catch_spots this account was allowed to read, so somebody else's private spot is simply
// not among them. A row with no spot is handed back as it came (the same object).
export function attachSpots(rows, spots, column) {
  const byCatch = new Map();
  for (const spot of spots || []) {
    const place = spot && spot[column] ? cleanSpot(spot.lat, spot.lng) : null;
    if (place) byCatch.set(spot[column], { id: spot.id, user_id: spot.user_id, lat: place.lat, lng: place.lng, is_private: Boolean(spot.is_private) });
  }
  if (!byCatch.size) return rows || [];
  return (rows || []).map((row) => (row && byCatch.has(row.id) ? { ...row, spot: byCatch.get(row.id) } : row));
}

// One fish is logged to every place it counts, so one photo's position sits beside several
// rows; and whether a place is private is a matter of the place, not of the post. So a
// change is made to every spot of that account's at that position, and a page that is
// showing some of them changes them all. `change` is { userId, lat, lng } with either
// `isPrivate` (made private, or shared) or `removed: true`.
export function applySpotChange(rows, change) {
  if (!change || !Array.isArray(rows)) return rows;
  let touched = false;
  const next = rows.map((row) => {
    const spot = row?.spot;
    if (!spot || spot.user_id !== change.userId || !samePlace(spot, change)) return row;
    touched = true;
    if (change.removed) { const { spot: gone, ...rest } = row; return rest; }
    return { ...row, spot: { ...spot, is_private: Boolean(change.isPrivate) } };
  });
  return touched ? next : rows;
}

// Somebody who keeps one spot private mostly wants the next one private too, and one catch
// posted without remembering to tick the box is a spot the whole club has seen. So the
// form's box starts where it was left on this device (it is only where the box starts: what
// is saved is whatever the box says when the catch is posted).
const PRIVATE_KEY = 'fishyfriends:spot-private';
export function recallSpotPrivate() {
  try { return window.localStorage.getItem(PRIVATE_KEY) === '1'; } catch (storageError) { return false; }
}
export function rememberSpotPrivate(isPrivate) {
  try { if (isPrivate) window.localStorage.setItem(PRIVATE_KEY, '1'); else window.localStorage.removeItem(PRIVATE_KEY); } catch (storageError) { /* nothing to keep */ }
}
