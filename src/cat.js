// The cat. It has a life of its own: it sleeps, wakes, sits a while flicking
// its tail, walks off to another place it likes and curls up there. It
// sleeps somewhere different every time the village is opened. Someone who
// walks past slowly it gets up and follows for a while; someone who runs
// past it lets go. Stand quietly by it and it purrs.
//
// The places it likes are by the things data/catalog.json calls "cosy": a
// barrel, a basket, a net, a bench. Wherever the village is rearranged, the
// cat finds its corners again.
//
// art/sprites draws it walking two ways, to the bottom right and to the top
// right, and their mirror images: along the two axes of the ground, both
// ways. So that is how it walks, from the middle of one half tile to the
// next, turning only there.

import {SIDES} from './iso.js';

const STORE = 'kurai.cat';
const NOTICE = 1.8;   // tiles: how near someone must pass to be noticed
const SLOW = 1.6;     // tiles per second: faster than this is not worth getting up for
const CLOSE = 1.05;   // tiles: near enough to the one it follows; it sits
const APART = 1.5;    // tiles: far enough to get up again
const LOSE = 4.6;     // tiles: too far behind; it gives up
const HURRY = 1.35;   // times its walk, when it has fallen behind
const CLIMB = 10;     // levels per second, for paws catching up with a step

// The four ways it can walk: along x, along y, and back; with the sheet that
// draws each and whether to mirror it.
export const WAYS = [
  {dx: 1, dy: 0, side: 'se', sheet: 'walk-se', mirrored: false},
  {dx: 0, dy: 1, side: 'sw', sheet: 'walk-se', mirrored: true},
  {dx: -1, dy: 0, side: 'nw', sheet: 'walk-ne', mirrored: true},
  {dx: 0, dy: -1, side: 'ne', sheet: 'walk-ne', mirrored: false}
];

const between = (low, high) => low + Math.random() * (high - low);

// Where a small animal can walk: the place cut into half tiles, each open or
// not, and which of its four neighbours each can be left for.
// "solids" is what counts as standing in the way: everything in the place,
// unless a list is given.
export class Footing {
  constructor(place, radius, solids = null) {
    this.place = place;
    this.radius = radius;
    this.solids = solids;
    this.across = place.width * 2;
    this.down = place.height * 2;
    this.ways = new Uint8Array(this.across * this.down); // bit n: WAYS[n] is open
    const open = new Uint8Array(this.across * this.down);
    for (let j = 0; j < this.down; j++) {
      for (let i = 0; i < this.across; i++) open[j * this.across + i] = this.free(i / 2 + 0.25, j / 2 + 0.25) ? 1 : 0;
    }
    for (let j = 0; j < this.down; j++) {
      for (let i = 0; i < this.across; i++) {
        if (!open[j * this.across + i]) continue;
        WAYS.forEach((way, n) => {
          const ni = i + way.dx, nj = j + way.dy;
          if (ni < 0 || nj < 0 || ni >= this.across || nj >= this.down || !open[nj * this.across + ni]) return;
          // Within a tile there is nothing to cross; between two, they must meet at one height.
          const same = ni >> 1 === i >> 1 && nj >> 1 === j >> 1;
          if (same || place.canCross(i >> 1, j >> 1, way.side)) this.ways[j * this.across + i] |= 1 << n;
        });
      }
    }
    this.open = open;
  }

  // Whether the animal can stand at a point: on ground to walk on, clear of
  // everything solid.
  free(x, y) {
    const tile = this.place.tile(Math.floor(x), Math.floor(y));
    if (!tile || !tile.walk) return false;
    const body = {x, y};
    this.place.pushOut(body, this.radius, null, this.solids || this.place.solids);
    return Math.hypot(body.x - x, body.y - y) < 1e-4;
  }

  cell(x, y) {
    const i = Math.floor(x * 2), j = Math.floor(y * 2);
    return i < 0 || j < 0 || i >= this.across || j >= this.down ? -1 : j * this.across + i;
  }

  middle(cell) {
    return [(cell % this.across) / 2 + 0.25, Math.floor(cell / this.across) / 2 + 0.25];
  }

  // The open half tile at a point, or the nearest one around it.
  nearest(x, y) {
    let best = -1, least = Infinity;
    const i0 = Math.floor(x * 2), j0 = Math.floor(y * 2);
    for (let j = j0 - 2; j <= j0 + 2; j++) {
      for (let i = i0 - 2; i <= i0 + 2; i++) {
        if (i < 0 || j < 0 || i >= this.across || j >= this.down || !this.open[j * this.across + i]) continue;
        const far = (i / 2 + 0.25 - x) ** 2 + (j / 2 + 0.25 - y) ** 2;
        if (far < least) {
          least = far;
          best = j * this.across + i;
        }
      }
    }
    return best;
  }

