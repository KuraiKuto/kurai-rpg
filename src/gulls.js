// The gulls. Each stands where the village has it, looks about, and cries
// now and then. When someone comes close it turns away, takes off and flies
// a circuit out over the water; each time the circuit brings it back over
// its place, it lands if they have gone, and goes round again if not.
//
// art/sprites draws the takeoff and the flight two ways, to the bottom right
// and to the top right, and their mirror images: along the two axes of the
// ground, both ways. So a gull flies straight legs along those axes. The
// landing is the takeoff played backward.

import {LEVEL} from './iso.js';

const FLEE = 2.4;     // tiles: nearer than this, it is off
const CLEAR = 4.2;    // tiles: further than this from its place, it comes down again
const LEG = 7;        // tiles: the first leg of a circuit, away
const SIDE = 4.5;     // tiles: and across
const DESCENT = 3;    // tiles of the last leg spent coming down
const CLIMB = 440;    // source pixels per second, up to its height

// The four ways it can fly, with the sheets that draw each.
const WAYS = [
  {dx: 1, dy: 0, facing: 'se', mirrored: false},
  {dx: 0, dy: 1, facing: 'se', mirrored: true},
  {dx: -1, dy: 0, facing: 'ne', mirrored: true},
  {dx: 0, dy: -1, facing: 'ne', mirrored: false}
];

const between = (low, high) => low + Math.random() * (high - low);

export class Gull {
  constructor(life, sheets, look, home, n) {
    this.life = life;
    this.sheets = sheets;
    this.look = look;
    this.home = {x: home.x, y: home.y, z: home.z};
    this.x = home.x;
    this.y = home.y;
    this.lift = 0;          // source pixels above the ground of its place
    this.state = 'standing'; // standing, leaving, flying, landing
    this.way = n % 4;
    this.side = false;      // standing as gull-standing.png draws it, from the side
    this.flipped = n % 2 === 1;
    this.clock = 0;         // seconds in the present state
    this.shift = between(2, 7);
    this.cry = between(8, 40);
    this.legs = [];
    this.lap = 0;
    this.sprite = life.sprite(sheets.standing, {x: this.x, y: this.y, z: home.z});
    this.side = n % 2 === 0;
  }

  update(dt) {
    const {life, look, sheets, home} = this;
    const ear = life.ear;
    const far = Math.hypot(ear.x - home.x, ear.y - home.y);
    this.clock += dt;

    if (this.state === 'standing') {
      // It looks about: now from the side, now down one of the four ways.
      this.shift -= dt;
      if (this.shift <= 0) {
        this.shift = between(2.5, 8);
        this.side = Math.random() < 0.45;
        if (this.side) this.flipped = Math.random() < 0.5;
        else this.way = Math.floor(Math.random() * 4);
      }
      this.cry -= dt;
      if (this.cry <= 0) {
        this.cry = between(25, 70);
        if (far < 12) this.skree(0.5);
      }
      if (far < FLEE) this.leave(ear.x, ear.y);
    } else if (this.state === 'leaving') {
      // The four drawings of the takeoff, on the spot: the last has it in the air.
      if (this.clock >= sheets['takeoff-se'].pace * sheets['takeoff-se'].frames) {
        this.state = 'flying';
        this.clock = 0;
        this.lift = look.launch;
      }
    } else if (this.state === 'flying') {
      this.fly(dt, far);
    } else if (this.state === 'landing') {
      if (this.clock >= sheets['takeoff-se'].pace * sheets['takeoff-se'].frames) {
        this.state = 'standing';
        this.side = false;
        this.shift = between(1.5, 4);
        this.lift = 0;
      }
    }
    this.draw();
  }

  // Off, away from whoever came, and rather over the water.
  leave(fromX, fromY) {
    if (this.state !== 'standing') return;
    const {home} = this;
    const away = Math.hypot(home.x - fromX, home.y - fromY) || 1;
    let best = 0, most = -Infinity;
    WAYS.forEach((way, n) => {
      const score = (way.dx * (home.x - fromX) + way.dy * (home.y - fromY)) / away + 1.2 * this.sea(home.x, home.y, way, LEG);
      if (score > most) {
        most = score;
        best = n;
      }
    });
    // Then across, to the side with more water, then back the same way round.
    const left = (best + 1) % 4, right = (best + 3) % 4;
    const tx = home.x + WAYS[best].dx * LEG, ty = home.y + WAYS[best].dy * LEG;
    const turn = this.sea(tx, ty, WAYS[left], SIDE) >= this.sea(tx, ty, WAYS[right], SIDE) ? left : right;
    this.round = [best, turn, (best + 2) % 4, (turn + 2) % 4];
    this.lap = 0;
    this.circuit();
    this.way = best;
    this.state = 'leaving';
    this.clock = 0;
    this.skree(0.8);
  }

