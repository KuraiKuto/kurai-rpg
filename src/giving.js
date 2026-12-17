// Giving away what was caught.
//
// Beside someone who has turned to Kurai, or who could be stopped for a
// word, a fish from the bag can be held out to them: G, or a press on it in
// the open bag (bag.js). There is nothing to be had for it: it is only given.
//
// Whether they take it is theirs to say, and so is what they say of it
// (people.js, data/lines.json). Someone who will not have it says so at
// once: it is held out to them and comes back, and it stays in the bag.
// Someone who takes it has it from that
// moment: it is out of the bag and out of the save (save.js) before it has
// left Kurai's paws, as a catch is kept from the moment it is hooked.
//
// Nobody has drawn the hand-over yet. The fish is the art lead's, the one
// that goes over Kurai's ears into the bag when it is caught (ART.md,
// Fishing; its cell and pivot are in data/catalog.json under "fishing"), and
// it crosses from Kurai's paws to theirs on its own: nose first, in a low
// arc, small as it leaves the paws that held it and small again as theirs
// close on it. Kurai turns to them for it. Then they answer.

import {project} from './iso.js';

const PASS = 0.5;       // seconds from Kurai's paws to theirs
const SHOW = [0.95, 0.4]; // seconds a fish nobody takes is held out, and how far toward them, of the way
const PAWS = [44, 128]; // source pixels from Kurai's feet, to the side and up: where it is let go
const CHEST = 0.4;      // of the way from under their head down to their feet: where their paws are
const REACH = 0.22;     // of the width of their head: how far toward Kurai they hold them
const ARC = [26, 0.14]; // source pixels its way rises at the least, and for each pixel it has to go
const TILT = 0.7;       // how much of the slope of its way it takes: 1 would follow it nose first
const OPEN = 0.3;       // the first part of the way, on which it comes out of Kurai's paws
const CLOSE = 0.24;     // and the last, on which theirs close on it
const SMALL = [0.55, 0.74]; // how small it is at the first, and at the last
const EDGE = 1e-3;      // tiles: it is drawn this much in front of the two of them

export class Giving {
  // "config" is "fishing" in data/catalog.json: the fish. "said" is told, in
  // words, what happens, for those who do not see the picture.
  constructor(people, life, art, config, save, said = null) {
    this.people = people;
    this.life = life;
    this.art = art;
    this.config = config;
    this.save = save;
    this.said = said;
    this.pass = null;    // the fish out of the bag: {kind, villager, taken, answer, t, at, from, side}
    this.given = 0;      // how many were taken since the game opened
    this.sprites = [];   // what the view draws among the things, this frame
  }

  // ---- What the game asks ----

  // The kinds of fish there are to give, in the order of the catalog.
  get kinds() {
    return Object.keys(this.config.catch).filter(kind => this.save.bag[kind] >= 1);
  }

  // Whoever would be held out a fish now, if anyone: there is one in the
  // bag, and Kurai's paws are free of the rod.
  get taker() {
    const {people} = this;
    if (!people.visitor || people.visitor.busy || !this.kinds.length) return null;
    return people.taker;
  }

  // Whoever is about to have one in their paws: the camera stays on the two of them.
  get receiver() {
    return this.pass && this.pass.taken ? this.pass.villager : null;
  }

  // Hold a fish of a kind out to whoever is there. Returns 'taken',
  // 'refused', or null when there was nobody to hold it out to, or no such fish.
  give(kind, player, hour) {
    const fish = this.config.catch[kind];
    if (!fish || !this.taker || !(this.save.bag[kind] >= 1)) return null;
    this.settle(); // the one before it is where it was going, at once
    const offer = this.people.offer(kind, hour);
    if (!offer) return null;
    const {villager} = offer;
    const name = this.people.nameOf(villager).toLowerCase(), what = fish.name.toLowerCase();
    // Kurai turns to them, or to their door.
    const [tx, ty] = villager.inside ? [villager.home.x + villager.home.dx, villager.home.y + villager.home.dy] : [villager.x, villager.y];
    if (Math.hypot(tx - player.x, ty - player.y) > 1e-3) {
      player.facing = ((Math.round(Math.atan2(ty - player.y, tx - player.x) / (Math.PI / 4)) % 8) + 8) % 8;
    }
    const [kx, ky] = project(player.x, player.y, player.z);
    const side = this.aim(villager)[0] < kx ? -1 : 1;
    this.pass = {
      kind, villager, taken: offer.taken, t: 0, side,
      answer: () => offer.answer(`Kurai hands ${name} a ${what}.`),
      at: {x: player.x, y: player.y, z: player.z, ground: player.ground},
      from: [kx + side * PAWS[0], ky - PAWS[1]]
    };
    if (offer.taken) this.save.take(kind);
    else offer.answer(`Kurai holds out a ${what} to ${name}, who does not take it.`);
    return offer.taken ? 'taken' : 'refused';
  }

