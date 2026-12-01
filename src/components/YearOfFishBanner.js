import React from 'react';
import { Link } from 'react-router-dom';
import FishIllustration from './FishIllustration';
import { reviewIsPreview, reviewOpenTo, reviewPath, reviewSeason } from '../utils/reviewSeason';

// Where a member has opened their Year of Fish on this device, so Home stops making a fuss of
// it. It only changes how loudly Home says it: a note on the device, about that account and
// that year, and nothing anybody else can see.
const SEEN_KEY = 'fishyfriends:year-of-fish-seen';
const stamp = (userId, year) => `${userId}:${year}`;
export function yearOfFishSeen(userId, year) {
  try { return Boolean(userId) && window.localStorage.getItem(SEEN_KEY) === stamp(userId, year); } catch (storageError) { return false; }
}
export function rememberYearOfFishSeen(userId, year) {
  try { if (userId) window.localStorage.setItem(SEEN_KEY, stamp(userId, year)); } catch (storageError) { /* nothing to keep */ }
}

// What a link into the story carries, so that closing it can step back to the page it was
// opened from (the page itself only trusts a step back when a link says so).
export const FROM_APP = { fromApp: true };

// While the Year of Fish is a preview (REVIEW_AUDIENCE in utils/reviewSeason.js) its ways in
// say so: the admin is the only one looking at them, and should know the crew isn't.
export function PreviewTag({ className = '' }) {
  if (!reviewIsPreview()) return null;
  return <span className={`yof-preview-tag ${className}`.trim()}>Preview · only you can see this</span>;
}

// Home's way into the Year of Fish (src/YearOfFish.js), there through December and January
// and gone the rest of the year. Loud until it has been opened; a line to watch it again after.
// Nothing at all for somebody it hasn't been opened to yet.
export default function YearOfFishBanner({ today, userId, isAdmin }) {
  const season = reviewSeason(today);
  if (!season.featured || !reviewOpenTo({ isAdmin })) return null;
  if (yearOfFishSeen(userId, season.year)) {
    return <Link className="yof-banner is-seen" to={reviewPath()} state={FROM_APP}><strong>Your {season.year} Year of Fish</strong><span>{season.final ? 'Watch it again' : 'It\'s still counting: watch it again'} <em aria-hidden="true">→</em></span><PreviewTag /></Link>;
  }
  return <Link className="yof-banner" to={reviewPath()} state={FROM_APP}>
    <span className="yof-banner-words">
      <PreviewTag />
      <span className="yof-banner-eyebrow">{season.final ? `${season.year} · the books are closed` : `${season.year} · so far`}</span>
      <strong>Your {season.year} Year of Fish is in</strong>
      <span>Every fish, trip and tournament of your year, a slide at a time.</span>
      <span className="yof-banner-go">See how it went <em aria-hidden="true">→</em></span>
    </span>
    <FishIllustration species="stripedbass" className="yof-banner-sticker" />
  </Link>;
}
