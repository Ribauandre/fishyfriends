// A profile's home water is whatever its owner typed. When that is the name of one of the
// club's fishing places (Water > Forecast), Home can say how today looks there instead of
// guessing where "Raritan Bay" is. The match is by name, forgiving of case, spacing and a
// leading "the": nothing is stored, so renaming or removing the place simply ends it.
const plain = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');

export function placeForHomeWater(homeWater, places) {
  const wanted = plain(homeWater);
  if (!wanted) return null;
  return (places || []).find((place) => plain(place.name) === wanted) || null;
}
