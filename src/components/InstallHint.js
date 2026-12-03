import React, { useState } from 'react';
import { currentInstallKind, hideInstallHint, installHintHidden } from '../utils/installHint';

// Safari's Share button, drawn: as a character iOS would make it an emoji.
function ShareGlyph() {
  return <svg className="install-share-glyph" viewBox="0 0 16 20" width="14" height="18" aria-hidden="true" focusable="false"><path d="M8 1v11M4.5 4.5 8 1l3.5 3.5M5 8H2v11h12V8h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

// Home's card telling an iPhone or iPad user that the site is an app once it is on their home
// screen, and how to put it there (utils/installHint.js decides who sees it). `kind` is for tests.
export default function InstallHint({ kind: givenKind }) {
  const [kind] = useState(() => (givenKind === undefined ? currentInstallKind() : givenKind));
  const [hidden, setHidden] = useState(() => installHintHidden());
  if (!kind || hidden) return null;
  const hide = () => { hideInstallHint(); setHidden(true); };
  return <section className="table-card install-hint" aria-labelledby="install-hint-title">
    <div className="section-heading"><div><span className="eyebrow">ON YOUR IPHONE</span><h2 id="install-hint-title">Make Fishy Friends an app</h2></div></div>
    {kind === 'in-app'
      ? <p>This page is open inside another app, which can't add it to your home screen. Open it in Safari (look for “Open in Safari” or the ••• menu), then come back here.</p>
      : <>
        <p>Put it on your home screen and it opens full screen with its own icon, like any app, and keeps itself up to date.</p>
        <ol className="install-steps">
          <li>Tap Share <ShareGlyph /> in Safari's toolbar. On newer iPhones it's inside the ••• menu.</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>. If it asks, leave “Open as Web App” on.</li>
          <li>Tap <strong>Add</strong>, then open Fishy Friends from its new icon. You'll sign in once more there.</li>
        </ol>
      </>}
    <button type="button" className="button button-quiet install-hint-hide" onClick={hide}>Hide this</button>
  </section>;
}
