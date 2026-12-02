import { MONTHS } from './catchDestinations';
import speciesIcon from './speciesOptions';
import { splitRoster } from './tripMath';
import { shortDate } from './tripShare';
import { speciesLabel as gameSpeciesLabel } from './gameSpecies';
import { yearIsOver } from './reviewSeason';

// The Year of Fish: what a member's year on the water says, worked out from what they
// logged. Everything here is pure — rows in, the review out — and every sentence the page
// shows is written here, so the rules and the words are tested together without the page.
//
// buildYearReview() takes the member's rows for one year (the provider's getYearReview reads
// them) and gives back the numbers and `slides`: the story, in order, one slide for each
// thing there is something to say about. A slide nobody has anything for is left out, never
// shown as a row of dashes, and a year with nothing in it still gets a kind word.
//
// One fish, counted once. The Log a catch form writes a fish to every place it counts — the
// Fish Year board, a personal best, a tournament, a trip — as a row in each table. So the
// rows are folded back into fish: rows of the same species on the same day are the same fish
// across tables (three fluke on a trip day, the biggest of them also on a tournament board
// and the Fish Year board, are three fish, not five).

const DAY_MS = 86400000;
const pad = (value) => String(value).padStart(2, '0');

// The viewer's own date for an instant: a fish logged at nine at night was caught that day,
// wherever the server keeps its clock.
export function localDay(instant) {
  if (!instant) return '';
  const date = new Date(instant);
  return Number.isNaN(date.getTime()) ? '' : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const dayNumber = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const isWeekend = (day) => { const weekday = new Date(`${day}T12:00:00Z`).getUTCDay(); return weekday === 0 || weekday === 6; };
const keyOf = (species) => String(species || '').trim().toLowerCase();
const positive = (value) => { const number = Number(value); return Number.isFinite(number) && number > 0 ? number : null; };
const larger = (a, b) => (a === null ? b : b === null ? a : Math.max(a, b));
const plural = (number, one, many = `${one}s`) => (number === 1 ? one : many);

export const count = (value) => Number(value || 0).toLocaleString('en-US');
// A length or a weight as it is said: to a tenth, and no ".0".
export const sized = (value) => String(Math.round(Number(value) * 10) / 10);

export function ordinal(number) {
  const tens = number % 100;
  if (tens >= 11 && tens <= 13) return `${number}th`;
  return `${number}${['th', 'st', 'nd', 'rd'][number % 10] || 'th'}`;
}

// "a", "a and b", "a, b and c".
export function listed(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

// A species as it reads in the middle of a sentence: "Fluke / Flounder" is a fluke, and a
// Striped Bass is a striped bass (but an Atlantic salmon keeps its ocean).
const PROPER = new Set(['atlantic', 'pacific', 'spanish', 'american', 'arctic', 'california']);
export function plainSpecies(name) {
  return String(name || '').split(' / ')[0].trim().toLowerCase().split(' ')
    .map((word) => (PROPER.has(word) ? word[0].toUpperCase() + word.slice(1) : word)).join(' ');
}

// What a free-text size says: personal bests keep theirs as text ("24 in · 5 lb", `31"`).
const INCHES = /(\d+(?:\.\d+)?)\s*(?:inches|inch|in\b|["”″])/i;
const POUNDS = /(\d+(?:\.\d+)?)\s*(?:pounds|pound|lbs?\b|#)/i;
export function parseSize(label) {
  const text = String(label || '');
  const inches = INCHES.exec(text);
  const pounds = POUNDS.exec(text);
  return { lengthIn: inches ? positive(inches[1]) : null, weightLb: pounds ? positive(pounds[1]) : null };
}

// --- The member's rows, one shape -----------------------------------------------------------

// Every row the member logged for the year, whichever table it is in: { source, id, species,
// date (or null where only the month is known), monthIndex, lengthIn, weightLb, photoUrl }.
function myRows({ year, userId, fishYearCatches, personalBests, tournaments, tournamentEntries, tripCatches }) {
  const inYear = (day) => Boolean(day) && day.startsWith(`${year}-`);
  const monthOf = (day) => Number(day.slice(5, 7)) - 1;
  const unitOf = new Map(tournaments.map((tournament) => [tournament.id, tournament.unit === 'lb' ? 'lb' : 'in']));
  const rows = [];

  for (const row of fishYearCatches) {
    if (row.user_id !== userId || Number(row.year) !== year) continue;
    // The board goes by the month the catch was logged for; the day is only known where one
    // was given (the first season's catches, carried over from the old log, have none).
    const day = row.caught_at ? String(row.caught_at).slice(0, 10) : '';
    const named = MONTHS.indexOf(row.month);
    const monthIndex = inYear(day) ? monthOf(day) : named >= 0 ? named : null;
    rows.push({ source: 'fishYear', id: row.id, species: row.species, date: inYear(day) ? day : null, monthIndex, lengthIn: null, weightLb: null, sizeLabel: '', photoUrl: row.photo_url || '', createdAt: row.created_at || '' });
  }
  for (const row of personalBests) {
    if (row.user_id && row.user_id !== userId) continue;
    const day = row.caught_at ? String(row.caught_at).slice(0, 10) : localDay(row.created_at);
    if (!inYear(day)) continue;
    rows.push({ source: 'best', id: row.id, species: row.species, date: day, monthIndex: monthOf(day), ...parseSize(row.size_label), sizeLabel: row.size_label || '', photoUrl: row.photo_url || '', createdAt: row.created_at || '' });
  }
  for (const row of tournamentEntries) {
    if (row.user_id !== userId) continue;
    const day = row.caught_at ? String(row.caught_at).slice(0, 10) : localDay(row.created_at);
    if (!inYear(day)) continue;
    const unit = unitOf.get(row.tournament_id) || 'in';
    rows.push({ source: 'tournament', id: row.id, species: row.species, date: day, monthIndex: monthOf(day), lengthIn: unit === 'in' ? positive(row.size) : null, weightLb: unit === 'lb' ? positive(row.size) : null, sizeLabel: '', photoUrl: row.photo_url || '', createdAt: row.created_at || '', tournamentId: row.tournament_id });
  }
  for (const row of tripCatches) {
    if (row.user_id !== userId) continue;
    const day = row.caught_at ? String(row.caught_at).slice(0, 10) : localDay(row.created_at);
    if (!inYear(day)) continue;
    rows.push({ source: 'trip', id: row.id, species: row.species, date: day, monthIndex: monthOf(day), lengthIn: positive(row.length_in), weightLb: null, sizeLabel: '', photoUrl: row.photo_url || '', createdAt: row.created_at || '', tripId: row.trip_id });
  }
  return rows;
}

// Which table's photo and wording a fish takes when it is in more than one: the one where
// the most was said about it.
const SOURCES = ['tournament', 'trip', 'best', 'fishYear'];
const bigger = (a, b) => (b.lengthIn || 0) - (a.lengthIn || 0) || (b.weightLb || 0) - (a.weightLb || 0) || String(a.createdAt).localeCompare(String(b.createdAt));

function oneFish(rows) {
  const dated = rows.find((row) => row.date);
  const fish = {
    species: rows[0].species, key: keyOf(rows[0].species), date: dated ? dated.date : null, monthIndex: dated ? dated.monthIndex : rows[0].monthIndex,
    lengthIn: null, weightLb: null, sizeLabel: '', photoUrl: '', sources: [], ids: {}, tournamentId: null, tripId: null,
  };
  for (const row of rows) addRow(fish, row);
  return fish;
}

function addRow(fish, row) {
  fish.sources.push(row.source);
  fish.ids[row.source] = row.id;
  fish.lengthIn = larger(fish.lengthIn, row.lengthIn);
  fish.weightLb = larger(fish.weightLb, row.weightLb);
  if (!fish.sizeLabel && row.sizeLabel) fish.sizeLabel = row.sizeLabel;
  if (!fish.photoUrl && row.photoUrl) fish.photoUrl = row.photoUrl;
  if (row.tournamentId) fish.tournamentId = row.tournamentId;
  if (row.tripId) fish.tripId = row.tripId;
}

// Rows folded into fish. Within a species and a day, a table's rows are that many fish, and
// the day's fish are as many as the table with the most (paired off biggest first).
export function foldIntoFish(rows) {
  const days = new Map();
  const undated = [];
  for (const row of rows) {
    if (!row.date) { undated.push(row); continue; }
    const key = `${keyOf(row.species)}|${row.date}`;
    if (!days.has(key)) days.set(key, {});
    const bySource = days.get(key);
    (bySource[row.source] = bySource[row.source] || []).push(row);
  }
  const fish = [];
  for (const bySource of days.values()) {
    const lists = SOURCES.map((source) => (bySource[source] || []).sort(bigger));
    const most = Math.max(...lists.map((list) => list.length));
    for (let index = 0; index < most; index += 1) fish.push(oneFish(lists.map((list) => list[index]).filter(Boolean)));
  }
  // A catch with only its month: the same fish as one of that species and month logged
  // somewhere with its day, if there is one that table hasn't claimed; else a fish of its own.
  for (const row of undated) {
    const match = fish.find((candidate) => candidate.key === keyOf(row.species) && candidate.monthIndex === row.monthIndex && !candidate.sources.includes(row.source));
    if (match) addRow(match, row);
    else fish.push(oneFish([row]));
  }
  return fish.sort((a, b) => (a.monthIndex ?? 12) - (b.monthIndex ?? 12) || String(a.date || '~').localeCompare(String(b.date || '~')));
}

// --- The parts of a year --------------------------------------------------------------------

function catchStats(fish) {
  const dated = fish.filter((one) => one.date);
  const perDay = new Map();
  dated.forEach((one) => perDay.set(one.date, (perDay.get(one.date) || 0) + 1));
  const busiest = [...perDay.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const byMonth = MONTHS.map((name, index) => fish.filter((one) => one.monthIndex === index).length);
  const most = Math.max(...byMonth);
  const weekend = dated.filter((one) => isWeekend(one.date)).length;
  return {
    total: fish.length, days: perDay.size, first: dated[0] || null, last: dated[dated.length - 1] || null,
    busiestDay: busiest && busiest[1] >= 2 ? { date: busiest[0], count: busiest[1] } : null,
    byMonth, topMonth: most > 0 ? byMonth.indexOf(most) : null,
    dated: dated.length, weekendShare: dated.length ? weekend / dated.length : null,
  };
}

function speciesStats(fish) {
  const tally = new Map();
  for (const one of fish) {
    if (!one.key) continue;
    const entry = tally.get(one.key) || { name: one.species, count: 0 };
    entry.count += 1;
    tally.set(one.key, entry);
  }
  const top = [...tally.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).map((entry) => ({ ...entry, icon: speciesIcon(entry.name) }));
  return { count: top.length, top };
}

// The longest run of months in a row with a fish, and which months.
function longestRun(caught) {
  let best = { length: 0, from: null, to: null };
  let start = null;
  for (let month = 0; month <= 12; month += 1) {
    if (month < 12 && caught.has(month)) { if (start === null) start = month; continue; }
    if (start !== null && month - start > best.length) best = { length: month - start, from: start, to: month - 1 };
    start = null;
  }
  return best;
}

// The Fish Year board: a fish in every month. `state` for each month is caught, missed,
// open (this month, and still time) or ahead (hasn't come yet).
function fishYearStats({ year, today, userId, fishYearCatches }) {
  const byAngler = new Map();
  for (const row of fishYearCatches) {
    const month = MONTHS.indexOf(row.month);
    if (Number(row.year) !== year || month < 0) continue;
    if (!byAngler.has(row.user_id)) byAngler.set(row.user_id, new Set());
    byAngler.get(row.user_id).add(month);
  }
  const mine = byAngler.get(userId) || new Set();
  const over = yearIsOver(year, today);
  const thisMonth = over ? 12 : String(today).startsWith(`${year}-`) ? Number(String(today).slice(5, 7)) - 1 : -1;
  const months = MONTHS.map((name, index) => ({ name, short: name.slice(0, 3), state: mine.has(index) ? 'caught' : index > thisMonth ? 'ahead' : index === thisMonth ? 'open' : 'missed' }));
  const filled = mine.size;
  const others = [...byAngler.entries()].filter(([id]) => id !== userId).map(([, set]) => set.size);
  return {
    months, filled, possible: Math.min(12, thisMonth + 1), run: longestRun(mine),
    openMonth: months.find((month) => month.state === 'open')?.name || null,
    missed: months.filter((month) => month.state === 'missed').map((month) => month.name),
    // Where that puts them among everyone on the board (the same number of months shares a place).
    place: filled ? 1 + others.filter((size) => size > filled).length : null,
    tied: others.filter((size) => size === filled).length,
    anglers: byAngler.size,
  };
}

function biggestFish(fish) {
  const longest = fish.filter((one) => one.lengthIn).sort((a, b) => b.lengthIn - a.lengthIn || String(a.date).localeCompare(String(b.date)))[0];
  if (longest) return { ...longest, measure: 'length', figure: sized(longest.lengthIn), unit: 'in' };
  const heaviest = fish.filter((one) => one.weightLb).sort((a, b) => b.weightLb - a.weightLb || String(a.date).localeCompare(String(b.date)))[0];
  return heaviest ? { ...heaviest, measure: 'weight', figure: sized(heaviest.weightLb), unit: 'lb' } : null;
}

// Where the member finished in each tournament they entered: by their biggest fish against
// everyone else's biggest, which is how a board is won. The same size shares a place.
function tournamentStats({ today, userId, tournaments, tournamentEntries }) {
  const results = [];
  for (const tournament of tournaments) {
    const best = new Map();
    let mine = null;
    for (const entry of tournamentEntries) {
      if (entry.tournament_id !== tournament.id) continue;
      const entered = positive(entry.size) || 0;
      if (entered > (best.get(entry.user_id) || 0)) best.set(entry.user_id, entered);
      if (entry.user_id === userId && (!mine || entered > (positive(mine.size) || 0))) mine = entry;
    }
    if (!mine) continue;
    const mySize = best.get(userId) || 0;
    results.push({
      id: tournament.id, name: tournament.name, unit: tournament.unit === 'lb' ? 'lb' : 'in', size: mySize, species: mine.species,
      place: 1 + [...best.values()].filter((other) => other > mySize).length, anglers: best.size,
      ended: tournament.ends_on < today, endsOn: tournament.ends_on,
    });
  }
  results.sort((a, b) => String(a.endsOn).localeCompare(String(b.endsOn)));
  const finished = results.filter((result) => result.ended);
  const pick = (list) => [...list].sort((a, b) => a.place - b.place || b.anglers - a.anglers || String(b.endsOn).localeCompare(String(a.endsOn)))[0] || null;
  return {
    entered: results.length, results, best: pick(finished), running: results.filter((result) => !result.ended),
    wins: finished.filter((result) => result.place === 1).length, podiums: finished.filter((result) => result.place <= 3).length,
  };
}

// Trips the member went on (going, not waitlisted) that had started by today: how many, how
// many days of the year they took, where, and who was along most.
function tripStats({ year, today, userId, trips, tripAttendees, profiles, fish }) {
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  const until = today < last ? today : last;
  const nameOf = new Map(profiles.map((profile) => [profile.id, profile]));
  const went = [];
  const along = new Map();
  for (const trip of [...trips].sort((a, b) => String(a.starts_on).localeCompare(String(b.starts_on)))) {
    if (trip.starts_on > until || trip.ends_on < first) continue;
    const { going } = splitRoster(tripAttendees.filter((attendee) => attendee.trip_id === trip.id), trip.max_spots);
    if (!going.some((attendee) => attendee.user_id === userId)) continue;
    const from = trip.starts_on < first ? first : trip.starts_on;
    const to = trip.ends_on > until ? until : trip.ends_on;
    went.push({ id: trip.id, name: trip.name, place: String(trip.location || '').trim(), startsOn: trip.starts_on, endsOn: trip.ends_on, days: dayNumber(to) - dayNumber(from) + 1 });
    for (const attendee of going) {
      if (attendee.user_id === userId) continue;
      const known = nameOf.get(attendee.user_id);
      const entry = along.get(attendee.user_id) || { userId: attendee.user_id, name: known?.display_name || attendee.angler_name || 'Angler', avatarUrl: known?.avatar_url || '', trips: 0 };
      entry.trips += 1;
      along.set(attendee.user_id, entry);
    }
  }
  const tripIds = new Set(went.map((trip) => trip.id));
  return {
    count: went.length, list: went, days: went.reduce((sum, trip) => sum + trip.days, 0),
    places: [...new Set(went.map((trip) => trip.place).filter(Boolean))],
    buddies: [...along.values()].sort((a, b) => b.trips - a.trips || a.name.localeCompare(b.name)),
    fish: fish.filter((one) => one.tripId && tripIds.has(one.tripId)).length,
  };
}

// What the crew made of it: likes and comments on what the member posted for the year, the
// post they liked best, who was loudest about it, and how many likes went the other way.
const POST_KINDS = { fishYear: 'fish_year_catch', best: 'personal_best', tournament: 'tournament_entry' };
function crewStats({ userId, fish, likesReceived, commentsReceived, likesGiven, profiles }) {
  const posts = new Map();
  for (const one of fish) {
    for (const [source, kind] of Object.entries(POST_KINDS)) if (one.ids[source]) posts.set(`${kind}:${one.ids[source]}`, { fish: one, likes: 0, comments: 0 });
  }
  const fans = new Map();
  let likes = 0;
  let comments = 0;
  const tally = (reactions, field) => {
    for (const reaction of reactions) {
      const post = posts.get(`${reaction.kind}:${reaction.targetId}`);
      if (!post || reaction.userId === userId) continue;
      post[field] += 1;
      if (field === 'likes') likes += 1; else comments += 1;
      fans.set(reaction.userId, (fans.get(reaction.userId) || 0) + 1);
    }
  };
  tally(likesReceived, 'likes');
  tally(commentsReceived, 'comments');
  // One fish is one post however many boards it is on: its likes are all of theirs.
  const perFish = new Map();
  for (const post of posts.values()) {
    const entry = perFish.get(post.fish) || { fish: post.fish, likes: 0, comments: 0 };
    entry.likes += post.likes;
    entry.comments += post.comments;
    perFish.set(post.fish, entry);
  }
  const favourite = [...perFish.values()].filter((entry) => entry.likes + entry.comments > 0).sort((a, b) => b.likes - a.likes || b.comments - a.comments || String(b.fish.date).localeCompare(String(a.fish.date)))[0] || null;
  const nameOf = new Map(profiles.map((profile) => [profile.id, profile]));
  const loudest = [...fans.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    likes, comments, given: Number(likesGiven) || 0, favourite,
    // A biggest fan is somebody who came back: one like is not a fan.
    fan: loudest && loudest[1] >= 2 && nameOf.get(loudest[0]) ? { userId: loudest[0], name: nameOf.get(loudest[0]).display_name || 'Angler', avatarUrl: nameOf.get(loudest[0]).avatar_url || '', count: loudest[1] } : null,
  };
}

// Cast & Catch, the club's own game: how many were landed this year, the rarest of them, and
// the weekly derbies won (a win is kept as its ISO week, "2026-W31").
const RARITY_RANK = { legendary: 5, epic: 4, rare: 3, uncommon: 2, common: 1 };
function gameStats({ year, game }) {
  const notable = [...(game?.notable || [])].sort((a, b) => (RARITY_RANK[b.rarity] || 0) - (RARITY_RANK[a.rarity] || 0) || Number(b.size_in || 0) - Number(a.size_in || 0));
  const best = notable[0] || null;
  return {
    total: Math.max(Number(game?.total) || 0, notable.length),
    legendary: notable.filter((row) => row.rarity === 'legendary').length,
    best: best ? { species: gameSpeciesLabel(best.species), key: best.species, rarity: best.rarity, sizeIn: positive(best.size_in) } : null,
    derbyWins: (game?.derbyWins || []).filter((key) => String(key).startsWith(`${year}-W`)).length,
  };
}

// --- The angler type ------------------------------------------------------------------------
// One of these, the first that fits, in this order: the rarer the feat, the earlier it is
// asked about. The lines are a ribbing, never a telling-off. Each has a fish that stands for
// it (a shark for the shark); where it has none, it is the fish they caught most.
const TYPES = [
  { key: 'shark', icon: 'shark', title: 'The Tournament Shark', line: 'Put a board up and you\'re on top of it. The crew has stopped being surprised.', fits: (r) => r.tournaments.wins >= 1 && r.tournaments.best.anglers >= 2 },
  { key: 'completionist', icon: 'stripedbass', title: 'The Calendar Completionist', line: 'A fish in every month. Snow, heat, whatever: you were out there.', fits: (r) => r.fishYear.possible >= 6 && r.fishYear.filled >= r.fishYear.possible },
  { key: 'collector', icon: 'mahimahi', title: 'The Species Collector', line: 'If it swims, you want it on the list.', fits: (r) => r.species.count >= 8 },
  { key: 'trophy', icon: 'swordfish', title: 'The Trophy Hunter', line: 'You don\'t count fish. You measure them.', fits: (r) => r.bests.length >= 4 || (r.biggest && r.biggest.measure === 'length' && r.biggest.lengthIn >= 30) },
  { key: 'roadie', icon: 'salmon', title: 'The Road Tripper', line: 'Have rod, will travel. Somebody else can drive home.', fits: (r) => r.trips.count >= 3 },
  { key: 'specialist', icon: null, title: 'The Specialist', line: (r) => `${capital(plainSpecies(r.species.top[0].name))}. Always ${plainSpecies(r.species.top[0].name)}. You know what you like.`, fits: (r) => r.catches.total >= 5 && Boolean(r.species.top[0]) && r.species.top[0].count / r.catches.total >= 0.6 },
  { key: 'weekday', icon: 'catfish', title: 'The Sick-Day Specialist', line: 'Most of your fish came on a weekday. We won\'t tell your boss.', fits: (r) => r.catches.dated >= 6 && r.catches.weekendShare <= 0.25 },
  { key: 'weekender', icon: 'largemouth', title: 'The Weekend Warrior', line: 'Five days of thinking about it, two days of doing it.', fits: (r) => r.catches.dated >= 6 && r.catches.weekendShare >= 0.75 },
  { key: 'hype', icon: 'bluegill', title: 'The Hype Machine', line: 'Nobody posts a fish without hearing from you. Every crew needs one.', fits: (r) => r.crew.given >= 15 && r.crew.given > r.catches.total },
  { key: 'gamer', icon: 'bluemarlin', title: 'The Dock Gamer', line: 'More pixels than scales this year. They still count. Sort of.', fits: (r) => r.game.total >= 50 && r.game.total >= r.catches.total * 5 },
  { key: 'regular', icon: null, title: 'The Regular', line: 'Shows up, catches fish, goes home happy. The backbone of this club.', fits: (r) => r.catches.total >= 3 },
  { key: 'picky', icon: null, title: 'The Quality-Over-Quantity Angler', line: 'Not many fish. But you remember every one of them.', fits: (r) => r.catches.total >= 1 },
  { key: 'ghost', icon: 'flounder', title: 'The One That Got Away', line: 'Nothing on the books this year. The water\'s still there, and so are we.', fits: () => true },
];
const capital = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text);
// What to call them: their first name, or "Angler" for a profile nobody has named yet.
const firstName = (displayName) => { const name = String(displayName || '').trim(); return !name || name.toLowerCase() === 'new angler' ? 'Angler' : name.split(/\s+/)[0]; };

function anglerType(review) {
  const type = TYPES.find((candidate) => candidate.fits(review));
  return { key: type.key, title: type.title, line: typeof type.line === 'function' ? type.line(review) : type.line, icon: type.icon || review.species.top[0]?.icon || 'largemouth' };
}

// --- The story ------------------------------------------------------------------------------
// Each slide: { key, theme, eyebrow, figure, unit, title, lines } and whatever its picture
// needs. `theme` is one of the page's four grounds (ink, mint, coral, teal), set here so the
// run of colours is part of the story's order and not the page's business.
function slidesFor(review) {
  const { year, final, name, catches, species, fishYear, biggest, bests, tournaments, trips, crew, game, type } = review;
  const slides = [];
  const topSpecies = species.top[0] || null;
  // A sticker for a slide that has no picture of its own: their fish, a different one each time
  // while there are different ones.
  const sticker = (turn, otherwise = 'stripedbass') => (species.top.length ? species.top[turn % species.top.length].icon : otherwise);

  slides.push({
    key: 'intro', theme: 'ink', eyebrow: 'YEAR OF FISH', figure: String(year),
    title: `${name}, here's your year on the water.`,
    lines: [final ? 'The books are closed. Let\'s see how it went.' : 'So far, anyway: it keeps counting until New Year\'s Eve.'],
    icon: sticker(0),
  });

  if (catches.total === 0) {
    slides.push({
      key: 'quiet', theme: 'teal', eyebrow: 'THE COUNT', figure: '0', title: 'fish on the books this year.',
      lines: ['It happens. The fish were safe from you.', final ? 'Next year is a clean sheet.' : 'There\'s still time: go and log one.'],
      icon: 'flounder',
    });
  } else {
    const lines = [];
    if (catches.days >= 2) lines.push(`On ${count(catches.days)} different days.`);
    else if (catches.days === 1 && catches.total >= 2) lines.push('All of them on one glorious day.');
    if (catches.first) lines.push(`First of the year: ${plainSpecies(catches.first.species)}, ${shortDate(catches.first.date)}.`);
    if (catches.busiestDay) lines.push(`Best day: ${shortDate(catches.busiestDay.date)}, with ${count(catches.busiestDay.count)} fish.`);
    slides.push({ key: 'catches', theme: 'mint', eyebrow: 'THE COUNT', figure: count(catches.total), title: catches.total === 1 ? 'fish logged. One. But it counts.' : 'fish logged.', lines, icon: sticker(1) });

    if (topSpecies) {
      const speciesLines = [];
      if (species.count >= 2 && topSpecies.count >= 2 && topSpecies.count / catches.total >= 0.4) speciesLines.push(`Mostly ${plainSpecies(topSpecies.name)}: ${count(topSpecies.count)} of your ${count(catches.total)}.`);
      // The five caught most are drawn, and how many more there were is said under them
      // (`more`), never under the count: "9 different species. And 4 more besides." read as
      // thirteen. `icon` is the fish the page draws big where the lineup is a short one.
      slides.push({
        key: 'species', theme: 'teal', eyebrow: 'THE LINEUP', figure: count(species.count),
        title: species.count === 1 ? `species: ${plainSpecies(topSpecies.name)}. You know what you like.` : 'different species.',
        lines: speciesLines, species: species.top.slice(0, 5), more: species.count > 5 ? `And ${count(species.count - 5)} more besides.` : '', icon: topSpecies.icon,
      });
    }

    if (catches.total >= 3 && catches.topMonth !== null) {
      const monthLines = [];
      if (catches.dated >= 6 && catches.weekendShare >= 0.75) monthLines.push('Mostly on weekends, as it should be.');
      else if (catches.dated >= 6 && catches.weekendShare <= 0.25) monthLines.push('Mostly on weekdays. We won\'t tell your boss.');
      slides.push({
        key: 'season', theme: 'ink', eyebrow: 'YOUR SEASON', figure: count(catches.byMonth[catches.topMonth]),
        unit: 'fish', title: `${MONTHS[catches.topMonth]} was your month.`, lines: monthLines,
        chart: MONTHS.map((month, index) => ({ label: month.slice(0, 1), name: month, value: catches.byMonth[index], top: index === catches.topMonth })),
      });
    }
  }

  if (fishYear.filled > 0) {
    const lines = [];
    if (fishYear.run.length >= 3 && fishYear.run.length < fishYear.filled) lines.push(`Longest run: ${fishYear.run.length} months, ${MONTHS[fishYear.run.from]} to ${MONTHS[fishYear.run.to]}.`);
    if (fishYear.anglers >= 2 && fishYear.place === 1) lines.push(fishYear.tied ? 'Nobody in the crew filled more.' : 'More than anybody else in the crew.');
    else if (fishYear.anglers >= 3 && fishYear.place <= 3) lines.push(`Only ${fishYear.place - 1} of the crew filled more.`);
    if (fishYear.openMonth) lines.push(`${fishYear.openMonth} is still open. You know what to do.`);
    else if (final && fishYear.missed.length >= 1 && fishYear.missed.length <= 3) lines.push(`The ${plural(fishYear.missed.length, 'one', 'ones')} that got away: ${listed(fishYear.missed)}.`);
    let title = `of 12 months with a fish on the board.`;
    if (fishYear.filled === 12) title = 'of 12 months. Every single one.';
    else if (!final && fishYear.filled === fishYear.possible && fishYear.possible >= 3) title = 'months out of 12, and not one missed so far.';
    slides.push({ key: 'fishYear', theme: 'coral', eyebrow: 'FISH YEAR', figure: String(fishYear.filled), title, lines, months: fishYear.months });
  }

  if (biggest) {
    const lines = [];
    if (biggest.date) lines.push(`Landed ${shortDate(biggest.date)}.`);
    const board = biggest.tournamentId ? tournaments.results.find((result) => result.id === biggest.tournamentId) : null;
    if (board) lines.push(`It went on the board at ${board.name}.`);
    else if (biggest.sources.includes('best')) lines.push('And still your personal best.');
    slides.push({
      key: 'biggest', theme: 'ink', eyebrow: biggest.measure === 'length' ? 'THE BIG ONE' : 'THE HEAVY ONE', figure: biggest.figure, unit: biggest.unit,
      title: `${capital(plainSpecies(biggest.species))}.`, lines, photo: biggest.photoUrl || '', icon: speciesIcon(biggest.species), alt: `Your ${plainSpecies(biggest.species)}`,
    });
  }

  if (bests.length > 0) {
    slides.push({
      key: 'bests', theme: 'mint', eyebrow: 'PERSONAL BESTS', figure: count(bests.length), title: `new personal ${plural(bests.length, 'best')}.`,
      lines: [], more: bests.length > 5 ? `And ${count(bests.length - 5)} more.` : '', icon: speciesIcon(bests[0].species),
      list: bests.slice(0, 5).map((best) => ({ id: best.id, label: best.species, detail: best.sizeLabel || (best.date ? shortDate(best.date) : '') })),
    });
  }

  if (tournaments.entered > 0) {
    const headline = tournaments.best || tournaments.running[0];
    const lines = [];
    let title;
    if (!tournaments.best) title = `in ${headline.name}, and it isn't over yet.`;
    else if (headline.place === 1 && headline.anglers === 1) title = `in ${headline.name}. You were also the only one in it.`;
    else if (headline.place === 1) title = `in ${headline.name}. You won it.`;
    else title = `of ${headline.anglers} in ${headline.name}. Your best finish.`;
    lines.push(`Entered ${count(tournaments.entered)} ${plural(tournaments.entered, 'tournament')}.`);
    if (tournaments.wins >= 2) lines.push(`${count(tournaments.wins)} wins. Somebody stop you.`);
    if (tournaments.best && tournaments.running.length) lines.push(`${tournaments.running[0].name} is still going: you're ${ordinal(tournaments.running[0].place)} right now.`);
    slides.push({
      key: 'tournaments', theme: 'teal', eyebrow: 'TOURNAMENTS', figure: ordinal(headline.place), title, lines, more: '', icon: speciesIcon(headline.species),
      list: tournaments.results.slice(-4).map((result) => ({ id: result.id, label: result.name, detail: `${ordinal(result.place)} of ${result.anglers} · ${sized(result.size)} ${result.unit}` })),
    });
  }

  if (trips.count > 0) {
    const lines = [`${count(trips.days)} ${plural(trips.days, 'day')} away from home.`];
    if (trips.places.length) lines.push(trips.places.length > 3 ? `${listed(trips.places.slice(0, 3))}, and more.` : `${listed(trips.places)}.`);
    // Whoever was along most is shown as a person (the page draws them); where nobody came
    // twice, the company is just named.
    const buddy = trips.buddies[0] && trips.buddies[0].trips >= 2 ? trips.buddies[0] : null;
    if (!buddy && trips.buddies.length) lines.push(`With ${listed(trips.buddies.slice(0, 3).map((one) => one.name))}${trips.buddies.length > 3 ? ' and the rest' : ''}.`);
    if (trips.fish > 0 && lines.length < 3) lines.push(`${count(trips.fish)} fish logged along the way.`);
    if (review.waypoints > 0 && lines.length < 3) lines.push(`${count(review.waypoints)} ${plural(review.waypoints, 'spot')} marked on the maps.`);
    slides.push({ key: 'trips', theme: 'coral', eyebrow: 'ON THE ROAD', figure: count(trips.count), title: `${plural(trips.count, 'trip')} with the crew.`, lines, buddy: buddy ? { ...buddy, label: `${buddy.trips} trips together` } : null, icon: sticker(2) });
  }

  if (crew.likes + crew.comments > 0) {
    const lines = [];
    if (crew.likes > 0 && crew.comments > 0) lines.push(`And ${count(crew.comments)} ${plural(crew.comments, 'comment')}.`);
    if (crew.favourite && crew.favourite.likes >= 2) lines.push(`The favourite: your ${plainSpecies(crew.favourite.fish.species)}, with ${count(crew.favourite.likes)} likes.`);
    if (crew.given > 0) lines.push(`You handed out ${count(crew.given)} ${plural(crew.given, 'like')} yourself.`);
    slides.push({
      key: 'crew', theme: 'ink', eyebrow: 'THE CREW NOTICED', figure: count(crew.likes || crew.comments),
      title: crew.likes ? `${plural(crew.likes, 'like')} on your catches.` : `${plural(crew.comments, 'comment')} on your catches.`,
      lines, photo: crew.favourite?.fish.photoUrl || '', icon: crew.favourite ? speciesIcon(crew.favourite.fish.species) : 'largemouth',
      alt: crew.favourite ? `Your ${plainSpecies(crew.favourite.fish.species)}` : '', fan: crew.fan ? { ...crew.fan, label: 'Your biggest fan' } : null,
    });
  } else if (crew.given > 0) {
    slides.push({ key: 'crew', theme: 'ink', eyebrow: 'THE CREW', figure: count(crew.given), title: `${plural(crew.given, 'like')} handed out.`, lines: ['A generous year. Somebody has to keep morale up.'], photo: '', icon: 'largemouth', alt: '', fan: null });
  }

  if (game.total > 0) {
    const lines = [];
    if (game.legendary > 0) lines.push(`${count(game.legendary)} of them legendary.`);
    if (game.best) lines.push(`The rarest: ${plainSpecies(game.best.species)}${game.best.sizeIn ? `, ${sized(game.best.sizeIn)} in` : ''}.`);
    if (game.derbyWins > 0) lines.push(`${count(game.derbyWins)} derby ${plural(game.derbyWins, 'win')}. The pennant suited you.`);
    slides.push({ key: 'game', theme: 'teal', eyebrow: 'CAST & CATCH', figure: count(game.total), title: `pixel fish landed.`, lines, icon: game.best ? game.best.key : 'largemouth' });
  }

  slides.push({ key: 'type', theme: 'mint', eyebrow: 'YOUR ANGLER TYPE', title: type.title, lines: [type.line], icon: type.icon });

  slides.push({ key: 'summary', theme: 'ink', eyebrow: `${year} · YEAR OF FISH`, title: name, lines: [type.title], stats: review.stats, icon: type.icon });
  return varied(slides);
}

// No two slides in a row on the same ground: where leaving slides out has put two together,
// the second takes the next ground along that neither of its neighbours has. (The first and
// the last keep theirs: the story opens and closes on ink.)
const GROUNDS = ['mint', 'teal', 'coral', 'ink'];
function varied(slides) {
  for (let index = 1; index < slides.length - 1; index += 1) {
    if (slides[index].theme !== slides[index - 1].theme) continue;
    const taken = new Set([slides[index - 1].theme, slides[index + 1].theme]);
    slides[index].theme = GROUNDS.find((ground) => !taken.has(ground)) || slides[index].theme;
  }
  return slides;
}

// The handful of numbers a year comes down to, for the last card: the ones this member has,
// most telling first, six at the most.
function headlineStats({ catches, species, fishYear, biggest, bests, tournaments, trips, crew }) {
  const stats = [];
  stats.push({ key: 'fish', value: count(catches.total), label: 'fish' });
  if (species.count > 0) stats.push({ key: 'species', value: count(species.count), label: 'species' });
  if (fishYear.filled > 0) stats.push({ key: 'months', value: `${fishYear.filled}/12`, label: 'months' });
  if (biggest) stats.push({ key: 'biggest', value: `${biggest.figure} ${biggest.unit}`, label: plainSpecies(biggest.species) });
  if (tournaments.best) stats.push({ key: 'finish', value: ordinal(tournaments.best.place), label: 'best finish' });
  if (trips.count > 0) stats.push({ key: 'trips', value: count(trips.count), label: plural(trips.count, 'trip') });
  if (bests.length > 0) stats.push({ key: 'bests', value: count(bests.length), label: `personal ${plural(bests.length, 'best')}` });
  if (crew.likes > 0) stats.push({ key: 'likes', value: count(crew.likes), label: plural(crew.likes, 'like') });
  return stats.slice(0, 6);
}

// What goes in a message when the member shares it: the year in a sentence.
export function shareText(review) {
  const parts = review.stats.filter((stat) => stat.key !== 'likes').slice(0, 5).map((stat) => (stat.key === 'biggest' ? `biggest ${stat.value} ${stat.label}` : stat.key === 'finish' ? `best finish ${stat.value}` : stat.key === 'months' ? `${stat.value} months` : `${stat.value} ${stat.label}`));
  return `My ${review.year} Year of Fish: ${listed(parts)}. Angler type: ${review.type.title}.`;
}

// Everything, from the rows. `today` is the viewer's own date (YYYY-MM-DD): a review of a
// year that isn't over says "so far" and leaves this month open.
export function buildYearReview({ year, today, userId, profile = {}, profiles = [], fishYearCatches = [], personalBests = [], tournaments = [], tournamentEntries = [], trips = [], tripAttendees = [], tripCatches = [], likesReceived = [], commentsReceived = [], likesGiven = 0, waypoints = 0, game = null }) {
  const rows = myRows({ year, userId, fishYearCatches, personalBests, tournaments, tournamentEntries, tripCatches });
  const fish = foldIntoFish(rows);
  const review = {
    year, final: yearIsOver(year, today),
    name: firstName(profile.display_name),
    fish,
    catches: catchStats(fish),
    species: speciesStats(fish),
    fishYear: fishYearStats({ year, today, userId, fishYearCatches }),
    biggest: biggestFish(fish),
    bests: rows.filter((row) => row.source === 'best').sort((a, b) => String(a.date).localeCompare(String(b.date))),
    tournaments: tournamentStats({ today, userId, tournaments, tournamentEntries }),
    trips: tripStats({ year, today, userId, trips, tripAttendees, profiles, fish }),
    crew: crewStats({ userId, fish, likesReceived, commentsReceived, likesGiven, profiles }),
    waypoints: Number(waypoints) || 0,
    game: gameStats({ year, game }),
  };
  review.type = anglerType(review);
  review.stats = headlineStats(review);
  // Nothing at all to show for the year, in the club or in its game.
  review.blank = review.catches.total === 0 && review.trips.count === 0 && review.tournaments.entered === 0 && review.game.total === 0 && review.crew.given === 0;
  review.slides = slidesFor(review);
  return review;
}
