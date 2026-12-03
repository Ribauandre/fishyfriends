import React from 'react';
import { litPath } from '../utils/moonShape';

// The moon as it looks that day: the disc in outline and the lit part filled, drawn (a moon
// from the phone's emoji set is a different moon on every phone). For the eye; whatever it
// sits beside says the phase in words. `moon` is utils/moonPhases.js's moonOfDay or moonAt.
export default function MoonIcon({ moon, size = 14 }) {
  if (!moon) return null;
  return <svg className="moon-icon" viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" focusable="false">
    <circle cx="8" cy="8" r="7.4" fill="none" stroke="currentColor" strokeOpacity=".5" strokeWidth="1.2" />
    <path d={litPath(moon.age, 16)} fill="currentColor" />
  </svg>;
}
