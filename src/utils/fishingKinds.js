// The kinds of water a fishing place can be (Water > Forecast; migration 0051 holds the same
// five in a check constraint). Kept apart from utils/fishingWeek.js, which is everything the
// forecast page works out, because the provider needs only this list to check a new place —
// and the provider is in the app's first bundle, where the rest of that file has no business.
//
// A place is one of five kinds, and its kind decides which of the forecast's numbers matter:
// whoever is on the water in a small boat or a kayak is at the mercy of the wind; whoever is
// on foot can fish through more of it; the open coast has waves the forecast can see and a
// bay or a lake has only the chop its own wind makes; and a river's trouble is rain.
export const KINDS = [
  { key: 'surf', label: 'Surf', blurb: 'A beach or a jetty facing the ocean', salt: true, afloat: false, waves: true },
  { key: 'ocean', label: 'Ocean', blurb: 'By boat, outside the inlet', salt: true, afloat: true, waves: true },
  { key: 'bay', label: 'Bay', blurb: 'Bays, inlets and back waters', salt: true, afloat: true, waves: false },
  { key: 'lake', label: 'Lake', blurb: 'Lakes, ponds and reservoirs', salt: false, afloat: true, waves: false },
  { key: 'river', label: 'River', blurb: 'Rivers and streams', salt: false, afloat: false, waves: false, rises: true },
];
const KIND = Object.fromEntries(KINDS.map((kind) => [kind.key, kind]));
export const kindOf = (key) => KIND[key] || null;
