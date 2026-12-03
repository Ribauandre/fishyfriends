import findCurrentSpot, { canFindCurrentSpot, currentSpotProblem } from './currentSpot';

function giveLocation(answer) {
  const getCurrentPosition = jest.fn((ok, fail, options) => answer(ok, fail, options));
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
  return getCurrentPosition;
}
afterEach(() => { delete navigator.geolocation; });

test('a browser with no location says so without asking', async () => {
  expect(canFindCurrentSpot()).toBe(false);
  await expect(findCurrentSpot()).resolves.toEqual({ error: 'unsupported' });
});

test('a fix comes back as a spot, to five places', async () => {
  const ask = giveLocation((ok) => ok({ coords: { latitude: 40.4612345, longitude: -73.9977123 } }));
  await expect(findCurrentSpot()).resolves.toEqual({ spot: { lat: 40.46123, lng: -73.99771 } });
  expect(ask.mock.calls[0][2]).toEqual(expect.objectContaining({ enableHighAccuracy: true, timeout: 15000 }));
});

test('refused, timed out, nonsense or a throw each have an answer', async () => {
  giveLocation((ok, fail) => fail({ code: 1 }));
  await expect(findCurrentSpot()).resolves.toEqual({ error: 'denied' });
  giveLocation((ok, fail) => fail({ code: 3 }));
  await expect(findCurrentSpot()).resolves.toEqual({ error: 'unavailable' });
  giveLocation((ok) => ok({ coords: { latitude: 0, longitude: 0 } }));
  await expect(findCurrentSpot()).resolves.toEqual({ error: 'unavailable' });
  giveLocation(() => { throw new Error('no'); });
  await expect(findCurrentSpot()).resolves.toEqual({ error: 'unavailable' });
});

test('every problem leaves the map as the way on', () => {
  ['denied', 'unsupported', 'unavailable'].forEach((error) => expect(currentSpotProblem(error)).toMatch(/map/));
});
