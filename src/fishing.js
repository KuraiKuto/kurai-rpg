// Fishing, from the end of the pier.
//
// Where the place says one can fish (data/places: "fishing"), a key, or a
// click or a finger on the water, casts the line. The float lies on the
// water and bobs. When something takes it, it goes under: there is a moment
// to pull, the same key or a press anywhere. Pulled in that moment, the fish
// comes up on the line, goes over Kurai's head and into the bag. Pulled
// before the bite, the line comes up empty and whatever was near is gone;
// left too long, the float comes back up alone.
//
// The drawings are the art lead's (ART.md, Fishing): Kurai casting, waiting
// and pulling from the front and from the back, the cork, the splash, four
// fish and the bag. Their cells, ground points and paces are in
// data/catalog.json under "fishing", and nothing here knows a number of
// them. The line is inked into Kurai's sheets, so it is where Kurai stands
// that decides where the float lies: a fixed way to the side on the picture,
// one of four (the two drawn views and their mirror images). A cast is only
// made where that point is open water that can be seen, not the deck, not
// the wall under it, not a boat; standing still where a line can be cast, a
// ring on the water shows where the float would lie.
//
// The water has its hours, and they are what the fisher says of it
// (data/lines.json). In the morning they are just under the pier, and bite
// soon. By day it is mostly nothing. When the evening comes the little ones
// come up, and can be seen rising. At night it is the conger, and it is heard
// under the float before it takes. The sea bream is for whoever is on the
// pier at first light. Which fish, and how long the wait, is in the catalog
// too, under "hours".
//
// And the fish hear. A foot put down hard on the planks, a voice, a gull
// crying over the pier: each adds to the noise the water has heard, which
// dies away in a few seconds, and is seen as rings going off from the pier.
// While there is noise nothing comes to the float, and with enough of it
// what was about to take it leaves. Walking the pier at a stroll makes
// almost none.
//
// What is caught is Kurai's from the moment it is hooked: it is written to
// the save (save.js) then, though it is counted in the bag (bag.js) only
// once it has dropped in.

import {project, unproject} from './iso.js';

// The four ways a line is cast: to which side of the picture the float
// lies, which of the two drawn views shows it (the others are their mirror
// images), and how Kurai faces afterwards, as actor.js counts it.
const WAYS = {
  se: {side: 1, view: 'se', facing: 0},
  sw: {side: -1, view: 'se', facing: 2},
  nw: {side: -1, view: 'ne', facing: 4},
  ne: {side: 1, view: 'ne', facing: 6}
};
// Which of them to try first, by the way Kurai faces (se, s, sw, w, nw, n, ne, e).
const FIRST = [
  ['se', 'ne', 'sw', 'nw'], ['se', 'sw', 'ne', 'nw'], ['sw', 'se', 'nw', 'ne'], ['sw', 'nw', 'se', 'ne'],
  ['nw', 'sw', 'ne', 'se'], ['ne', 'nw', 'se', 'sw'], ['ne', 'se', 'nw', 'sw'], ['se', 'ne', 'sw', 'nw']
];
// Where the bag is put down, on the picture, in source pixels from Kurai's
// feet, for a float to the right: the first of these that is free deck.
// Away from the line, and far enough to the side, or low enough, that its
// drawing (as large as Kurai) leaves Kurai in view.
const BAG = [[-250, 60], [-270, -30], [-230, 150], [-60, 215], [-290, -110], [90, 225], [-180, 215], [270, 170]];
const ROOM = 0.3;      // tiles: the bag needs this much deck around its middle
const APART = 0.95;    // tiles: and is put no nearer than this to someone standing there
const OVER = 410;      // source pixels above Kurai's feet: the catch goes at least this high on its way, over the ears
const CLEAR = 48;      // source pixels: the water must be open this far to each side of the cork, for its rings
const LEAN = [110, 14]; // source pixels: how far the camera leans toward the float
const SETTLE = 0.35;   // seconds after the float lands during which a second press is not a pull
const TIP = 0.3;       // seconds a nibble tips the cork
const NEXT = [0.8, 1.9]; // seconds from a nibble to what comes after it
const FIRST_TOUCH = [0.3, 0.9]; // seconds from a fish arriving to its first touch of the cork
const HANG = 1.28;     // radians: how a fish hangs from the line, head up (the art book's angle)
const TURN = 2.85;     // radians it turns through on its way to the bag: it arrives nose down
const RISE = 207;      // source pixels: how high its way arches, at the least
const SINK = 458;      // source pixels it slips down into the bag
const AWAY = 0.3;      // tiles: further than this from where the line was cast, Kurai has left
const NOISE = 2;       // the most noise the water remembers
const SCARE = 0.25;    // each this much noise sends something off, seen as rings on the water
const FLED = 1;        // above this much noise, a fish that was at the float leaves
const HINT = 2.4;      // seconds between two rings where the float would lie, while Kurai stands there
const EDGE = 1e-3;     // tiles: what must be drawn over something else stands this much in front of it
const POP = 9;         // how briskly the bag is put down and taken up, per second
const LEAPS = 0.45;    // of the little ones that come up in the evening, how many leave the water
const LEAP = 0.62;     // seconds one is in the air
const HOP = [84, 66];  // source pixels: how high it goes, and how far along
const SMALL = 0.7;     // how large it is drawn: these are the little ones

