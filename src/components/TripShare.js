import React, { useState } from 'react';
import { tripShareText, tripUrl } from '../utils/tripShare';
import { OUT_ARROW } from '../utils/glyphs';

// Share a trip to the group chat, with the details written out: through the phone's share
// sheet (Messages is on it) or, where there isn't one, by copying the text and the link.
export default function TripShare({ trip, perPersonCents, spotsLeft }) {
  const [copied, setCopied] = useState(false);
  const text = tripShareText(trip, { perPersonCents, spotsLeft });
  const url = tripUrl(window.location.origin, trip.id);

  async function handleShare() {
    if (navigator.share) {
      try { await navigator.share({ title: trip.name, text, url }); } catch { /* share sheet closed */ }
      return;
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  return <button className="button button-quiet" type="button" onClick={handleShare}>{copied ? 'Link copied' : 'Share with the crew'} <span aria-hidden="true">{OUT_ARROW}</span></button>;
}
