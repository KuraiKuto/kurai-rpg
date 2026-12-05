// The sea, as a clock: where the water is at each moment. The view draws
// from these numbers and the game times its sounds on them, so the "shhh" is
// written as the wave runs up the sand, not a moment before or after.

export const WAVE = 6.4;    // seconds from one wave on the shore to the next
const OBLIQUE = 0.045;      // of a wave, by which it is late for each tile along the shore
const OUT = 0.55;           // tiles from the shore line where a wave is first seen
const IN = -0.22;           // and how far up the sand it runs
export const RUN = 0.3;     // the part of its time a wave spends running up

// Where a wave is in its life at a point of the shore: 0 as it appears, RUN
// as it reaches its highest, 1 as the next one comes. "along" is the place of
// the point along the shore, in tiles.
export function wavePhase(time, along) {
  const phase = time / WAVE - along * OBLIQUE;
  return phase - Math.floor(phase);
}

// How far from the shore line the edge of the water is, in tiles: more than
// 0 in the sea, less on the sand. It runs up fast and draws back slowly.
export function washAt(phase) {
  if (phase < RUN) {
    const k = 1 - phase / RUN;
    return IN + (OUT - IN) * k * k * k;
  }
  const k = (phase - RUN) / (1 - RUN);
  return IN + (OUT - IN) * k * k * (3 - 2 * k);
}

// How loud the wash is, 0 to 1: it swells as the wave runs up, and dies as
// the water draws back.
export function rushAt(phase) {
  if (phase < RUN) return (phase / RUN) ** 1.5;
  return Math.max(0, 1 - (phase - RUN) / 0.45) ** 2;
}

// The swell of the open water. The ripples of art/tiles/sea.png are moved
// sideways, band by band of the screen, by two waves of different lengths
// that travel down the picture. "y" is a height on the picture in source
// pixels; the result is in source pixels too.
export function swellAt(time, y, strength) {
  const big = Math.sin(2 * Math.PI * (y / 330 - time / 3.4));
  const small = Math.sin(2 * Math.PI * (y / 142 - time / 2.1) + 1.3);
  return (3.6 * big + 1.9 * small) * (0.6 + 0.7 * strength);
}

// How far the ripples have drifted with the wind since the start, in source
// pixels: they go the way it blows, to the right of the screen.
export function driftAt(time) {
  return 7 * time + 9 * Math.sin(time / 4.6);
}

// How a boat rides: how far it rises (source pixels, down is positive) and
// how much it rolls (radians). "seed" tells one boat from another.
export function afloat(time, seed, strength) {
  const lively = 0.6 + 0.8 * strength;
  return {
    rise: lively * (2.6 * Math.sin(2 * Math.PI * time / 3.4 + seed) + 1.1 * Math.sin(2 * Math.PI * time / 2.1 + seed * 1.7)),
    roll: lively * 0.011 * Math.sin(2 * Math.PI * time / 4.3 + seed * 2.3)
  };
}
