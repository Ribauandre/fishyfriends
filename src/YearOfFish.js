import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import FishIllustration from './components/FishIllustration';
import Photo from './components/Photo';
import { localToday } from './components/TripFormModal';
import { buildYearReview, shareText } from './utils/yearReview';
import { reviewAvailable, reviewPath, reviewSeason, reviewYear } from './utils/reviewSeason';
import { rememberYearOfFishSeen } from './components/YearOfFishBanner';

// The Year of Fish: a member's year on the water, told a slide at a time — how many fish, of
// what, in which months, the biggest, the tournaments and the trips, what the crew made of
// it, and what kind of angler that makes them. It is offered on Home through December and
// January (utils/reviewSeason.js) and is always a link away on Profile.
//
// What it says is all worked out in utils/yearReview.js, sentences included; this page reads
// the member's rows once (the provider's getYearReview), has the review built, and shows its
// slides. It writes nothing and shows nothing the member couldn't already see in the app.
//
// A slide is moved on by a tap (the left third goes back), the arrow keys, a swipe, or the
// two buttons — never by a clock: nothing here moves unless somebody moves it, and a slide
// can be read for as long as it takes. It fills the screen over the app's own bars, so it
// keeps clear of the status bar and the home indicator itself.

const initial = (name) => String(name || 'A').trim().slice(0, 1).toUpperCase();

// A slide's picture has the room its words leave, and is as big as that room allows: the
// stylesheet fits the fish into the room itself, tilt and shadow counted, so it fills a tall
// phone and is never cut off by the slide's edge (on the owner's phone every fish had its
// nose shaved, and half the screen was empty above it).
// (A `spare` fish is extra to its slide — a short list has its rows too — and asks for no room
// of its own: it is drawn where the slide has room left for it, and not on a cramped one.)
function Sticker({ icon, spare = false }) {
  return <span className={spare ? 'yof-art is-spare' : 'yof-art'} aria-hidden="true"><FishIllustration species={icon} /></span>;
}

// A photo the member posted, in a frame. Until it has arrived — and for good where there is
// none, or it won't load — the slide has the fish's sticker instead, never an empty frame.
function Snapshot({ slide }) {
  const [arrived, setArrived] = useState(false);
  if (!slide.photo) return <Sticker icon={slide.icon} />;
  return <>
    <span className={arrived ? 'yof-shot' : 'yof-shot is-waiting'}><Photo src={slide.photo} alt={slide.alt} fallback={null} onLoad={() => setArrived(true)} /></span>
    {!arrived && <Sticker icon={slide.icon} />}
  </>;
}

// What was left off the end of a list is said under the list, where it can't be added to the
// number at the top of the slide.
function More({ text }) {
  return text ? <p className="yof-more">{text}</p> : null;
}

// The arrow on Share. Drawn, because the character for it is one a phone may swap for an
// emoji (on the owner's it was a blue square).
function OutArrow() {
  return <svg className="yof-out" viewBox="0 0 12 12" width="13" height="13" aria-hidden="true" focusable="false"><path d="M2.6 9.4 9.3 2.7M4.2 2.6h5.2v5.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" /></svg>;
}

// Somebody from the crew: whoever came on the most trips, or liked the most catches.
function Person({ person }) {
  return <p className="yof-person">
    <span className="avatar" aria-hidden="true">{person.avatarUrl ? <Photo src={person.avatarUrl} alt="" fallback={initial(person.name)} /> : initial(person.name)}</span>
    <span><small>{person.label}</small> <strong>{person.name}</strong></span>
  </p>;
}

// Fish by month: a column a month from one baseline, the best month the one that stands
// out and the only one with its number on it. The same numbers are there as a list for
// anybody who isn't looking at it.
function SeasonChart({ chart }) {
  const most = Math.max(1, ...chart.map((bar) => bar.value));
  return <div className="yof-chart">
    <div className="yof-columns" aria-hidden="true">
      {chart.map((bar, position) => <span key={bar.name} className={bar.top ? 'yof-column is-top' : 'yof-column'} title={`${bar.name}: ${bar.value}`}>
        <span className="yof-plot"><i style={{ height: `${(bar.value / most) * 100}%`, '--i': position }}>{bar.top && <em>{bar.value}</em>}</i></span>
        <b>{bar.label}</b>
      </span>)}
    </div>
    <ul className="yof-sr">{chart.map((bar) => <li key={bar.name}>{bar.name}: {bar.value}</li>)}</ul>
  </div>;
}

