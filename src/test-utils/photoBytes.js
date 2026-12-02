// The bytes of a photo as a phone writes one, for tests that need a real file to read rather
// than a mocked reader: a JPEG whose EXIF block says when it was taken and, if asked, where.
// (It has no picture in it — a start, the metadata and an end — which is all a metadata
// reader looks at. utils/stripImageMetadata.test.js builds fuller ones for the stripper.)
const u16 = (value) => [value & 0xff, (value >> 8) & 0xff];
const u32 = (value) => [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff];
const ascii = (text) => Array.from(text, (character) => character.charCodeAt(0));
const entry = (tag, type, count, value) => [...u16(tag), ...u16(type), ...u32(count), ...value];

// Degrees, minutes and seconds as three fractions: how EXIF writes an angle.
function angle(value) {
  const size = Math.abs(value);
  const degrees = Math.floor(size);
  const minutes = Math.floor((size - degrees) * 60);
  const seconds = Math.round(((size - degrees) * 60 - minutes) * 60 * 10000);
  return [...u32(degrees), ...u32(1), ...u32(minutes), ...u32(1), ...u32(seconds), ...u32(10000)];
}

// `lat` / `lng`: north and east positive, or left out for a photo that doesn't say where.
// `refs`: the hemisphere letters, for a file that writes them oddly. `date`: EXIF's own form.
export function jpegWithExif({ lat = null, lng = null, date = '2026:07:11 09:30:00', refs = null } = {}) {
  const located = lat !== null && lng !== null;
  const ifd0At = 8;
  const ifd0Count = located ? 2 : 1;
  const exifAt = ifd0At + 2 + ifd0Count * 12 + 4;
  const dateAt = exifAt + 2 + 12 + 4;
  const gpsAt = dateAt + 20;
  const latAt = gpsAt + 2 + 4 * 12 + 4;
  const lngAt = latAt + 24;
  const [latRef, lngRef] = refs || [lat < 0 ? 'S' : 'N', lng < 0 ? 'W' : 'E'];
  const tiff = [
    ...ascii('II'), ...u16(42), ...u32(ifd0At),
    ...u16(ifd0Count), ...entry(0x8769, 4, 1, u32(exifAt)), ...(located ? entry(0x8825, 4, 1, u32(gpsAt)) : []), ...u32(0),
    ...u16(1), ...entry(0x9003, 2, 20, u32(dateAt)), ...u32(0),
    ...ascii(date), 0,
    ...(located ? [
      ...u16(4),
      ...entry(0x0001, 2, 2, [...ascii(latRef), 0, 0, 0]), ...entry(0x0002, 5, 3, u32(latAt)),
      ...entry(0x0003, 2, 2, [...ascii(lngRef), 0, 0, 0]), ...entry(0x0004, 5, 3, u32(lngAt)),
      ...u32(0), ...angle(lat), ...angle(lng),
    ] : []),
  ];
  const payload = [...ascii('Exif\0\0'), ...tiff];
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff, ...payload, 0xff, 0xd9]);
}
