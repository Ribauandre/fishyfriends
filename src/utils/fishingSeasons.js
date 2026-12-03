// Which fish are usually around, for a kind of water and a month: the "what species" half of
// the forecast page (Water > Forecast). A calendar, not a forecast — nothing here knows this
// week's water — and deliberately a modest one: a fish is listed for a month only where a
// source below says it is being caught then.
//
// Where it comes from:
//  - Salt water: On The Water magazine's month-by-month New Jersey pieces ("What's biting in
//    March / April / May / July / September in New Jersey", its New Jersey planner for
//    November and December, its tautog playbook for the winter wrecks), written by a Barnegat
//    Bay charter captain; and the Atlantic States Marine Fisheries Commission's species pages
//    for the migrations behind them (bluefish north in spring and south in autumn, summer
//    flounder inshore for the summer, tautog inshore and offshore with the bottom temperature).
//  - Fresh water: New Jersey Fish & Wildlife's trout stocking (April and May, and October),
//    its walleye spawning closure (March and April), and the ordinary split between
//    cold-water feeders (pickerel, perch, pike, trout) and warm-water ones (bass, sunfish,
//    catfish, carp, snakehead).
//
// So it is a calendar for New Jersey and the waters beside it, and it is only offered for
// places there (inCalendar). And it says when fish are AROUND, never when they may be kept:
// seasons, sizes and limits are the state's, change every year, and are not in here.

const M = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// label: the app's own name for the fish (utils/speciesOptions.js) where it has one.
// where: the kinds of water (utils/fishingWeek.js KINDS) and the months it is around in each.
// note: where to look, in the source's words made short.
export const CALENDAR = [
  { label: 'Striped Bass', where: { bay: [M.mar, M.apr, M.may, M.jun, M.oct, M.nov, M.dec], surf: [M.may, M.jun, M.oct, M.nov, M.dec], ocean: [M.may, M.jun, M.nov, M.dec] }, note: 'Back bays, rivers and inlets from March; along the beaches on the fall run, into December' },
  { label: 'Bluefish', where: { bay: [M.may, M.jun, M.jul, M.aug, M.sep], surf: [M.jun, M.jul, M.aug, M.sep, M.oct], ocean: [M.jun, M.jul, M.aug, M.sep, M.oct] }, note: 'Bays and inlets from mid-May; small ones near the inlets and in the surf all summer' },
  { label: 'Fluke / Flounder', where: { bay: [M.may, M.jun, M.jul, M.aug], surf: [M.jun, M.jul, M.aug], ocean: [M.jul, M.aug, M.sep] }, note: 'In the bays from May; out on the reefs and wrecks from late July' },
  { label: 'Weakfish', where: { bay: [M.apr, M.may, M.jun, M.jul] }, note: 'Along the marshes and in the deeper holes' },
  { label: 'Tautog', where: { ocean: [M.jan, M.feb, M.apr, M.oct, M.nov, M.dec], bay: [M.apr, M.oct, M.nov] }, note: 'Jetties and rock piles while the water is warm; the deeper wrecks as it cools' },
  { label: 'Black Sea Bass', where: { ocean: [M.may, M.jun, M.jul, M.aug, M.oct, M.nov, M.dec] }, note: 'Wrecks and reefs; the deep offshore wrecks in late fall' },
  { label: 'Winter Flounder', where: { bay: [M.mar, M.apr] }, note: 'Mud flats off the channels in the bays' },
  { label: 'White Perch', where: { bay: [M.mar, M.apr] }, note: 'Tidal rivers and creeks, where fresh water runs in' },
  { label: 'Northern Kingfish', where: { surf: [M.jul, M.aug, M.sep], bay: [M.sep] }, note: 'The surf in summer; the bays in September' },
  { label: 'Shark', where: { surf: [M.jul, M.aug] }, note: 'From the beach on the night tides' },
  { label: 'Tuna', where: { ocean: [M.jul, M.aug, M.sep, M.oct, M.nov] }, note: 'Bluefin inshore in summer and again in November; yellowfin in the canyons' },
  { label: 'Mahi Mahi', where: { ocean: [M.jul, M.aug, M.sep, M.oct] }, note: 'Offshore, under anything that floats' },
  { label: 'Trout', where: { river: [M.apr, M.may, M.jun, M.oct, M.nov, M.dec], lake: [M.apr, M.may, M.oct, M.nov] }, note: 'Stocked in April, May and October; too warm for them in most streams by July' },
  { label: 'Chain Pickerel', where: { lake: [M.jan, M.feb, M.mar, M.apr, M.oct, M.nov, M.dec] }, note: 'A cold-water feeder: weed edges, all winter' },
  { label: 'Yellow Perch', where: { lake: [M.jan, M.feb, M.mar, M.apr, M.nov, M.dec] }, note: 'Schooled up in the cold months' },
  { label: 'Northern Pike', where: { lake: [M.mar, M.apr, M.may, M.oct, M.nov], river: [M.mar, M.apr, M.may, M.oct, M.nov] }, note: 'Cool water, spring and fall' },
  { label: 'Walleye', where: { lake: [M.may, M.jun, M.oct, M.nov], river: [M.may, M.jun, M.oct, M.nov] }, note: 'After the spring spawn, and again in fall; low light' },
  { label: 'Largemouth Bass', where: { lake: [M.may, M.jun, M.jul, M.aug, M.sep, M.oct] }, note: 'Warm water: early and late in the day through summer' },
  { label: 'Smallmouth Bass', where: { lake: [M.may, M.jun, M.jul, M.aug, M.sep, M.oct], river: [M.jun, M.jul, M.aug, M.sep, M.oct] }, note: 'Warm water: rocky rivers all summer' },
  { label: 'Bluegill', where: { lake: [M.may, M.jun, M.jul, M.aug, M.sep] }, note: 'Warm shallows, on their beds from late May' },
  { label: 'Catfish', where: { lake: [M.jun, M.jul, M.aug, M.sep], river: [M.jun, M.jul, M.aug, M.sep] }, note: 'Warm water, evenings and nights' },
  { label: 'Carp', where: { lake: [M.may, M.jun, M.jul, M.aug, M.sep], river: [M.may, M.jun, M.jul, M.aug, M.sep] }, note: 'Warm shallows' },
  { label: 'Northern Snakehead', where: { lake: [M.jun, M.jul, M.aug, M.sep], river: [M.jun, M.jul, M.aug, M.sep] }, note: 'Warm, weedy water in high summer' },
];