// The Fish Year board's twelve months, each said by a shape as well as a shade: caught is a
// filled tile, missed a struck-through one, this month an open one, and the months to come faint.
const MONTH_WORDS = { caught: 'caught', missed: 'missed', open: 'still open', ahead: 'still to come' };
function MonthBoard({ months }) {
  return <ol className="yof-months">
    {months.map((month, position) => <li key={month.name} className={`is-${month.state}`} style={{ '--i': position }}><span aria-hidden="true">{month.short}</span><span className="yof-sr">{month.name}: {MONTH_WORDS[month.state]}</span></li>)}
  </ol>;
}

// A list of what was done (the bests, the boards). A short one would leave the slide empty
// (one personal best was a single row at the foot of a blank screen), so the fish it is about
// is drawn over it; a long one is its own picture.
const SHORT_LIST = 3;
function Rows({ slide }) {
  return <>
    {slide.icon && slide.list.length <= SHORT_LIST && <Sticker icon={slide.icon} spare />}
    <ul className="yof-rows">{slide.list.map((item) => <li key={item.id}><strong>{item.label}</strong><span>{item.detail}</span></li>)}</ul>
    <More text={slide.more} />
  </>;
}

// What a slide shows under its words.
function Picture({ slide }) {
  switch (slide.key) {
    // (A long lineup's rows are its picture, and open out to fill the slide. A short one would
    // leave it empty, so the fish caught most is drawn over it.)
    case 'species':
      return <>
        {slide.species.length <= SHORT_LIST && slide.icon && <Sticker icon={slide.icon} spare />}
        <ul className="yof-lineup" style={{ '--rows': slide.species.length }}>{slide.species.map((one) => <li key={one.name}><FishIllustration species={one.icon} /><strong>{one.name}</strong><span>×{one.count}</span></li>)}</ul>
        <More text={slide.more} />
      </>;
    case 'season': return <SeasonChart chart={slide.chart} />;
    case 'fishYear': return <MonthBoard months={slide.months} />;
    case 'biggest': return <Snapshot slide={slide} />;
    case 'bests':
    case 'tournaments': return <Rows slide={slide} />;
    case 'trips': return <>{slide.buddy && <Person person={slide.buddy} />}<Sticker icon={slide.icon} /></>;
    case 'crew': return <>{slide.fan && <Person person={slide.fan} />}<Snapshot slide={slide} /></>;
    default: return slide.icon ? <Sticker icon={slide.icon} /> : null;
  }
}

// The last slide is a card to keep: the year in a handful of numbers, made to be a screenshot.
function Keepsake({ slide }) {
  // The name sits beside the card's fish, so the stylesheet is told how long its longest word
  // is and sets a long one smaller, rather than run it under the fish or break it in two.
  const longest = Math.max(5, ...String(slide.title).split(/\s+/).map((word) => word.length));
  return <div className="yof-body is-summary">
    <div className="yof-card" style={{ '--len': longest }}>
      <span className="yof-card-fish" aria-hidden="true"><FishIllustration species={slide.icon} /></span>
      <p className="yof-eyebrow">{slide.eyebrow}</p>
      <h2 className="yof-headline"><span className="yof-title">{slide.title}</span></h2>
      <p className="yof-type">{slide.lines[0]}</p>
      <dl className="yof-stats">{slide.stats.map((stat) => <div key={stat.key}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>)}</dl>
      <p className="yof-sign" aria-hidden="true"><span>FF</span> Fishy Friends</p>
    </div>
  </div>;
}

function Slide({ slide }) {
  if (slide.key === 'summary') return <Keepsake slide={slide} />;
  return <div className={`yof-body is-${slide.key}`}>
    <p className="yof-eyebrow">{slide.eyebrow}</p>
    <h2 className="yof-headline">
      {slide.figure && <span className="yof-figure">{slide.figure}{slide.unit && <small> {slide.unit}</small>}</span>}{slide.figure ? ' ' : ''}
      <span className="yof-title">{slide.title}</span>
    </h2>
    {slide.lines.length > 0 && <ul className="yof-lines">{slide.lines.map((line) => <li key={line}>{line}</li>)}</ul>}
    <Picture slide={slide} />
  </div>;
}