  // How many half tiles it is to a cell, from every cell: -1 where there is
  // no way. Walking down these numbers leads there. "shut", when given, marks
  // half tiles to keep out of this once: someone is standing there.
  toward(cell, shut = null) {
    const steps = new Int16Array(this.across * this.down).fill(-1);
    if (cell < 0) return steps;
    steps[cell] = 0;
    const queue = [cell];
    for (let head = 0; head < queue.length; head++) {
      const here = queue[head];
      for (let n = 0; n < 4; n++) {
        // The neighbour must be able to come here: the way back from it.
        const next = here + WAYS[n].dx + WAYS[n].dy * this.across;
        if (!(this.ways[here] & (1 << n)) || steps[next] >= 0 || (shut && shut[next])) continue;
        steps[next] = steps[here] + 1;
        queue.push(next);
      }
    }
    return steps;
  }
}

export class Cat {
  constructor(life, sheets, look, home) {
    this.life = life;
    this.sheets = sheets;
    this.speed = look.speed;
    this.radius = look.radius;
    this.stride = look.speed * sheets['walk-se'].pace * sheets['walk-se'].frames; // tiles for one turn of the walk
    const {footing, place} = life;

    // The places it likes: where the village has it, and by every cosy
    // thing, wherever it can stand and get to.
    const start = footing.nearest(home.x, home.y);
    const reach = footing.toward(start);
    this.spots = [];
    const consider = (x, y) => {
      const cell = footing.nearest(x, y);
      if (cell >= 0 && reach[cell] >= 0 && footing.free(x, y) && !place.tile(Math.floor(x), Math.floor(y)).stairs) this.spots.push({x, y, cell});
    };
    consider(home.x, home.y);
    for (const thing of place.things) {
      const cosy = thing.traits?.cosy;
      if (cosy) consider(thing.x + cosy[0], thing.y + cosy[1]);
    }
    if (!this.spots.length) this.spots.push({x: home.x, y: home.y, cell: start});

    // Somewhere different every time: not where it was found the last time.
    let last = '';
    try {
      last = localStorage.getItem(STORE) || '';
    } catch {
      // No memory of the last time, then.
    }
    const others = this.spots.filter(spot => spot.x + ',' + spot.y !== last);
    const spot = (others.length ? others : this.spots)[Math.floor(Math.random() * (others.length || this.spots.length))];
    try {
      localStorage.setItem(STORE, spot.x + ',' + spot.y);
    } catch {
      // Nor of this one.
    }

    this.x = spot.x;
    this.y = spot.y;
    this.z = place.groundAt(spot.x, spot.y) ?? home.z;
    this.spot = spot;      // where it is going, or lies
    this.cell = spot.cell; // the half tile it is on
    this.steps = null;     // the way to where it is going
    this.to = null;        // the point it is walking to now
    this.way = 0;          // which of the four ways it faces
    this.walked = 0;       // tiles, for the drawings of its walk
    this.state = 'asleep'; // asleep, sitting or walking: what is drawn
    this.plan = 'nap';     // nap, wake, roam, settle, follow, lost: what it is about
    this.timer = between(25, 70);
    this.keen = false;     // woken by someone worth following
    this.seen = 0;         // seconds someone has been walking slowly by
    this.interest = 0;     // seconds it will still follow
    this.bored = 0;        // not to be tempted again before this time
    this.purred = -9;
    this.called = between(20, 50);
    this.flick = 0;        // seconds into the flick of its tail
    this.rest = 0;         // seconds until the next flick
    this.aim = -1;
    this.aimed = 0;
    this.solid = null;
    this.sprite = life.sprite(sheets.asleep, {x: this.x, y: this.y, z: this.z});
    this.liedown();
  }

