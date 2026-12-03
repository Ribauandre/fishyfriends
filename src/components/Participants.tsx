import * as React from 'react';
import FishYearCatchComments from './FishYearCatchComments';
import FishIllustration from './FishIllustration';
import ImageLightbox from './ImageLightbox';
import Photo from './Photo';
import LikeButton from './LikeButton';
import PostMenu from './PostMenu';
import SpotCaught from './SpotCaught';
import CatchWeather from './CatchWeather';
import speciesIcon from '../utils/speciesOptions';

// `spot`: where the catch's photo says it was taken, if its poster left that on (and, for
// anybody else, shared it): components/SpotCaught.js. `weather`: what it was doing there
// when the photo was taken, if it was logged with the catch: components/CatchWeather.js.
type Spot = { id: string; user_id: string; lat: number; lng: number; is_private: boolean };
type Weather = { day: string; hour: number | null } & Record<string, unknown>;
type Catch = { id: string; user_id: string; angler_name: string; angler_avatar_url?: string; month: string; species: string; caught_at: string | null; photo_url: string; spot?: Spot | null; weather?: Weather | null };
type SpotChange = (change: unknown) => void;
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Groups a month's catches by angler (preserving first-appearance order) so a crew member
// who logged several fish in the same month shows up as one bulked entry rather than
// crowding the board with a card per catch.
function groupByAngler(entries: Catch[]) {
  const groups: Record<string, Catch[]> = {};
  const order: string[] = [];
  for (const entry of entries) {
    if (!groups[entry.user_id]) { groups[entry.user_id] = []; order.push(entry.user_id); }
    groups[entry.user_id].push(entry);
  }
  return order.map((userId) => groups[userId]);
}

function MonthDetail({ entries, currentUserId, onDelete, highlightId, highlightCommentId, openId, onSpotChange }: { entries: Catch[]; currentUserId?: string; onDelete: (id: string) => void; highlightId?: string | null; highlightCommentId?: string | null; openId?: string | null; onSpotChange?: SpotChange }) {
  const groups = React.useMemo(() => groupByAngler(entries), [entries]);
  return <div className="month-catches">{groups.map((group) => group.length === 1
    ? <MonthCatch key={group[0].id} entry={group[0]} currentUserId={currentUserId} onDelete={onDelete} highlighted={group[0].id === highlightId} highlightCommentId={group[0].id === highlightId ? highlightCommentId : null} onSpotChange={onSpotChange} />
    : <MonthCatchGroup key={group[0].user_id} entries={group} currentUserId={currentUserId} onDelete={onDelete} highlightId={highlightId} highlightCommentId={highlightCommentId} openId={openId} onSpotChange={onSpotChange} />)}</div>;
}

// An angler's two or more fish in a month fold under their name. The fold opens for a fish a
// link points at, and for one that has just been logged (`openId`): a fish logged a second ago
// should be seen to have landed, not be somewhere under a row that says "2 fish".
function MonthCatchGroup({ entries, currentUserId, onDelete, highlightId, highlightCommentId, openId, onSpotChange }: { entries: Catch[]; currentUserId?: string; onDelete: (id: string) => void; highlightId?: string | null; highlightCommentId?: string | null; openId?: string | null; onSpotChange?: SpotChange }) {
  const containsHighlight = highlightId ? entries.some((entry) => entry.id === highlightId) : false;
  const containsNew = openId ? entries.some((entry) => entry.id === openId) : false;
  const [open, setOpen] = React.useState(containsHighlight || containsNew);
  React.useEffect(() => { if (containsHighlight || containsNew) setOpen(true); }, [containsHighlight, containsNew]);
  const [first] = entries;
  return <div className="catch-card catch-card-group">
    <button type="button" className="catch-card-group-header" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
      <span className="mini-avatar">{first.angler_avatar_url ? <Photo src={first.angler_avatar_url} alt="" fallback={first.angler_name.slice(0, 1)} /> : first.angler_name.slice(0, 1)}</span>
      <div><strong>{first.angler_name}</strong><span className="catch-card-group-meta">{entries.length} fish logged this month</span></div>
      <span className="expand-icon">{open ? '−' : '+'}</span>
    </button>
    {open && <div className="catch-card-group-detail reveal-in">
      {entries.map((entry) => <MonthCatch key={entry.id} entry={entry} currentUserId={currentUserId} onDelete={onDelete} highlighted={entry.id === highlightId} highlightCommentId={entry.id === highlightId ? highlightCommentId : null} onSpotChange={onSpotChange} />)}
    </div>}
  </div>;
}