// The page itself asks whether it is there to be opened (utils/reviewSeason.js), not only the
// banner that leads to it. It is the season's: outside December and January its address goes
// Home, as it does under a preview for anybody but the admin, and nothing of anybody's year
// is read on the way.
//
// That is asked once, of the day it is opened on, and the story is that day's for as long as
// it is up: somebody reading their year as the last night of January runs out is not sent
// Home in the middle of it (nor handed the new year's, a day old, in its place).
export default function YearOfFish({ today }) {
  const { isAdmin } = useAuth();
  const [day] = useState(() => today || localToday());
  const [open] = useState(() => reviewAvailable({ isAdmin }, day));
  if (!open) return <Navigate to="/home" replace />;
  return <Story today={day} />;
}

function Story({ today }) {
  const { user, profile, getYearReview } = useAuth();
  const params = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const asked = reviewYear(params.year, today);
  const year = asked || reviewSeason(today).year;
  const [state, setState] = useState({ status: 'loading', review: null });
  const [index, setIndex] = useState(0);
  const [turn, setTurn] = useState(0);
  const [shared, setShared] = useState('');
  const touch = useRef(null);
  const frame = useRef(null);
  const userId = user?.id;
  const displayName = profile?.display_name;

  useEffect(() => {
    let live = true;
    setState({ status: 'loading', review: null });
    setIndex(0);
    // A year that can't be read, or rows the review can't be made from, is said to be so:
    // never an empty year, and never a wait that doesn't end.
    Promise.resolve().then(() => getYearReview(year)).then((answer) => {
      if (!live) return;
      if (!answer || answer.error) throw new Error('unread');
      const review = buildYearReview({ ...answer.data, year, today, userId, profile: { display_name: displayName } });
      setState({ status: 'ready', review });
      // Home can stop making a fuss of it on this device.
      rememberYearOfFishSeen(userId, year);
    }).catch(() => { if (live) setState({ status: 'failed', review: null }); });
    return () => { live = false; };
    // (getYearReview is a new function on every render of the provider; the year, who is
    // asking and a retry are what a new read is for.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, userId, turn]);

  // It is the whole screen: the page under it doesn't scroll while it is up.
  useEffect(() => {
    document.documentElement.classList.add('yof-open');
    return () => document.documentElement.classList.remove('yof-open');
  }, []);

  const slides = useMemo(() => (state.review ? state.review.slides : []), [state.review]);
  const last = slides.length - 1;
  const go = useCallback((to) => { setIndex((current) => Math.max(0, Math.min(last, typeof to === 'function' ? to(current) : to))); setShared(''); }, [last]);
  // Back to where they came from. Only a link inside the app says there is such a place (it
  // carries `fromApp`): opened by its address, or after a reload of some other page's entry,
  // a step back in the browser's history could be anywhere, so then it is Home.
  const fromApp = Boolean(location.state?.fromApp);
  const close = useCallback(() => { if (fromApp) navigate(-1); else navigate('/home', { replace: true }); }, [fromApp, navigate]);

  useEffect(() => {
    function onKey(event) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Escape') { close(); return; }
      // A button that has the focus answers Enter and the space bar itself.
      const onControl = event.target instanceof Element && event.target.closest('a, button');
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || ((event.key === ' ' || event.key === 'Enter') && !onControl)) { event.preventDefault(); go((current) => current + 1); }
      else if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); go((current) => current - 1); }
      else if (event.key === 'Home') go(0);
      else if (event.key === 'End') go(last);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, go, last]);

  if (params.year && !asked) return <Navigate to={reviewPath()} replace state={location.state} />;

  // A tap anywhere on a slide moves on, or back from its left third; what is there to be
  // pressed (a link, a button) is left to do its own thing.
  function onTap(event) {
    if (event.target.closest('a, button')) return;
    const box = frame.current.getBoundingClientRect();
    go((current) => current + (event.clientX - box.left < box.width * 0.3 ? -1 : 1));
  }
  function onTouchStart(event) { const point = event.touches[0]; touch.current = point ? { x: point.clientX, y: point.clientY } : null; }
  function onTouchEnd(event) {
    const from = touch.current;
    const point = event.changedTouches[0];
    touch.current = null;
    if (!from || !point) return;
    const across = point.clientX - from.x;
    if (Math.abs(across) < 48 || Math.abs(across) < Math.abs(point.clientY - from.y) * 1.5) return;
    go((current) => current + (across < 0 ? 1 : -1));
  }

  async function share() {
    const text = shareText(state.review);
    const url = `${window.location.origin}${reviewPath()}`;
    if (navigator.share) {
      try { await navigator.share({ title: `${year} Year of Fish`, text, url }); } catch { /* the share sheet was closed */ }
      return;
    }
    try { await navigator.clipboard.writeText(`${text} ${url}`); setShared('Copied. Paste it wherever the crew is.'); } catch { setShared('Couldn\'t copy it here. A screenshot works too.'); }
  }

  const title = `Your ${year} Year of Fish`;
  if (state.status !== 'ready') {
    return <main className="yof yof-ink" aria-label={title}>
      <div className="yof-frame" ref={frame}>
        <header className="yof-top"><div className="yof-bar"><span className="yof-brand">Year of Fish · {year}</span><button type="button" className="yof-close" aria-label="Close" onClick={close}>×</button></div></header>
        <div className="yof-stage"><div className="yof-body is-waiting">
          {state.status === 'loading' ? <p className="yof-wait" role="status">Reeling in your year...</p> : <>
            <p className="yof-eyebrow">YEAR OF FISH</p>
            <h2 className="yof-headline"><span className="yof-title">That one got away.</span></h2>
            <p className="yof-wait" role="alert">Your year couldn't be read just now.</p>
            <div className="yof-actions"><button type="button" className="button button-primary" onClick={() => setTurn((count) => count + 1)}>Try again <span aria-hidden="true">↻</span></button><Link className="button button-quiet" to="/home">Back to the dock</Link></div>
          </>}
        </div></div>
      </div>
    </main>;
  }

  const slide = slides[index];
  const atEnd = index === last;
  return <main className={`yof yof-${slide.theme}`} aria-label={title}>
    <div className="yof-frame" ref={frame}>
      <header className="yof-top">
        <ol className="yof-progress" aria-hidden="true">{slides.map((one, position) => <li key={one.key} className={position < index ? 'is-done' : position === index ? 'is-now' : undefined} />)}</ol>
        <div className="yof-bar"><span className="yof-brand">Year of Fish · {year}{state.review.final ? '' : ' · so far'}</span><button type="button" className="yof-close" aria-label="Close" onClick={close}>×</button></div>
      </header>
      {/* (Said aloud as it changes: the region stays, the slide inside it is replaced.) */}
      {/* (A tap on it is one way on; the keys and the two buttons under it are the others.) */}
      <div className="yof-stage" aria-live="polite" aria-atomic="true" onClick={onTap} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <section className="yof-slide" key={slide.key} aria-roledescription="slide" aria-label={`${index + 1} of ${slides.length}`}>
          <Slide slide={slide} />
          {index === 0 && <p className="yof-hint" aria-hidden="true">Tap to start <span>→</span></p>}
          {atEnd && <div className="yof-actions">
            <button type="button" className="button button-primary" onClick={share}>Share it <OutArrow /></button>
            <button type="button" className="button button-quiet" onClick={() => go(0)}>Watch again <span aria-hidden="true">↺</span></button>
            {shared && <p className="yof-shared" role="status">{shared}</p>}
          </div>}
        </section>
      </div>
      <footer className="yof-nav">
        <button type="button" className="yof-step is-back" aria-label="Previous" disabled={index === 0} onClick={() => go(index - 1)}>‹</button>
        <span className="yof-count">{index + 1} / {slides.length}</span>
        {atEnd ? <button type="button" className="yof-step is-done" onClick={close}>Done</button> : <button type="button" className="yof-step" aria-label="Next" onClick={() => go(index + 1)}>›</button>}
      </footer>
    </div>
  </main>;
}
