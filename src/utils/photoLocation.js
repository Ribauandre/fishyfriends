import { gps as readGps } from 'exifr';
import { cleanSpot } from './catchSpots';

// Where a photo says it was taken, as { lat, lng } (north and east positive, to about a
// metre), or null if it doesn't say: a screenshot, a photo that came through a messaging
// app, one taken with location off, or one picked with the phone's own "Location" option
// turned off in its photo picker.
//
// This reads the photo in the browser, before anything is uploaded, and it is the only thing
// that ever sees the position in the file: what is stored is the photo redrawn or with its
// metadata cut out (utils/compressImage.js), as it always was. Whether the position is kept
// at all — as the catch's "spot caught" — is for whoever is posting to say (the Log a catch
// form shows it to them first).
export default async function extractPhotoLocation(file) {
  if (!file) return null;
  try {
    const found = await readGps(file);
    return found ? cleanSpot(found.latitude, found.longitude) : null;
  } catch (exifError) {
    // A format this can't read has no position to offer; that is not worth a warning.
    return null;
  }
}
