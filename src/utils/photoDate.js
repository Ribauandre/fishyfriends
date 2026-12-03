import { parse as parseExif } from 'exifr';

function formatLocalDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// When a photo says it was taken, from its EXIF metadata: `{ date, hour }` — the day as
// YYYY-MM-DD and the hour (0 to 23) on the camera's own clock — or null if the photo has
// none (common for screenshots or photos that passed through messaging apps, which strip
// metadata). The hour is what the weather logged with a catch is read at
// (utils/catchWeather.js): a camera's clock is the clock of the place the photo was taken.
export async function extractPhotoMoment(file) {
  try {
    const tags = await parseExif(file, ['DateTimeOriginal', 'CreateDate', 'ModifyDate']);
    const takenAt = tags?.DateTimeOriginal || tags?.CreateDate || tags?.ModifyDate;
    if (takenAt instanceof Date && !isNaN(takenAt)) return { date: formatLocalDate(takenAt), hour: takenAt.getHours() };
  } catch (exifError) {
    console.warn('Could not read photo date metadata:', exifError);
  }
  return null;
}

// Reads a photo's capture date from its EXIF metadata, as a YYYY-MM-DD string, or null if
// the photo has none.
export default async function extractPhotoDate(file) {
  const moment = await extractPhotoMoment(file);
  return moment ? moment.date : null;
}