  // The bell of the shrine sends them all up.
  startle(x, y) {
    if (Math.hypot(x - this.home.x, y - this.home.y) < 40) this.leave(x, y);
  }

  // The legs of one circuit, each a way and a length. Every one is a
  // little wider than the last.
  circuit() {
    const long = LEG + 2.5 * Math.min(this.lap, 3), wide = SIDE + 1.5 * Math.min(this.lap, 3);
    this.legs = this.round.map((way, n) => ({way, left: n % 2 ? wide : long}));
    this.lap++;
  }

  // How much of a stretch from a point is over water, or off the map: 0 to 1.
  sea(x, y, way, far) {
    const {place, water} = this.life;
    let wet = 0;
    for (let k = 1; k <= far; k++) {
      const tx = Math.floor(x + way.dx * k), ty = Math.floor(y + way.dy * k);
      const tile = place.tile(tx, ty);
      if (!tile || water[ty * place.width + tx]) wet++;
    }
    return wet / Math.floor(far);
  }

  fly(dt, far) {
    const {look, home} = this;
    let go = look.speed * dt;
    while (go > 0 && this.legs.length) {
      const leg = this.legs[0];
      const way = WAYS[leg.way];
      this.way = leg.way;
      const step = Math.min(go, leg.left);
      this.x += way.dx * step;
      this.y += way.dy * step;
      leg.left -= step;
      go -= step;
      if (leg.left <= 1e-9) this.legs.shift();
    }
    // The last leg brings it back over its place. If the coast is clear, it
    // comes down along it; if not, round again.
    const last = this.legs.length === 1 ? this.legs[0].left : Infinity;
    if (last <= DESCENT && !this.legs[0].asked) {
      this.legs[0].asked = true;
      this.down = far > CLEAR;
    }
    if (this.down) {
      this.lift = look.launch + (look.height - look.launch) * Math.min(1, last === Infinity ? 0 : last / DESCENT);
    } else {
      this.lift = Math.min(look.height, this.lift + CLIMB * dt);
    }
    if (!this.legs.length) {
      this.x = home.x;
      this.y = home.y;
      if (this.down) {
        this.down = false;
        this.state = 'landing';
        this.clock = 0;
      } else {
        this.circuit();
      }
    }
  }

  skree(loud) {
    const {x, y, home} = this;
    this.life.say('skree', x, y, home.z, {dx: 50, dy: -this.lift - 120, size: 0.7, last: 0.9, drift: [10, -26], turn: between(-0.2, -0.02)}, loud);
  }

  draw() {
    const {sheets, sprite, home} = this;
    const way = WAYS[this.way];
    let sheet = sheets.standing, frame = 0, mirrored = this.flipped, lift = this.lift;
    if (this.state === 'standing' && !this.side) {
      sheet = sheets['takeoff-' + way.facing];
      mirrored = way.mirrored;
    } else if (this.state === 'leaving' || this.state === 'landing') {
      sheet = sheets['takeoff-' + way.facing];
      mirrored = way.mirrored;
      const at = Math.min(sheet.frames - 1, Math.floor(this.clock / sheet.pace));
      frame = this.state === 'leaving' ? at : sheet.frames - 1 - at;
      lift = 0; // the drawings rise by themselves
    } else if (this.state === 'flying') {
      sheet = sheets['flight-' + way.facing];
      mirrored = way.mirrored;
      frame = Math.floor(this.clock / sheet.pace) % sheet.frames;
    }
    sprite.sheet = sheet;
    sprite.image = sheet.image;
    [sprite.w, sprite.h] = sheet.cell;
    [sprite.ax, sprite.ay] = sheet.anchor;
    sprite.sx = frame * sheet.cell[0];
    sprite.mirrored = mirrored;
    sprite.x = this.x;
    sprite.y = this.y;
    sprite.z = home.z;
    sprite.lift = lift;
    const box = sprite.box;
    box.x0 = box.x1 = this.x;
    box.y0 = box.y1 = this.y;
    box.z0 = home.z + (this.state === 'flying' ? lift / LEVEL : 0);
    box.z1 = box.z0 + 2;
  }
}