  update(dt) {
    const {life} = this;
    const ear = life.ear;
    const far = Math.hypot(ear.x - this.x, ear.y - this.y);
    // Someone walking past, slowly: worth a look, after a moment.
    const tempting = far < NOTICE && ear.pace > 0.2 && ear.pace < SLOW && Math.abs(ear.z - this.z) < 2;
    this.seen = tempting ? this.seen + dt : 0;
    const tempted = this.seen > 0.45 && life.time > this.bored;
    this.timer -= dt;

    if (this.plan === 'nap') {
      if (tempted) this.wake(true);
      else if (this.timer <= 0) this.wake(false);
    } else if (this.plan === 'wake') {
      if (this.timer <= 0) {
        if (this.keen) {
          this.plan = 'follow';
          this.interest = between(14, 22);
        } else {
          this.roam();
        }
      }
    } else if (this.plan === 'roam') {
      if (tempted) {
        this.wake(true);
      } else if (!this.advance(dt, this.speed)) {
        this.sit();
        this.plan = 'settle';
        this.timer = between(2.5, 5.5);
      }
    } else if (this.plan === 'settle') {
      if (tempted) this.wake(true);
      else if (this.timer <= 0) this.liedown();
    } else if (this.plan === 'follow') {
      this.interest -= dt;
      const lost = far > LOSE || Math.abs(ear.z - this.z) > 6;
      if (lost || this.interest <= 0) {
        // Enough. It sits, calls once if it was left behind, and goes its way.
        this.sit();
        this.plan = 'lost';
        this.timer = between(2, 3.5);
        this.bored = life.time + 25;
        if (lost) this.meow();
      } else if (this.state === 'walking' ? far > CLOSE : far > APART) {
        this.chase(ear, dt, far);
      } else if (this.state === 'walking' && !this.to) {
        this.sit();
      } else if (this.state === 'walking') {
        this.advance(dt, this.speed, true); // to the middle of its half tile, and stop there
      }
    } else if (this.plan === 'lost') {
      if (this.timer <= 0) this.roam();
    }

    // Purring, for someone who stands quietly close by.
    if (this.state !== 'walking' && far < 1.15 && ear.still > 1.2 && life.time - this.purred > 3.6) {
      this.purred = life.time;
      life.say('purr', this.x, this.y, this.z, {dx: 50, dy: this.state === 'asleep' ? -70 : -120, size: 0.7, last: 1.5, drift: [8, -12]}, 0.9);
    }
    // And now and then, sitting, it says something to whoever is near.
    if (this.state === 'sitting' && this.plan !== 'wake') {
      this.called -= dt;
      if (this.called <= 0 && far < 7) {
        this.called = between(25, 60);
        this.meow();
      }
    }

    this.draw(dt);
  }

  // ---- What it does ----

  wake(keen) {
    this.keen = keen;
    this.plan = 'wake';
    this.timer = keen ? 0.9 : between(2, 4);
    this.sit();
    if (keen) this.meow();
  }

  // The bell of the shrine: it starts awake, and soon moves off.
  startle(x, y) {
    if (Math.hypot(x - this.x, y - this.y) > 16) return;
    if (this.plan === 'nap' || this.plan === 'settle') {
      this.wake(false);
      this.timer = between(1, 2);
    }
  }

  meow() {
    this.life.say('meow', this.x, this.y, this.z, {dx: 36, dy: this.state === 'asleep' ? -90 : -140, size: 0.72, last: 0.9, drift: [6, -22]}, 0.85);
  }

  sit() {
    if (this.state === 'asleep' && this.solid) {
      this.life.place.solids = this.life.place.solids.filter(solid => solid !== this.solid);
      this.solid = null;
    }
    this.state = 'sitting';
    this.to = null;
    this.flick = 0;
    this.rest = 0;
  }

  // Curled up, it is in the way like a stone: nobody walks through a
  // sleeping cat.
  liedown() {
    this.state = 'asleep';
    this.plan = 'nap';
    this.timer = between(40, 100);
    this.to = null;
    const {place, ear} = this.life;
    // Unless someone stands just there: then it is not, until they have gone.
    if (Math.hypot(ear.x - this.x, ear.y - this.y) > 0.6) {
      this.solid = {x: this.x, y: this.y, r: this.radius};
      place.solids.push(this.solid);
    }
  }

  // Off to another of its places, not too far, not next door.
  roam() {
    const {footing} = this.life;
    this.cell = footing.nearest(this.x, this.y);
    const from = footing.toward(this.cell);
    const others = this.spots.filter(spot => spot !== this.spot && from[spot.cell] >= 0);
    const handy = others.filter(spot => from[spot.cell] >= 6 && from[spot.cell] <= 44);
    const list = handy.length ? handy : others;
    if (!list.length) {
      this.sit();
      this.plan = 'settle';
      this.timer = between(4, 8);
      return;
    }
    this.spot = list[Math.floor(Math.random() * list.length)];
    this.steps = footing.toward(this.spot.cell);
    this.goal = this.spot;
    this.plan = 'roam';
    this.state = 'walking';
  }

