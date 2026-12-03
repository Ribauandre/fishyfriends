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

// A rough spot (migration 0056): the area a catch came from, not the spot. The position is
// snapped to the nearest point of a grid a fiftieth of a degree apart — about 2 km north to
// south, less east to west away from the equator — here, in the browser, before anything is
// sent, so the exact place never leaves the phone. No point of the earth is more than
// 1.57 km from its grid point, so a circle of a mile around it always holds the real spot;
// that circle is how a rough spot is drawn. The database holds a rough spot to the grid
// (`catch_spots_rough_on_grid`).
const GRID = 50;
export const ROUGH_RADIUS_METRES = 1609;
const snapped = (value) => Number((Math.round(value * GRID) / GRID).toFixed(PLACES));
export function roughSpot(spot) {
  const place = spot && cleanSpot(spot.lat, spot.lng);
  return place ? cleanSpot(snapped(place.lat), snapped(place.lng)) : null;
}

// The same place: the same position, and both exact or both rough (a rough spot's grid point
// is not a place anybody stood).
export const samePlace = (a, b) => Boolean(a && b) && Number(a.lat) === Number(b.lat) && Number(a.lng) === Number(b.lng)
  && Boolean(a.is_rough ?? a.isRough) === Boolean(b.is_rough ?? b.isRough);

// "40.45678° N, 74.12345° W": how a position is written for somebody to read, or to type
// into a chartplotter. A rough spot is written as rough as it is: "Within a mile of 40.46° N,
// 74.12° W" (two places, the grid's own; five would claim a precision it hasn't got).
export function formatSpot(spot) {
  const place = spot && cleanSpot(spot.lat, spot.lng);
  if (!place) return '';
  const rough = Boolean(spot.is_rough ?? spot.isRough);
  const places = rough ? 2 : PLACES;
  const part = (value, positive, negative) => `${Math.abs(value).toFixed(places)}° ${value < 0 ? negative : positive}`;
  const written = `${part(place.lat, 'N', 'S')}, ${part(place.lng, 'E', 'W')}`;
  return rough ? `Within a mile of ${written}` : written;
}

// Rows of one kind of catch, each with the spot that belongs to it as `spot` — the rows of
// catch_spots this account was allowed to read, so somebody else's private spot is simply
// not among them. A row with no spot is handed back as it came (the same object).
export function attachSpots(rows, spots, column) {
  const byCatch = new Map();
  for (const spot of spots || []) {
    const place = spot && spot[column] ? cleanSpot(spot.lat, spot.lng) : null;
    if (place) byCatch.set(spot[column], { id: spot.id, user_id: spot.user_id, lat: place.lat, lng: place.lng, is_private: Boolean(spot.is_private), is_rough: Boolean(spot.is_rough) });
  }
  if (!byCatch.size) return rows || [];
  return (rows || []).map((row) => (row && byCatch.has(row.id) ? { ...row, spot: byCatch.get(row.id) } : row));
}

// One fish is logged to every place it counts, so one photo's position sits beside several
// rows; and whether a place is private is a matter of the place, not of the post. So a
// change is made to every spot of that account's at that position, and a page that is
// showing some of them changes them all. `change` is { userId, lat, lng, isRough } with either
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
// The same goes for posting a spot rough: whoever blurs one dock mostly blurs the next.
const PRIVATE_KEY = 'fishyfriends:spot-private';
const ROUGH_KEY = 'fishyfriends:spot-rough';
function recall(key) {
  try { return window.localStorage.getItem(key) === '1'; } catch (storageError) { return false; }
}
function remember(key, on) {
  try { if (on) window.localStorage.setItem(key, '1'); else window.localStorage.removeItem(key); } catch (storageError) { /* nothing to keep */ }
}
export const recallSpotPrivate = () => recall(PRIVATE_KEY);
export const rememberSpotPrivate = (isPrivate) => remember(PRIVATE_KEY, isPrivate);
export const recallSpotRough = () => recall(ROUGH_KEY);
export const rememberSpotRough = (isRough) => remember(ROUGH_KEY, isRough);
