import extractPhotoLocation from './photoLocation';
import { jpegWithExif } from '../test-utils/photoBytes';

// The real reader on real bytes (a JPEG with an EXIF block as a phone writes one): nothing
// here is mocked, because what matters is that a position in a file comes out as the right
// place on earth — the right hemisphere above all — and that a file with none comes out as
// nothing at all.

test('reads where a photo was taken: north and west of the meridian', async () => {
  await expect(extractPhotoLocation(jpegWithExif({ lat: 40.4612, lng: -73.9977 }))).resolves.toEqual({ lat: 40.4612, lng: -73.9977 });
});

test('south and east come out as south and east', async () => {
  await expect(extractPhotoLocation(jpegWithExif({ lat: -33.85661, lng: 151.21528 }))).resolves.toEqual({ lat: -33.85661, lng: 151.21528 });
});

test('the position is kept to five decimal places, about a metre', async () => {
  const spot = await extractPhotoLocation(jpegWithExif({ lat: 40.123456789, lng: -74.987654321 }));
  expect(spot.lat).toBeCloseTo(40.12346, 5);
  expect(spot.lng).toBeCloseTo(-74.98765, 5);
  expect(String(spot.lat).split('.')[1].length).toBeLessThanOrEqual(5);
  expect(String(spot.lng).split('.')[1].length).toBeLessThanOrEqual(5);
});

test('a photo that says when but not where has no spot', async () => {
  await expect(extractPhotoLocation(jpegWithExif())).resolves.toBeNull();
});

test('the 0, 0 a camera with no fix writes is not a spot', async () => {
  await expect(extractPhotoLocation(jpegWithExif({ lat: 0, lng: 0 }))).resolves.toBeNull();
});

test('something that is not a photo, or nothing at all, has no spot and does not throw', async () => {
  await expect(extractPhotoLocation(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).resolves.toBeNull();
  await expect(extractPhotoLocation(new Uint8Array(0))).resolves.toBeNull();
  await expect(extractPhotoLocation(null)).resolves.toBeNull();
  await expect(extractPhotoLocation(undefined)).resolves.toBeNull();
});
