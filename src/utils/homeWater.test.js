import { placeForHomeWater } from './homeWater';

const places = [
  { id: 'p1', name: 'Sandy Hook', kind: 'surf', lat: 40.45, lng: -73.985 },
  { id: 'p2', name: 'Raritan Bay', kind: 'bay', lat: 40.48, lng: -74.15 },
  { id: 'p3', name: 'South Branch (Ken Lockwood Gorge)', kind: 'river', lat: 40.67, lng: -74.9 },
];

test('a home water that names one of the club\'s places is that place, however it was typed', () => {
  expect(placeForHomeWater('Raritan Bay', places)).toBe(places[1]);
  expect(placeForHomeWater('  raritan   bay ', places)).toBe(places[1]);
  expect(placeForHomeWater('The Raritan Bay', places)).toBe(places[1]);
  expect(placeForHomeWater('south branch - ken lockwood gorge', places)).toBe(places[2]);
});

test('anything else is nobody\'s place: part of a name, a longer one, nothing at all', () => {
  expect(placeForHomeWater('Raritan', places)).toBeNull();
  expect(placeForHomeWater('Raritan Bay, NJ', places)).toBeNull();
  expect(placeForHomeWater('the pond behind my house', places)).toBeNull();
  expect(placeForHomeWater('', places)).toBeNull();
  expect(placeForHomeWater('the', places)).toBeNull();
  expect(placeForHomeWater('Raritan Bay', [])).toBeNull();
  expect(placeForHomeWater('Raritan Bay', null)).toBeNull();
});