function MonthCatch({ entry, currentUserId, onDelete, highlighted, highlightCommentId, onSpotChange }: { entry: Catch; currentUserId?: string; onDelete: (id: string) => void; highlighted?: boolean; highlightCommentId?: string | null; onSpotChange?: SpotChange }) {
  const [imageOpen, setImageOpen] = React.useState(false);
  const spot = entry.spot ? <SpotCaught spot={entry.spot} title={`${entry.angler_name}'s ${entry.species}`} onChange={onSpotChange} /> : null;
  const weather = entry.weather ? <CatchWeather weather={entry.weather} title={`${entry.angler_name}'s ${entry.species}`} /> : null;
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlighted]);
  return <div className={`catch-card ${highlighted ? 'is-shared-highlight' : ''}`} ref={ref}>
    <PostMenu
      shareData={{ title: `${entry.angler_name}'s ${entry.species}`, text: `${entry.angler_name} caught a ${entry.species}${entry.caught_at ? ` on ${entry.caught_at}` : ''} — Fish Year 2026.`, url: `${window.location.origin}/fish-year?catch=${entry.id}` }}
      onDelete={currentUserId && entry.user_id === currentUserId ? () => onDelete(entry.id) : undefined}
    />
    <button className="catch-card-media" type="button" onClick={() => entry.photo_url && setImageOpen(true)} aria-label={entry.photo_url ? `Expand ${entry.angler_name}'s catch photo` : `${entry.angler_name} caught a ${entry.species}, no photo yet`}>
      {entry.photo_url ? <Photo src={entry.photo_url} alt={`${entry.angler_name}'s ${entry.species}`} fallback={<span className="catch-card-placeholder"><FishIllustration species={speciesIcon(entry.species)} /></span>} /> : <span className="catch-card-placeholder"><FishIllustration species={speciesIcon(entry.species)} /></span>}
      <span className="catch-card-species">{entry.species}</span>
    </button>
    <div className="catch-card-caption">
      <span className="mini-avatar">{entry.angler_avatar_url ? <Photo src={entry.angler_avatar_url} alt="" fallback={entry.angler_name.slice(0, 1)} /> : entry.angler_name.slice(0, 1)}</span>
      <div><strong>{entry.angler_name}</strong><span>{entry.caught_at || ''}</span></div>
    </div>
    <div className="catch-card-actions">
      {(spot || weather) && <div className="catch-card-spot catch-extras">{spot}{weather}</div>}
      <LikeButton targetType="fish_year_catch" targetId={entry.id} ownerId={entry.user_id} />
      <FishYearCatchComments catchId={entry.id} ownerId={entry.user_id} defaultOpen={highlighted} highlightCommentId={highlightCommentId} />
    </div>
    {imageOpen && <ImageLightbox src={entry.photo_url} alt={`${entry.angler_name}'s expanded ${entry.species}`} label={`${entry.angler_name}'s catch photo`} onClose={() => setImageOpen(false)} caption={spot} />}
  </div>;
}

// A month of the board. One with catches opens to show them, and is shown open if it is the
// month the page was opened in, the month a catch was just logged to, or holds the catch a
// link pointed at. One without is a plain line: there is nothing behind it to open.
function MonthCard({ month, index, entries, openAtFirst, currentUserId, onDelete, highlightId, highlightCommentId, openId, onSpotChange }: { month: string; index: number; entries: Catch[]; openAtFirst: boolean; currentUserId?: string; onDelete: (id: string) => void; highlightId?: string | null; highlightCommentId?: string | null; openId?: string | null; onSpotChange?: SpotChange }) {
  const containsHighlight = highlightId ? entries.some((entry) => entry.id === highlightId) : false;
  const [open, setOpen] = React.useState(openAtFirst || containsHighlight);
  React.useEffect(() => { if (openAtFirst) setOpen(true); }, [openAtFirst]);
  const number = <span className="month-number">{String(index + 1).padStart(2, '0')}</span>;
  if (!entries.length) return <div className="month-card"><div className="month-card-header is-empty">{number}<span className="month-name"><strong>{month}</strong><small>Waiting for a catch</small></span><span className="month-state">—</span></div></div>;
  return <div className={`month-card has-catches ${open ? 'is-open' : ''}`}><button className="month-card-header" type="button" onClick={() => setOpen(!open)} aria-expanded={open}>{number}<span className="month-name"><strong>{month}</strong><small>{entries.length === 1 ? '1 catch logged' : `${entries.length} catches logged`}</small></span><span className="month-state complete">✓</span><span className="expand-icon">{open ? '−' : '+'}</span></button>{open && <div className="month-card-detail reveal-in"><MonthDetail entries={entries} currentUserId={currentUserId} onDelete={onDelete} highlightId={highlightId} highlightCommentId={highlightCommentId} openId={openId} onSpotChange={onSpotChange} /></div>}</div>;
}

// `openMonths`: the indexes of the months to show open (the one it is now, and one just logged to).
// `openId`: a catch just logged, whose angler's fold opens so it can be seen.
// `currentMonth`: the index of the month it is. The board runs from that month back to January
// (what was caught lately is what a visit is for), with the months still to come after them.
export default function Participants({ catches, openMonths = [], currentMonth, currentUserId, onDelete, highlightId, highlightCommentId, openId, onSpotChange }: { catches: Catch[]; openMonths?: number[]; currentMonth?: number; currentUserId?: string; onDelete: (id: string) => void; highlightId?: string | null; highlightCommentId?: string | null; openId?: string | null; onSpotChange?: SpotChange }) {
  const entries = React.useMemo(() => {
    const grouped: Record<string, Catch[]> = {};
    for (const entry of catches) grouped[entry.month] = [...(grouped[entry.month] || []), entry];
    return grouped;
  }, [catches]);
  const from = typeof currentMonth === 'number' && currentMonth >= 0 && currentMonth < 12 ? currentMonth : -1;
  const order = months.map((_, index) => index).sort((a, b) => (a <= from ? (b <= from ? b - a : -1) : (b <= from ? 1 : a - b)));
  return <div className="participants-panel"><div className="progress-board"><div className="progress-board-heading"><span className="eyebrow">MONTH-BY-MONTH</span><span className="muted-label">Tap a month to see its catches</span></div><div className="months-grid">{order.map((index) => <MonthCard key={months[index]} month={months[index]} index={index} entries={entries[months[index]] || []} openAtFirst={openMonths.includes(index)} currentUserId={currentUserId} onDelete={onDelete} highlightId={highlightId} highlightCommentId={highlightCommentId} openId={openId} onSpotChange={onSpotChange} />)}</div></div></div>;
}
