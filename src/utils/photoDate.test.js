import { parse as parseExif } from 'exifr';
import { extractPhotoMoment } from './photoDate';

jest.mock('exifr', () => ({ parse: jest.fn() }));

const fakeFile = { name: 'catch.jpg', type: 'image/jpeg' };

beforeEach(() => {
  parseExif.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  console.warn.mockRestore();
});

test('prefers DateTimeOriginal when present', async () => {
  parseExif.mockResolvedValue({ DateTimeOriginal: new Date(2023, 4, 14), CreateDate: new Date(2020, 0, 1) });
  await expect(extractPhotoMoment(fakeFile)).resolves.toMatchObject({ date: '2023-05-14' });
});

test('falls back to CreateDate when DateTimeOriginal is missing', async () => {
  parseExif.mockResolvedValue({ CreateDate: new Date(2021, 10, 3) });
  await expect(extractPhotoMoment(fakeFile)).resolves.toMatchObject({ date: '2021-11-03' });
});

test('falls back to ModifyDate when neither DateTimeOriginal nor CreateDate is present', async () => {
  parseExif.mockResolvedValue({ ModifyDate: new Date(2019, 6, 9) });
  await expect(extractPhotoMoment(fakeFile)).resolves.toMatchObject({ date: '2019-07-09' });
});

test('returns null when the photo has no date tags at all', async () => {
  parseExif.mockResolvedValue(undefined);
  await expect(extractPhotoMoment(fakeFile)).resolves.toBeNull();
});

test('returns null and does not throw when exifr rejects (unsupported format)', async () => {
  parseExif.mockRejectedValue(new Error('unsupported file format'));
  await expect(extractPhotoMoment(fakeFile)).resolves.toBeNull();
});

test('zero-pads single-digit month and day', async () => {
  parseExif.mockResolvedValue({ DateTimeOriginal: new Date(2024, 0, 5) });
  await expect(extractPhotoMoment(fakeFile)).resolves.toMatchObject({ date: '2024-01-05' });
});

test('the moment a photo was taken is its day and the hour on the camera\'s own clock', async () => {
  parseExif.mockResolvedValue({ DateTimeOriginal: new Date(2026, 6, 11, 9, 30, 0) });
  await expect(extractPhotoMoment(fakeFile)).resolves.toEqual({ date: '2026-07-11', hour: 9 });
  parseExif.mockResolvedValue({ CreateDate: new Date(2026, 11, 31, 23, 59, 59) });
  await expect(extractPhotoMoment(fakeFile)).resolves.toEqual({ date: '2026-12-31', hour: 23 });
  parseExif.mockResolvedValue({ DateTimeOriginal: new Date(2026, 0, 1, 0, 0, 0) });
  await expect(extractPhotoMoment(fakeFile)).resolves.toEqual({ date: '2026-01-01', hour: 0 });
});

test('a photo with no date has no moment, and neither does one that can\'t be read', async () => {
  parseExif.mockResolvedValue({});
  await expect(extractPhotoMoment(fakeFile)).resolves.toBeNull();
  parseExif.mockResolvedValue({ DateTimeOriginal: 'yesterday' });
  await expect(extractPhotoMoment(fakeFile)).resolves.toBeNull();
  parseExif.mockRejectedValue(new Error('unsupported file format'));
  await expect(extractPhotoMoment(fakeFile)).resolves.toBeNull();
});
