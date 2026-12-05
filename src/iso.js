// The projection, in one place.
//
// The world is a grid of square tiles. A position is (x, y) in tiles and z in
// levels. On screen, x runs down-right and y runs down-left, so a tile is a
// 2:1 diamond and what is in front has a larger x + y. Screen coordinates are
// in source pixels of the art: one tile is 256 × 128, as in ART.md.

export const HALF_W = 128;
export const HALF_H = 64;
export const LEVEL = 52; // source pixels for one level of height: one stair step (ART.md, vertical terrain faces)

export function project(x, y, z = 0) {
  return [(x - y) * HALF_W, (x + y) * HALF_H - z * LEVEL];
}

// The point of the world, at height z, that is drawn at (sx, sy).
export function unproject(sx, sy, z = 0) {
  const a = sx / HALF_W;
  const b = (sy + z * LEVEL) / HALF_H;
  return [(a + b) / 2, (b - a) / 2];
}

// The eight ways to face, named by where they point on screen, in the order
// of the world angle: index k looks along k × 45° from the x axis.
export const COMPASS = ['se', 's', 'sw', 'w', 'nw', 'n', 'ne', 'e'];

// The four sides of a tile, and the neighbour across each.
export const SIDES = {
  se: {dx: 1, dy: 0, opposite: 'nw'},
  sw: {dx: 0, dy: 1, opposite: 'ne'},
  nw: {dx: -1, dy: 0, opposite: 'se'},
  ne: {dx: 0, dy: -1, opposite: 'sw'}
};

// A direction pressed on screen (right is +x, down is +y) as a world direction
// of length 1. Speed is constant in the world, so walking up the screen looks
// slower than walking across it, as it should on a floor seen at an angle.
export function screenToWorldDirection(sx, sy) {
  const x = sx + sy;
  const y = sy - sx;
  const length = Math.hypot(x, y);
  return length ? [x / length, y / length] : [0, 0];
}