const between = ([low, high]) => low + Math.random() * (high - low);
const whole = ([low, high]) => low + Math.floor(Math.random() * (high - low + 1));
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export class Fishing {
  // "config" is "fishing" in data/catalog.json. "save" keeps the bag
  // (save.js); "said" is told, in words, what happens, for those who do not
  // see the picture.
  constructor(place, view, life, art, config, save, said = null) {
    this.place = place;
    this.view = view;
    this.life = life;
    this.art = art;
    this.config = config;
    this.save = save;
    this.said = said;
    this.sea = view.sea.h;
    this.hours = config.hours.slice().sort((a, b) => a.from - b.from);

    this.state = 'none'; // none, cast, wait, bite, pull, land, ready
    this.t = 0;          // seconds in that state
    this.way = 'se';
    this.at = null;      // where Kurai stood to cast: {x, y, z}
    this.float = null;   // where the cork lies: {x, y} on the water, {sx, sy} on the picture
    this.bag = null;     // where the bag is put down: {x, y, z}
    this.shown = 0;      // how far the bag is out, 0 to 1
    this.held = 0;       // seconds since the line was laid on the water: the rod moves to it
    this.left = 0;       // seconds until the next thing happens at the float
    this.fish = null;    // the kind that has come to it
    this.nibbles = 0;    // touches of the cork before it takes
    this.tip = 0;        // seconds left of a touch
    this.omen = false;   // it has been heard coming
    this.hooked = null;  // the kind on the line, as it is pulled
    this.caught = 0;     // how many were landed since the game opened
    this.missed = 0;     // and how many got away

    this.noise = 0;      // what the water has heard, 0 to NOISE
    this.fright = 0;     // noise not yet shown as rings
    this.steps = 0;
    this.rise = 1;       // seconds until the next of the little ones comes up
    this.hint = 0.6;     // seconds until the next ring where the float would lie
    this.still = 0;      // seconds Kurai has stood
    this.leaps = [];     // the little ones in the air: {x, y, age, side, kind}
    this.sprites = [];   // what the view draws among the things, this frame
    this.people = null;  // those of the place, when it has any: the bag is not put down at their feet
    this.sack = null;    // the bag among them, to be pressed

    // A gull crying over the pier is heard under it.
    life.listeners.push((name, x, y) => {
      if (name === 'skree') this.disturb(config.noise.cry, x, y);
    });
  }

  // Every drawing fishing needs.
  static sheetsOf(config) {
    const {angler, float, bag} = config;
    return [
      ...['cast', 'wait', 'pull'].flatMap(action => ['se', 'ne'].map(view => angler.sheets.replace('{action}', action).replace('{facing}', view))),
      ...Object.values(float).map(sheet => sheet.image),
      bag.closed, bag.open, bag.lip,
      ...Object.values(config.catch).map(fish => fish.image)
    ];
  }

  // ---- What the game asks ----

  // Whether Kurai is held by the line: casting, waiting or landing a catch.
  get locked() {
    return this.state !== 'none' && this.state !== 'ready';
  }

  // The kind of fish on its way to the bag: caught, and not in it yet.
  get pending() {
    return (this.state === 'pull' || this.state === 'land') && this.hooked ? this.hooked : null;
  }

  // The key: cast, or pull. Returns true when it was for fishing.
  act(player, hour, toward = null) {
    switch (this.state) {
      case 'none':
      case 'ready':
        return this.cast(player, hour, toward);
      case 'wait':
        if (this.t >= SETTLE) this.pull(null);
        return true;
      case 'bite':
        this.pull(this.fish);
        return true;
      default:
        return true; // the cast, the pull and the catch take the time they take
    }
  }

  // A click or a finger at a point of the window. With the line out it is a
  // pull, wherever it lands. Otherwise, on open water and with Kurai where
  // one can fish, it casts that way. Returns true when it was for fishing.
  press(cssX, cssY, player, hour) {
    if (this.locked) return this.act(player, hour);
    if (!this.place.fishingAt(player.x, player.y)) return false;
    const water = this.view.waterAt(cssX, cssY);
    return water ? this.cast(player, hour, water) : false;
  }

  // Whether a point of the window is on the bag, while it stands on the deck.
  onBag(cssX, cssY) {
    const sack = this.sack;
    if (!sack || this.shown < 0.5 || sack.left === undefined) return false;
    const [left, top] = this.view.toWindow(sack.left + sack.w * 0.15, sack.top), [right, bottom] = this.view.toWindow(sack.right - sack.w * 0.15, sack.bottom);
    return cssX >= left && cssX <= right && cssY >= top && cssY <= bottom;
  }

  // Kurai wants to walk: the line is brought in, and whatever was at it is left.
  leave() {
    if (this.state !== 'wait' && this.state !== 'bite') return;
    this.ripple(this.float.x, this.float.y);
    this.life.hear('plop', this.float.x, this.float.y, 0.5);
    this.state = 'ready';
    this.t = 0;
  }

  // ---- Where a line can be cast ----

  // Where the cork would lie for a cast one way from where someone stands.
  floatOf(actor, way) {
    const {angler} = this.config, {side, view} = WAYS[way];
    const [px, py] = project(actor.x, actor.y, actor.z);
    const sx = px + side * (angler.float[view][0] - angler.anchor[0]), sy = py + angler.float[view][1] - angler.anchor[1];
    const [x, y] = unproject(sx, sy, this.sea);
    return {x, y, sx, sy};
  }

  // Whether that is open water, with room for the rings of the cork.
  open({sx, sy}) {
    return [0, -CLEAR, CLEAR].every(dx => this.view.open(...unproject(sx + dx, sy, this.sea)));
  }

  // The way to cast from where someone stands: toward a point of the water
  // when one is given, and otherwise the way they face, or the nearest to it
  // that has water. Null where no cast can be made.
  wayFor(actor, toward = null) {
    if (!this.place.fishingAt(actor.x, actor.y)) return null;
    const ways = FIRST[actor.facing].filter(way => this.open(this.floatOf(actor, way)));
    if (!toward || ways.length < 2) return ways[0] || null;
    const far = way => {
      const float = this.floatOf(actor, way);
      return Math.hypot(float.x - toward[0], float.y - toward[1]);
    };
    return ways.reduce((best, way) => far(way) < far(best) ? way : best);
  }

  // Where the bag goes: beside Kurai, on the same deck, clear of everything.
  bagFor(actor, side) {
    const place = this.place;
    for (const [dx, dy] of BAG) {
      const [u, v] = unproject(side * dx, dy);
      const x = actor.x + u, y = actor.y + v;
      const tile = place.tile(Math.floor(x), Math.floor(y));
      if (!tile || !tile.walk || tile.stairs || tile.level !== actor.ground) continue;
      const body = {x, y};
      place.pushOut(body, ROOM);
      if (Math.hypot(body.x - x, body.y - y) > 1e-4) continue;
      const crowd = this.people ? this.people.shown : [];
      if (crowd.every(other => Math.hypot(other.x - x, other.y - y) > APART)) return {x, y, z: actor.ground};
    }
    return {x: actor.x + 0.02, y: actor.y + 0.02, z: actor.ground}; // no room: at Kurai's feet
  }

  // ---- The line ----

  cast(player, hour, toward = null) {
    const way = this.wayFor(player, toward);
    if (!way) return false;
    const moved = !this.at || Math.hypot(player.x - this.at.x, player.y - this.at.y) > 1e-3 || way !== this.way;
    this.way = way;
    this.at = {x: player.x, y: player.y, z: player.ground};
    this.float = this.floatOf({x: player.x, y: player.y, z: player.ground}, way);
    // The bag stays where it was put down, unless Kurai has moved or turned.
    if (moved || !this.bag) this.bag = this.bagFor(player, WAYS[way].side);
    player.facing = WAYS[way].facing;
    this.state = 'cast';
    this.t = 0;
    this.thrown = this.laid = false;
    return true;
  }

  // The part of the day the water is in: its habits at that hour.
  partOf(hour) {
    let part = this.hours[this.hours.length - 1];
    for (const entry of this.hours) if (entry.from <= hour) part = entry;
    return part;
  }

  // The float lies quiet: something will come to it, sooner or later.
  settle(hour) {
    this.left = between(this.partOf(hour).wait);
    this.fish = null;
    this.nibbles = 0;
    this.tip = 0;
    this.omen = false;
  }

  // One of the fish of the hour, each as likely as its number says.
  pick(part) {
    const kinds = Object.entries(part.bites).filter(([kind]) => this.config.catch[kind]);
    let turn = Math.random() * kinds.reduce((sum, [, weight]) => sum + weight, 0);
    for (const [kind, weight] of kinds) {
      turn -= weight;
      if (turn < 0) return kind;
    }
    return kinds.length ? kinds[0][0] : null;
  }

  pull(kind) {
    this.hooked = kind;
    this.state = 'pull';
    this.t = 0;
    this.broke = this.dropped = false;
    if (kind) {
      // It is Kurai's from now on: kept at once, whatever happens to the page.
      this.save.add(kind);
      this.tell(`Kurai has caught a ${this.config.catch[kind].name.toLowerCase()}.`);
    } else {
      if (this.fish) this.missed++;
      this.tell('Too soon. The line comes up empty.');
    }
  }

  tell(words) {
    if (this.said) this.said.textContent = words;
  }

  // ---- What the water hears ----

  // How far a point is from where one can fish, in tiles.
  far(x, y) {
    let least = Infinity;
    for (const {from} of this.place.fishing) {
      least = Math.min(least, Math.hypot(x - clamp(x, from[0], from[2]), y - clamp(y, from[1], from[3])));
    }
    return least;
  }

  // A noise, made at a point when one is given: heard if it is near enough.
  disturb(amount, x, y) {
    if (x !== undefined && this.far(x, y) > this.config.noise.reach) return;
    const heard = Math.min(NOISE, this.noise + amount) - this.noise;
    this.noise += heard;
    this.fright += amount;
  }

  listen(dt, player, people) {
    const noise = this.config.noise;
    this.noise *= Math.exp(-dt / noise.ebb);
    // A foot on the planks: the harder it comes down, the further it carries.
    if (player.steps !== this.steps) {
      this.steps = player.steps;
      const tile = this.place.tile(Math.floor(player.x), Math.floor(player.y));
      if (tile && tile.ground === noise.planks) this.disturb(noise.step * Math.min(1, player.pace / player.look.speed) ** 3, player.x, player.y);
    }
    // A voice, for as long as a line is being said.
    const talk = people && people.talk;
    if (talk && talk.shown < talk.text.length) this.disturb(noise.word * dt, talk.villager.x, talk.villager.y);
  }

  // A ring on the water, and with "then" a second a little further on: the
  // way something went.
  ripple(x, y, then = null) {
    const {life, sea} = this;
    life.rings.push(life.sprite(life.effects.ring, {x, y, z: sea, flatBox: true}));
    if (!then) return;
    const second = life.sprite(life.effects.ring, {x: x + then[0], y: y + then[1], z: sea, flatBox: true});
    second.age = -0.3;
    life.rings.push(second);
  }

  // A point of open water about where one can fish, at most "reach" tiles
  // from it, or null when none was found.
  somewhere(reach) {
    const waters = this.place.fishing;
    for (let tries = 0; tries < 8; tries++) {
      const {from} = waters[Math.floor(Math.random() * waters.length)];
      const x = from[0] - reach + Math.random() * (from[2] - from[0] + 2 * reach);
      const y = from[1] - reach + Math.random() * (from[3] - from[1] + 2 * reach);
      if (this.view.open(x, y)) return {x, y, from};
    }
    return null;
  }

  // What shows on the water: what the noise sent off, the little ones
  // coming up in the evening, and where the float would lie.
  stir(dt, player, hour) {
    const near = this.far(player.x, player.y) < 16;
    while (this.fright >= SCARE) {
      this.fright -= SCARE;
      const spot = near && this.somewhere(2.4);
      if (!spot) continue;
      // Away from the pier.
      const dx = spot.x - (spot.from[0] + spot.from[2]) / 2, dy = spot.y - (spot.from[1] + spot.from[3]) / 2, long = Math.hypot(dx, dy) || 1;
      this.ripple(spot.x, spot.y, [0.45 * dx / long, 0.45 * dy / long]);
    }
    const part = this.partOf(hour);
    if (part.rises && near) {
      this.rise -= dt;
      if (this.rise <= 0) {
        this.rise = between(part.rises);
        const spot = this.somewhere(4);
        if (spot) {
          this.ripple(spot.x, spot.y);
          // Some of them come right out of the water, and fall back into it.
          if (part.leaps && this.config.catch[part.leaps] && Math.random() < LEAPS) {
            this.leaps.push({x: spot.x, y: spot.y, age: 0, side: Math.random() < 0.5 ? -1 : 1, kind: part.leaps});
          } else if (Math.random() < 0.4) {
            this.life.hear('plop', spot.x, spot.y, 0.3);
          }
        }
      }
    }
    for (const leap of this.leaps) {
      leap.age += dt;
      if (leap.age < LEAP) continue;
      const [x, y] = unproject(...project(leap.x, leap.y, this.sea).map((value, n) => n ? value : value + leap.side * HOP[1]), this.sea);
      this.ripple(x, y);
      this.life.hear('plop', x, y, 0.45);
    }
    this.leaps = this.leaps.filter(leap => leap.age < LEAP);
    // Standing where a line can be cast: a ring where the float would lie.
    this.still = player.pace < 0.05 ? this.still + dt : 0;
    if (this.locked || this.still < 0.5) {
      this.hint = 0.4;
      return;
    }
    this.hint -= dt;
    if (this.hint > 0) return;
    this.hint = HINT;
    const way = this.wayFor(player);
    if (!way) return;
    const float = this.floatOf({x: player.x, y: player.y, z: player.ground}, way);
    this.ripple(float.x, float.y);
  }

  // ---- Every frame ----

  // "hour" is the hour of the village. The wait is in seconds of ours,
  // however fast the clock is moved: a bite is for a hand to answer.
  update(dt, player, hour, people = null) {
    this.listen(dt, player, people);
    this.stir(dt, player, hour);
    const {config, float} = this;
    const {angler} = config;
    this.t += dt;
    switch (this.state) {
      case 'cast': {
        const frame = Math.floor(this.t / angler.cast);
        if (frame >= 2 && !this.thrown) {
          this.thrown = true;
          this.life.hear('swish', player.x, player.y, 0.8);
        }
        if (frame >= 3 && !this.laid) {
          this.laid = true;
          this.life.hear('plop', float.x, float.y, 1);
        }
        if (frame >= angler.frames) {
          this.state = 'wait';
          this.t = this.held = 0;
          this.settle(hour);
        }
        break;
      }
      case 'wait':
        this.held += dt;
        this.tip = Math.max(0, this.tip - dt);
        if (!this.fish) {
          // Nothing comes while the water still rings with a noise.
          this.left -= dt * clamp(1 - this.noise, 0, 1);
          if (this.left > 0) break;
          this.fish = this.pick(this.partOf(hour));
          if (!this.fish) {
            this.settle(hour);
            break;
          }
          this.nibbles = whole(config.catch[this.fish].nibbles);
          this.left = between(FIRST_TOUCH);
          break;
        }
        if (this.noise > FLED) {
          // It was there, and it has heard.
          this.ripple(float.x, float.y, [0.3 * WAYS[this.way].side, -0.3 * WAYS[this.way].side]);
          this.missed++;
          this.settle(hour);
          break;
        }
        this.left -= dt;
        if (this.left > 0) break;
        if (this.nibbles > 0) {
          this.nibbles--;
          this.tip = TIP;
          this.left = between(NEXT);
          this.life.hear('nibble', float.x, float.y, 1);
          break;
        }
        // At night it is heard coming up, a moment before it takes.
        const heard = this.partOf(hour).heard;
        if (heard && !this.omen) {
          this.omen = true;
          this.left = heard;
          this.life.hear('bubble', float.x, float.y, 1);
          break;
        }
        this.state = 'bite';
        this.t = 0;
        this.life.hear('bite', float.x, float.y, 1.6);
        if (navigator.vibrate) navigator.vibrate(40);
        break;
      case 'bite':
        this.held += dt;
        if (this.t < config.catch[this.fish].moment) break;
        // Too late: it has taken the bait and gone, and the cork comes back up.
        this.missed++;
        this.tell('Too late. It is gone.');
        this.ripple(float.x, float.y);
        this.life.hear('plop', float.x, float.y, 0.6);
        this.state = 'wait';
        this.t = SETTLE;
        this.settle(hour);
        break;
      case 'pull': {
        const frame = Math.floor(this.t / angler.pull);
        if (frame >= 1 && !this.broke) {
          this.broke = true;
          // A fish breaks the water with a splash that is written; a bare hook hardly makes a sound.
          if (this.hooked) this.life.say('splash', float.x, float.y, this.sea, {dy: -96, size: 0.75, last: 0.8, drift: [0, -30]}, 1.2);
          else this.life.hear('plop', float.x, float.y, 0.6);
        }
        if (frame < angler.frames) break;
        this.state = this.hooked ? 'land' : 'ready';
        this.t = 0;
        break;
      }
      case 'land': {
        const {air, slip} = config.flight;
        if (this.t >= air && !this.dropped) {
          this.dropped = true;
          this.life.hear('drop', this.bag.x, this.bag.y, 1);
        }
        if (this.t < air + slip) break;
        this.caught++;
        this.hooked = null;
        this.state = 'ready';
        this.t = 0;
        break;
      }
      case 'ready':
        // The rod is put away when Kurai walks off, and the bag taken along.
        if (Math.hypot(player.x - this.at.x, player.y - this.at.y) > AWAY) this.state = 'none';
        break;
    }
    const out = this.state !== 'none';
    this.shown += ((out ? 1 : 0) - this.shown) * (1 - Math.exp(-POP * dt));
    if (Math.abs((out ? 1 : 0) - this.shown) < 0.02) this.shown = out ? 1 : 0;
    this.view.watch = out ? [WAYS[this.way].side * LEAN[0], LEAN[1]] : null;
    player.busy = this.locked;
    this.dress(player);
  }

  // ---- What is drawn ----

  // Kurai's drawing while the line is out, and what the view draws with it:
  // the cork or the splash, the catch on the line and in the air, the bag.
  dress(player) {
    const sprites = this.sprites;
    sprites.length = 0;
    player.stance = null;
    this.sack = null;
    for (const leap of this.leaps) {
      // Up head first, over, and down head first: seen from where it left the water.
      const fish = this.config.catch[leap.kind], along = leap.age / LEAP;
      const flap = this.config.flight.frames[Math.floor(leap.age / this.config.flight.flap) % this.config.flight.frames.length];
      sprites.push({
        image: this.art.get(fish.image), sx: flap * fish.cell[0], sy: 0, w: fish.cell[0], h: fish.cell[1], ax: fish.pivot[0], ay: fish.pivot[1],
        x: leap.x, y: leap.y, z: this.sea, dx: leap.side * HOP[1] * along, dy: 0, lift: HOP[0] * Math.sin(Math.PI * along) - 8,
        mirrored: leap.side > 0, alpha: 1, bare: true, size: SMALL, turn: -leap.side * (1 - 2 * along),
        floor: project(leap.x, leap.y, this.sea)[1],
        box: {x0: leap.x, y0: leap.y, x1: leap.x, y1: leap.y, z0: this.sea, z1: this.sea + 2}
      });
    }
    if (this.state === 'none' && this.shown <= 0) return;
    const {config, art, at, float, state, t} = this;
    const {angler, flight} = config;
    const {side, view} = WAYS[this.way];
    const mirrored = side < 0;
    const [kx, ky] = project(at.x, at.y, at.z);
    const ground = at.z;
    // In front of Kurai, by a hair: over the line that is inked on Kurai's sheet.
    const onLine = {x0: at.x + EDGE, y0: at.y + EDGE, x1: at.x + EDGE, y1: at.y + EDGE, z0: ground, z1: ground + 6};
    const cut = (sheet, frame, extra) => ({
      image: art.get(sheet.image), sx: frame * sheet.cell[0], sy: 0, w: sheet.cell[0], h: sheet.cell[1],
      ax: (sheet.anchor || sheet.pivot)[0], ay: (sheet.anchor || sheet.pivot)[1],
      z: 0, dx: 0, dy: 0, lift: 0, mirrored, alpha: 1, bare: true, ...extra
    });

    // Kurai, rod in paw.
    const pulling = state === 'pull' || state === 'land';
    const pose = state === 'cast' ? ['cast', Math.min(angler.frames - 1, Math.floor(t / angler.cast))]
      : state === 'wait' || state === 'bite' ? ['wait', Math.floor(this.held / angler.wait) % angler.frames]
      : pulling ? ['pull', state === 'land' ? angler.frames - 1 : Math.min(angler.frames - 1, Math.floor(t / angler.pull))] : null;
    if (pose) {
      player.stance = {
        image: angler.sheets.replace('{action}', pose[0]).replace('{facing}', view), cell: pose[1], columns: angler.frames,
        mirrored, size: angler.cell, anchor: angler.anchor
      };
    }

    // The bag, tied; open from the moment the catch is lifted until it is in.
    const {bag} = config;
    const open = state === 'land' || (state === 'pull' && this.hooked && pose[1] >= 2);
    const sack = {image: bag.open, cell: bag.cell, anchor: bag.anchor};
    const grown = 0.6 + 0.4 * this.shown;
    const down = (image, ahead, extra) => cut({...sack, image}, 0, {
      x: this.bag.x, y: this.bag.y, z: this.bag.z, size: grown, alpha: Math.min(1, this.shown * 1.4),
      box: {x0: this.bag.x + ahead, y0: this.bag.y + ahead, x1: this.bag.x + ahead, y1: this.bag.y + ahead, z0: ground, z1: ground + 4}, ...extra
    });
    this.sack = down(open ? bag.open : bag.closed, 0, {tone: 0.4 * grown});
    sprites.push(this.sack);
    const [bx, by] = project(this.bag.x, this.bag.y, this.bag.z);

    // The catch.
    const fish = this.hooked && config.catch[this.hooked];
    const flap = age => flight.frames[Math.floor(Math.max(0, age) / flight.flap) % flight.frames.length];
    if (fish && state === 'pull' && pose[1] >= 2) {
      // On the line: lifted, as far as it is out of the water; then clear of it.
      const [px, py] = pose[1] === 2 ? angler.lift[view] : angler.clear;
      sprites.push(cut(fish, flap(t - 2 * angler.pull), {
        x: at.x, y: at.y, z: at.z, dx: side * (px - angler.anchor[0]), dy: py - angler.anchor[1],
        turn: side * HANG, box: onLine, floor: pose[1] === 2 ? float.sy : undefined
      }));
    } else if (fish && state === 'land') {
      // Let go: over Kurai's head, turning nose down, and into the bag.
      const arc = Math.min(1, t / flight.air), sink = Math.max(0, (t - flight.air) / flight.slip);
      const fromX = kx + side * (angler.clear[0] - angler.anchor[0]), fromY = ky + angler.clear[1] - angler.anchor[1];
      const toX = bx + side * (bag.mouth[0] - bag.anchor[0]), toY = by + bag.mouth[1] - bag.anchor[1];
      // High enough, halfway, to pass over Kurai's ears.
      const rise = Math.max(RISE, (fromY + toY) / 2 - (ky - OVER));
      const x = fromX + (toX - fromX) * arc, y = fromY + (toY - fromY) * arc - rise * Math.sin(Math.PI * arc) + SINK * sink;
      const high = Math.max(at.x, this.bag.x) + EDGE, deep = Math.max(at.y, this.bag.y) + EDGE;
      sprites.push(cut(fish, flap(t + 2 * angler.pull), {
        x: at.x, y: at.y, z: at.z, dx: x - kx, dy: y - ky, turn: side * (HANG - TURN * arc),
        // In the air it is over everything about; slipping in, behind the lip of the bag.
        box: sink > 0 ? {x0: this.bag.x + EDGE, y0: this.bag.y + EDGE, x1: this.bag.x + EDGE, y1: this.bag.y + EDGE, z0: ground, z1: ground + 4}
          : {x0: high, y0: deep, x1: high, y1: deep, z0: ground + 5, z1: ground + 8},
        floor: sink > 0 ? by - (bag.anchor[1] - bag.brim) : undefined
      }));
    }
    if (open) sprites.push(down(bag.lip, 2 * EDGE));

    // The cork, and what the water does about it.
    let surface = null;
    const {bob, bite, splash} = config.float;
    if (state === 'cast' && pose[1] === 3) surface = [splash, 0];
    else if (state === 'wait') surface = this.tip > 0 ? [bite, 0] : [bob, bob.frames[Math.floor(this.held / bob.pace) % bob.frames.length]];
    else if (state === 'bite') surface = [bite, bite.frames[Math.min(bite.frames.length - 1, Math.floor(t / bite.pace))]];
    else if (state === 'pull') surface = pose[1] === 0 ? (this.hooked ? [bite, 2] : [bob, 1]) : [splash, splash.frames[pose[1] - 1]];
    if (surface) sprites.push(cut(surface[0], surface[1], {x: float.x, y: float.y, z: this.sea, box: onLine}));
  }
}
