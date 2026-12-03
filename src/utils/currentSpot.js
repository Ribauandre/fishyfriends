import { cleanSpot } from './catchSpots';

// Where the phone is right now, for a catch whose photo doesn't say where it was taken.
//
// An iPhone takes the location off a photo picked in a web page (WebKit bugs 207088, 257534,
// 263192): always for a photo taken with "Take Photo", and for one picked from the library
// unless "Location" is switched on under the picker's own Options, which starts off each
// time. Nothing a page can do gets it back. So the form offers the phone's own position
// instead, which asks the member's permission the first time (the browser's prompt, not
// ours), and only when they press the button for it: never on opening the form.
//
// Answers { spot: { lat, lng } } or { error }, where error is 'unsupported' (no location in
// this browser), 'denied' (permission refused, now or before), or 'unavailable' (no fix in
// time, or the phone's location is off).
export function canFindCurrentSpot() {
  return typeof navigator !== 'undefined' && Boolean(navigator.geolocation?.getCurrentPosition);
}

export default function findCurrentSpot({ timeout = 15000 } = {}) {
  if (!canFindCurrentSpot()) return Promise.resolve({ error: 'unsupported' });
  return new Promise((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const spot = cleanSpot(position?.coords?.latitude, position?.coords?.longitude);
          resolve(spot ? { spot } : { error: 'unavailable' });
        },
        (failure) => resolve({ error: failure?.code === 1 ? 'denied' : 'unavailable' }),
        // A fix from the last minute is still where they are; a precise one is worth a few seconds.
        { enableHighAccuracy: true, timeout, maximumAge: 60000 },
      );
    } catch (thrown) {
      resolve({ error: 'unavailable' });
    }
  });
}

// What to tell the member when it didn't work, in a sentence that leaves the map as the way on.
export function currentSpotProblem(error) {
  if (error === 'denied') return "Your phone isn't letting this site see where you are. On an iPhone, set Settings › Privacy & Security › Location Services › Safari Websites to \"While Using\", or place the spot on a map.";
  if (error === 'unsupported') return "This browser can't share your location. Place the spot on a map instead.";
  return "Couldn't find where you are. Check that Location Services are on, or place the spot on a map.";
}
