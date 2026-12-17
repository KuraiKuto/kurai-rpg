// Someone who walks: where they are, which way they face, and which drawing
// of their sheet to show. An actor does not read the keyboard: it is given an
// intent, a direction in the world, by whoever drives it.

import {COMPASS} from './iso.js';

// ART.md: five sheets are drawn, the three others are their mirror image.
const SHEET = {
  se: ['se', false], s: ['s', false], sw: ['se', true], w: ['e', true],
  nw: ['ne', true], n: ['n', false], ne: ['ne', false], e: ['e', false]
};
// A villager is drawn two ways only, to the bottom right and to the top
// right: the catalog says so with "facings": ["se", "ne"]. The ways between
// take the nearer of the two.
const DIAGONAL = {
  se: ['se', false], s: ['se', false], sw: ['se', true], w: ['se', true],
  nw: ['ne', true], n: ['ne', true], ne: ['ne', false], e: ['ne', false]
};
export const sheetOf = (look, facing) => (look.facings && !look.facings.includes('s') ? DIAGONAL : SHEET)[facing];

// The size of a cell of a look's sheets: a square for Kurai ("cell": 352),
// wider than tall for the villagers ("cell": [512, 384]).
export const cellOf = look => Array.isArray(look.cell) ? look.cell : [look.cell, look.cell];

const IDLE_OPEN = 2.85;  // seconds with the eyes open
const IDLE_BLINK = 0.15; // then a blink
const SETTLE = 0.08;     // seconds without moving before standing still
const TURN_SLACK = Math.PI / 30; // keeps the facing from flickering between two neighbours
const CLIMB = 14;        // levels per second, for feet catching up with a step

export class Actor {
  constructor(look, at) {
    this.look = look;
    this.x = at.x;
    this.y = at.y;
    this.z = 0;        // where the feet are drawn
    this.ground = 0;   // the height of the ground under them
    this.facing = Math.max(0, COMPASS.indexOf(at.facing || 's'));
    this.walking = false;
    this.cycle = 0;    // progress through the walk, in cycles
    this.still = 0;    // seconds since the last real movement
    this.clock = 0;    // seconds, for the blink
    this.pace = 0;     // tiles per second, as walked in the last frame
    this.steps = 0;    // feet put down since the start; the game listens for them
    this.setOff = false; // true in the frame of the first step after standing
    this.touched = new Set(); // the things run into in the last frame
    this.stance = null;  // a pose given from outside, shown instead of the walk: the angler's (fishing.js)
    this.busy = false;   // taken up with something, a line in the water: those of the place do not turn to them unasked
  }

  // intent: {x, y}, a world direction of length 0 to 1.
  update(dt, intent, place) {
    const push = Math.hypot(intent.x, intent.y);
    let moved = 0;
    this.touched.clear();
    this.setOff = false;
    if (push > 0) {
      this.turn(intent.x, intent.y);
      const fromX = this.x;
      const fromY = this.y;
      const reach = this.look.speed * dt;
      place.moveCircle(this, intent.x * reach, intent.y * reach, this.look.radius, this.touched);
      moved = Math.hypot(this.x - fromX, this.y - fromY);
    }
    this.pace = dt > 0 ? moved / dt : 0;

    // The walk advances with the ground covered, so feet do not slide, and it
    // slows down when sliding along a wall. A foot comes down at the start of
    // the cycle and halfway through it (ART.md: cells 0 and 3 are the heel
    // strikes), and when setting off.
    if (moved > 1e-5) {
      const before = this.walking ? Math.floor(this.cycle * 2) : -1;
      this.setOff = !this.walking;
      this.walking = true;
      this.still = 0;
      this.cycle = (this.cycle + moved / this.look.stride) % 1;
      if (Math.floor(this.cycle * 2) !== before) this.steps++;
    } else {
      this.still += dt;
      if (this.walking && this.still > SETTLE) {
        this.walking = false;
        this.cycle = 0;
        this.clock = 0;
      }
    }
    this.clock += dt;

    this.ground = place.groundAt(this.x, this.y) ?? this.ground;
    const gap = this.ground - this.z;
    this.z += Math.sign(gap) * Math.min(Math.abs(gap), CLIMB * dt);
  }

  turn(dx, dy) {
    const angle = Math.atan2(dy, dx);
    const current = this.facing * Math.PI / 4;
    const off = Math.abs(Math.atan2(Math.sin(angle - current), Math.cos(angle - current)));
    if (off > Math.PI / 8 + TURN_SLACK) this.facing = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  }

  // Which cell of which sheet to draw now. A stance may bring a sheet of
  // another shape: "size" is then its cell, "anchor" its ground point and
  // "columns" how many cells it has in a row.
  pose() {
    if (this.stance) return this.stance;
    const [sheet, mirrored] = sheetOf(this.look, COMPASS[this.facing]);
    const {walk, idle, blink} = this.look;
    let cell;
    if (this.walking) cell = walk[Math.floor(this.cycle * walk.length) % walk.length];
    else cell = this.clock % (IDLE_OPEN + IDLE_BLINK) < IDLE_OPEN ? idle : blink;
    return {image: this.look.sheets.replace('{facing}', sheet), cell, mirrored};
  }

  static sheetsOf(look) {
    return [...new Set(COMPASS.map(facing => look.sheets.replace('{facing}', sheetOf(look, facing)[0])))];
  }
}
