// How a moon is drawn (components/MoonIcon.js): the shape of its lit part for how far through
// its month it is. Geometry only — when the phases fall is utils/moonPhases.js, which is ten
// times the size and isn't needed to draw one.

// The outline of the lit part of the moon's face, for a drawing `size` across: the edge of
// the disc on the lit side and, across the face, the curve where the light stops — an
// ellipse seen edge-on that flattens to a line at the quarters. Lit on the right while it is
// growing, as it is seen from the northern half of the world.
export function litPath(age, size = 16) {
  const r = size / 2;
  const turn = ((age % 1) + 1) % 1;
  const waxing = turn < 0.5;
  // How far the edge of the light bulges: r at new (nothing lit), 0 at a quarter, -r at full.
  const bulge = r * Math.cos(2 * Math.PI * turn);
  const rx = Math.abs(bulge).toFixed(3);
  const outer = waxing ? 1 : 0;
  // Top of the disc, round the lit side to the bottom, then back up along the light's edge:
  // on the lit side of the middle for a crescent, across on the dark side for a gibbous moon.
  const inner = waxing === (bulge > 0) ? 0 : 1;
  return `M${r} 0A${r} ${r} 0 0 ${outer} ${r} ${size}A${rx} ${r} 0 0 ${inner} ${r} 0Z`;
}
