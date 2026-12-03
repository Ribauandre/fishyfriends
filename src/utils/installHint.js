// Whether to offer putting Fishy Friends on the home screen, and how. The site already is the
// iPhone app once it is added there (manifest.json, the apple-* meta tags, viewport-fit=cover,
// the service worker): it opens full screen with its own icon and keeps itself up to date. All
// this decides is who to tell about that. Pure, so the rules are tested without a browser.
//
// Only an iPhone or iPad, and only when the page isn't already the installed app. iOS has no
// install prompt a page can raise (Android's beforeinstallprompt), so the card can only say
// where Safari keeps the button.

// Apps that open links in their own browser, which has no Add to Home Screen.
const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|Snapchat|LinkedInApp|MicroMessenger|Line\/|GSA\//;

export function isAppleMobile({ userAgent = '', platform = '', maxTouchPoints = 0 } = {}) {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  // iPadOS asks for desktop pages and calls itself a Mac; a Mac has no touch screen.
  return platform === 'MacIntel' && maxTouchPoints > 1;
}

export function installKind(nav = {}, { standalone = false } = {}) {
  if (standalone || nav.standalone === true) return null;
  if (!isAppleMobile(nav)) return null;
  return IN_APP.test(nav.userAgent || '') ? 'in-app' : 'browser';
}

// The browser's own answer, read once on Home.
export function currentInstallKind() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null;
  let standalone = false;
  try { standalone = Boolean(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches); } catch (mediaError) { standalone = false; }
  return installKind(navigator, { standalone });
}

// Hidden on this device once somebody says so: whether to install is a choice about the
// device, not the account.
const HIDDEN_KEY = 'fishyfriends:install-hint-hidden';
export function installHintHidden() {
  try { return window.localStorage.getItem(HIDDEN_KEY) === '1'; } catch (storageError) { return false; }
}
export function hideInstallHint() {
  try { window.localStorage.setItem(HIDDEN_KEY, '1'); } catch (storageError) { /* nothing to keep */ }
}