// The calendar is New Jersey's: it is offered for a place from the Delaware Bay to Long
// Island Sound and no further, since a striper's November in Montauk is not its November in
// the Carolinas.
const REGION = { south: 38.4, north: 42.0, west: -76.0, east: -71.5 };
export const inCalendar = (place) => Boolean(place) && Number(place.lat) >= REGION.south && Number(place.lat) <= REGION.north && Number(place.lng) >= REGION.west && Number(place.lng) <= REGION.east;

// The fish usually around in a kind of water in a month (1 to 12), in the calendar's order.
export function speciesFor(kind, month) {
  return CALENDAR.filter((entry) => (entry.where[kind] || []).includes(month)).map(({ label, note }) => ({ label, note }));
}
export const speciesForPlace = (place, month) => (inCalendar(place) ? speciesFor(place.kind, month) : []);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (month) => MONTHS[month - 1] || '';
export const monthOf = (day) => Number(String(day || '').slice(5, 7));

// --- What the crew has been catching --------------------------------------------------------
// The other half of "what species", and the better one: the club's own log.
//
// One fish, once. The Log a catch form writes a fish to every place it counts — a row in each
// table — so the crew's rows ({ userId, species, day, source }, `source` naming the table)
// are folded back into fish before they are counted: for one angler, one species and one
// day, as many fish as the table with the most of them (the Year of Fish's rule, in small).
export function foldCrewRows(rows) {
  const groups = new Map();
  for (const row of rows || []) {
    if (!row || !row.userId || !row.day || !String(row.species || '').trim()) continue;
    const species = String(row.species).trim();
    const key = `${row.userId}|${species.toLowerCase()}|${row.day}`;
    const group = groups.get(key) || { species, day: row.day, bySource: new Map() };
    group.bySource.set(row.source, (group.bySource.get(row.source) || 0) + 1);
    groups.set(key, group);
  }
  const fish = [];
  for (const group of groups.values()) {
    const most = Math.max(...group.bySource.values());
    for (let count = 0; count < most; count += 1) fish.push({ species: group.species, day: group.day });
  }
  return fish;
}

// `fish` is one entry a fish ({ species, day }); this counts the last `days` of them by
// species, most first.
export const CREW_LOG_DAYS = 30;
export function crewCatches(fish, { today, days = CREW_LOG_DAYS } = {}) {
  if (!today) return [];
  const [year, month, date] = today.split('-').map(Number);
  const pad = (value) => String(value).padStart(2, '0');
  const start = new Date(Date.UTC(year, month - 1, date - days));
  const since = `${start.getUTCFullYear()}-${pad(start.getUTCMonth() + 1)}-${pad(start.getUTCDate())}`;
  const counts = new Map();
  for (const one of fish || []) {
    if (!one || !one.species || !one.day || one.day <= since || one.day > today) continue;
    const entry = counts.get(one.species) || { species: one.species, count: 0, last: '' };
    entry.count += 1;
    if (one.day > entry.last) entry.last = one.day;
    counts.set(one.species, entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : -1) || a.species.localeCompare(b.species));
}

// Where the calendar's words come from, for the page to link.
export const SEASON_SOURCES = [
  { label: 'On The Water: what\'s biting in New Jersey, month by month', href: 'https://onthewater.com/whats-biting-in-march-in-new-jersey' },
  { label: 'Atlantic States Marine Fisheries Commission: species pages', href: 'https://asmfc.org/species/' },
  { label: 'New Jersey Fish & Wildlife: fishing', href: 'https://dep.nj.gov/njfw/fishing/' },
];