  // Where someone's paws are, on the picture: under their head, on the side
  // they have turned to.
  aim(villager) {
    const [left, top, right, bottom] = villager.head();
    const [, feet] = project(villager.x, villager.y, villager.z);
    return [(left + right) / 2 + villager.leans * (right - left) * REACH, bottom + CHEST * (feet - bottom)];
  }

  // The fish that is out of the bag is where it was going: back in it, or
  // in their paws, and then they say what they make of it.
  settle() {
    const pass = this.pass;
    this.pass = null;
    if (!pass || !pass.taken) return;
    this.given++;
    this.life.hear('pat', pass.villager.x, pass.villager.y, 1);
    pass.answer();
  }

  // ---- Every frame ----

  update(dt) {
    const sprites = this.sprites;
    sprites.length = 0;
    const pass = this.pass;
    if (!pass) return;
    const {villager, taken, at, from, side} = pass;
    pass.t += dt;
    const u = pass.t / (taken ? PASS : SHOW[0]);
    if (u >= 1) return this.settle();
    // Taken, it is off briskly, and slower as it comes to them. Not taken,
    // it is held out part of the way, and comes back.
    const to = this.aim(villager);
    const rise = Math.max(ARC[0], ARC[1] * Math.hypot(to[0] - from[0], to[1] - from[1]));
    const point = t => {
      const along = taken ? 1 - (1 - t) ** 2 : SHOW[1] * Math.sin(Math.PI * t);
      return [from[0] + (to[0] - from[0]) * along, from[1] + (to[1] - from[1]) * along - rise * Math.sin(Math.PI * along)];
    };
    const [x, y] = point(u), [nx, ny] = point(Math.min(1, u + 0.02));
    // Nose first, and nose to them still on its way back: a fish is drawn
    // with its head to the left.
    const ahead = side * (taken || u < 0.5 ? 1 : -1);
    const slope = Math.atan2((ny - y) * ahead, (nx - x) * ahead || 1e-6);
    const opening = taken ? Math.max(0, 1 - u / OPEN) : 1 - Math.sin(Math.PI * u);
    const closing = taken ? Math.max(0, (u - (1 - CLOSE)) / CLOSE) : 0;
    const fish = this.config.catch[pass.kind], {flight} = this.config;
    const flap = flight.frames[Math.floor(pass.t / flight.flap) % flight.frames.length];
    const [kx, ky] = project(at.x, at.y, at.z);
    const near = Math.max(at.x, villager.x) + EDGE, deep = Math.max(at.y, villager.y) + EDGE;
    sprites.push({
      image: this.art.get(fish.image), sx: flap * fish.cell[0], sy: 0, w: fish.cell[0], h: fish.cell[1], ax: fish.pivot[0], ay: fish.pivot[1],
      x: at.x, y: at.y, z: at.z, dx: x - kx, dy: y - ky, lift: 0,
      mirrored: side > 0, turn: TILT * slope, alpha: 1 - closing ** 3,
      size: 1 - (1 - SMALL[0]) * opening ** 2 - (1 - SMALL[1]) * closing,
      bare: true, // Kurai's until it lands: the night keeps its dots off it
      box: {x0: near, y0: deep, x1: near, y1: deep, z0: at.ground + 5, z1: at.ground + 8}
    });
  }
}