  // After someone: toward the half tile they are on, looked up again as they move.
  chase(ear, dt, far) {
    const {footing, time} = this.life;
    const aim = footing.nearest(ear.x, ear.y);
    if (aim !== this.aim && time - this.aimed > 0.3) {
      this.aim = aim;
      this.aimed = time;
      this.steps = footing.toward(aim);
      this.goal = null;
    }
    if (this.state !== 'walking') {
      this.state = 'walking';
      this.cell = footing.nearest(this.x, this.y);
    }
    if (!this.advance(dt, this.speed * (far > 2.2 ? HURRY : 1))) this.sit();
  }

  // Walk on along the way: from where it is to the middle of its half tile,
  // from there to the next, and at the end to the very spot. Returns false
  // once there is nowhere further to go.
  advance(dt, speed, stop = false) {
    let left = speed * dt;
    while (left > 0) {
      if (!this.to) {
        if (stop) return false;
        this.to = this.next();
        if (!this.to) return false;
        const dx = this.to.x - this.x, dy = this.to.y - this.y;
        this.way = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : (dy > 0 ? 1 : 3);
      }
      const far = Math.abs(this.to.x - this.x) + Math.abs(this.to.y - this.y);
      const go = Math.min(far, left);
      if (far > 0) {
        this.x += (this.to.x - this.x) / far * go;
        this.y += (this.to.y - this.y) / far * go;
      }
      this.walked += go;
      left -= go;
      if (go >= far) {
        this.x = this.to.x;
        this.y = this.to.y;
        if (this.to.cell !== undefined) this.cell = this.to.cell;
        this.to = null;
      }
    }
    return true;
  }

  // The next point to walk to, or null at the end of the way.
  next() {
    const {footing} = this.life;
    const steps = this.steps;
    if (!steps || this.cell < 0 || steps[this.cell] < 0) return null;
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    if (steps[this.cell] === 0) {
      const goal = this.goal;
      if (!goal) return null;
      if (!near(goal.x, this.x)) return {x: goal.x, y: this.y};
      if (!near(goal.y, this.y)) return {x: this.x, y: goal.y};
      return null;
    }
    const [cx, cy] = footing.middle(this.cell);
    if (!near(cx, this.x)) return {x: cx, y: this.y, cell: this.cell};
    if (!near(cy, this.y)) return {x: this.x, y: cy, cell: this.cell};
    // Downhill on the numbers; straight on rather than turning, when both do.
    let best = -1;
    for (let k = 0; k < 4; k++) {
      const n = (this.way + [0, 1, 3, 2][k]) % 4;
      if (!(footing.ways[this.cell] & (1 << n))) continue;
      const cell = this.cell + WAYS[n].dx + WAYS[n].dy * footing.across;
      if (steps[cell] === steps[this.cell] - 1) {
        best = cell;
        break;
      }
    }
    if (best < 0) return null;
    const [x, y] = footing.middle(best);
    return {x, y, cell: best};
  }

  // ---- How it is drawn ----

  draw(dt) {
    const {life, sheets, sprite} = this;
    const ground = life.place.groundAt(this.x, this.y) ?? this.z;
    const gap = ground - this.z;
    this.z += Math.sign(gap) * Math.min(Math.abs(gap), CLIMB * dt);

    let sheet = sheets.asleep, frame = 0, mirrored = false;
    if (this.state === 'walking') {
      const way = WAYS[this.way];
      sheet = sheets[way.sheet];
      mirrored = way.mirrored;
      frame = Math.floor(this.walked / this.stride * sheet.frames) % sheet.frames;
    } else if (this.state === 'sitting') {
      // The tail: a flick, then a rest.
      sheet = sheets.sit;
      if (this.rest > 0) {
        this.rest -= dt;
      } else {
        this.flick += dt;
        frame = Math.floor(this.flick / sheet.pace);
        if (frame >= sheet.frames) {
          frame = 0;
          this.flick = 0;
          this.rest = between(0.6, 2.6);
        }
      }
    }
    sprite.sheet = sheet;
    sprite.image = sheet.image;
    [sprite.w, sprite.h] = sheet.cell;
    [sprite.ax, sprite.ay] = sheet.anchor;
    sprite.sx = frame * sheet.cell[0];
    sprite.mirrored = mirrored;
    sprite.x = this.x;
    sprite.y = this.y;
    sprite.z = this.z;
    sprite.tone = this.state === 'asleep' ? 0 : 0.2;
    const box = sprite.box;
    box.x0 = box.x1 = this.x;
    box.y0 = box.y1 = this.y;
    box.z0 = ground;
    box.z1 = ground + 2.5;
  }
}
