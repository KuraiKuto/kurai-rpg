// The life of a place: everything that moves in it and everything it says.
//
// One wind goes through all of it (wind.js). The view asks it how the plants
// bend, how the cloth and the lanterns swing and how the sea runs; here it
// carries the smoke of the chimneys, shakes the leaves off the maples and
// rings the chime. The cat and the gulls live here too (cat.js, gulls.js).
//
// Every sound is also written in the picture, as in a manga: a word of brush
// lettering where the sound is made, small and soon gone. A step, a wave, a
// gull, the cat, the chime; and the bell of the shrine, which shakes the
// whole picture. sound.js makes them heard.
//
// What a thing does is said in data/catalog.json, with the thing: "smoke"
// (the mouth of its chimney), "leaves" (the crown they fall from), "chime",
// "bell", "alive" (a cat, a gull), "cosy" (where a cat would curl up by it).
// Points are in source pixels of the drawing, like its anchor.

import {project, LEVEL} from './iso.js';
import {Wind, DOWNWIND} from './wind.js';
import {WAVE, wavePhase, rushAt} from './sea.js';
import {Cat, Footing} from './cat.js';
import {Gull} from './gulls.js';

const NEAR = 20;        // tiles: further than this from the player, nothing is made to move or to sound
const EARSHOT = 6;      // tiles: at this distance a sound is half as loud
const STEP = 48;        // source pixels: how tall a footstep is written
const PUFFS = 2;        // a chimney lets a puff go every so many drawings of the smoke, to make one plume
const LEAVES = 36;      // on the screen at once, at most
const QUAKE = 11;       // pixels of the screen: how far the bell throws the picture
const HEARD = 0.3;      // how loud the bell still is at the far end of the village, of what it is beside it
const TAU = 2 * Math.PI;

const between = (low, high) => low + Math.random() * (high - low);

export class Life {
  constructor(place, catalog, art, sound) {
    this.place = place;
    this.sound = sound;
    this.wind = new Wind();
    this.time = 0;
    this.sprites = [];            // what the view draws among the things, this frame
    this.words = [];              // the sounds lettered over the picture
    this.shake = {x: 0, y: 0};    // pixels of the screen: the picture thrown about by the bell
    this.quake = 0;               // what is left of that, 1 to 0
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches; // then the bell does not shake the picture
    this.ear = {x: 0, y: 0, pace: 0, still: 0};
    this.listeners = [];          // whoever else hears what is made heard: the fish (fishing.js)

    // The sheets of art/sprites, with their drawings loaded.
    const sheets = group => Object.fromEntries(Object.entries(group)
      .filter(([, sheet]) => sheet && sheet.image)
      .map(([name, sheet]) => [name, {...sheet, image: art.get(sheet.image)}]));
    const {cat, gull, effects, words} = catalog.life;
    this.effects = sheets(effects);
    this.effects.smoke.image = bodied(this.effects.smoke.image);
    this.passing = new Set(Object.values(this.effects)); // what comes and goes: smoke, leaves, dust, rings
    this.lettering = sheets(words);
    this.leafMiddles = middlesOf(this.effects.leaf);

    // The ground: what a foot says on it, where the water is, how near.
    this.grounds = catalog.grounds;
    this.water = place.tiles.map(tile => Boolean(tile && this.grounds[tile.ground]?.shore));
    this.toSea = this.distances();
    const walked = place.tiles.filter(tile => tile?.walk).map(tile => tile.level);
    this.low = Math.min(0, ...walked);
    this.high = Math.max(1, ...walked);
    this.beach = this.shores();

    // What the things of the place do.
    const pointOf = (thing, [px, py]) => ({
      thing, x: thing.x, y: thing.y, z: thing.z,
      dx: thing.flipped ? thing.anchor[0] - px : px - thing.anchor[0],
      lift: thing.anchor[1] - py
    });
    this.chimneys = [];
    this.maples = [];
    this.chimes = [];
    this.bells = new Map();
    const animals = [];
    for (const thing of place.things) {
      const traits = thing.traits || {};
      if (traits.smoke) this.chimneys.push({...pointOf(thing, traits.smoke), next: Math.random()});
      if (traits.leaves) this.maples.push({thing, crown: traits.leaves, next: Math.random() * 3});
      if (traits.chime) this.chimes.push({...pointOf(thing, traits.chime), next: between(1, 4)});
      if (traits.bell) this.bells.set(thing, {...pointOf(thing, traits.bell), touched: -9, rung: -9});
      if (traits.alive) animals.push(thing);
    }
    // The animals get up and leave: the place no longer holds them still.
    for (const thing of animals) {
      thing.gone = true;
      place.release(thing);
    }
    this.puffs = [];
    this.leaves = [];
    this.dust = [];
    this.rings = [];
    this.footing = new Footing(place, cat.radius);
    const home = animals.find(thing => thing.traits.alive === 'cat');
    this.cat = home ? new Cat(this, sheets(cat), cat, home) : null;
    this.gulls = animals.filter(thing => thing.traits.alive === 'gull').map((thing, n) => new Gull(this, sheets(gull), gull, thing, n));

    this.steps = 0;
    this.fish = between(6, 14);
    this.surf = null; // the stretch of shore whose waves are being written
    this.surfPhase = 0;
    this.swell = 0;
  }

  // ---- What the game asks at every frame ----

  update(dt, player) {
    this.time += dt;
    this.wind.update(dt);
    const ear = this.ear;
    ear.x = player.x;
    ear.y = player.y;
    ear.z = player.z;
    ear.pace += (player.pace - ear.pace) * Math.min(1, dt * 6);
    ear.still = player.pace < 0.05 ? ear.still + dt : 0;
    ear.px = project(player.x, player.y, player.z)[0];

    this.walk(player);
    this.strike(player);
    this.smoke(dt);
    this.fall(dt);
    this.wash(dt);
    this.ring(dt);
    this.jump(dt);
    if (this.cat) this.cat.update(dt);
    for (const gull of this.gulls) gull.update(dt);
    this.fade(dt);

    // The bell: the picture is thrown about, less and less.
    if (this.quake > 0.01) {
      this.quake *= Math.exp(-dt / 0.3);
      const reach = this.calm ? 0 : QUAKE * this.quake;
      this.shake.x = reach * Math.sin(this.time * 67);
      this.shake.y = reach * 0.7 * Math.sin(this.time * 83 + 1);
    } else {
      this.quake = this.shake.x = this.shake.y = 0;
    }

    // What the view is to draw among the things.
    const sprites = this.sprites;
    sprites.length = 0;
    for (const list of [this.rings, this.dust, this.leaves, this.puffs]) {
      for (const sprite of list) sprites.push(sprite);
    }
    if (this.cat) sprites.push(this.cat.sprite);
    for (const gull of this.gulls) sprites.push(gull.sprite);

    // What never stops: the sea, louder near the water; the wind, louder at the top.
    const here = this.place.tile(Math.floor(player.x), Math.floor(player.y));
    const far = here ? this.toSea[here.y * this.place.width + here.x] : 30;
    this.sound.ambience({
      sea: 1 / (1 + (far / 6) ** 2),
      swell: this.swell,
      air: 0.24 + 0.76 * Math.max(0, (player.z - this.low) / (this.high - this.low)) ** 1.2,
      gust: this.wind.at(player.x, player.y)
    });
  }

  // ---- Sounds, heard and written ----

  // Make a sound heard from where it is made. "loud" is how loud it is there.
  // The points of the drawings that the life of the place starts from, for &debug.
  get marks() {
    return [...this.chimneys, ...this.chimes, ...this.bells.values()];
  }

  hear(name, x, y, loud = 1) {
    for (const listener of this.listeners) listener(name, x, y, loud);
    const far = Math.hypot(x - this.ear.x, y - this.ear.y);
    if (far > NEAR) return;
    const pan = (project(x, y)[0] - project(this.ear.x, this.ear.y)[0]) / 1100;
    this.sound.play(name, {gain: loud / (1 + (far / EARSHOT) ** 2), pan: Math.max(-0.8, Math.min(0.8, pan))});
  }

  // Letter a sound over the picture at a point of the world, (dx, dy) source
  // pixels from it on screen. It pops in, drifts, and is gone after "last"
  // seconds.
  write(name, x, y, z, {dx = 0, dy = 0, size = 1, last = 0.7, turn = between(-0.1, 0.1), drift = [0, -24], sharp = 1, quiver = 0} = {}) {
    const lettering = this.lettering[name];
    if (!lettering) return null;
    const word = {
      image: lettering.image, ax: lettering.anchor[0], ay: lettering.anchor[1],
      x, y, z, dx, dy, at: [dx, dy], full: size, size: size * 0.5, turn, lean: turn, alpha: 1,
      age: 0, last, drift, sharp, quiver
    };
    this.words.push(word);
    return word;
  }

  // Both at once: most sounds are heard where they are written.
  say(name, x, y, z, options = {}, loud = 1) {
    this.hear(name, x, y, loud);
    return this.write(name, x, y, z, options);
  }

  // ---- Steps ----

  // A word at the feet for each foot put down, by what the ground is made of.
  walk(player) {
    if (player.steps === this.steps) return;
    const first = player.setOff;
    this.steps = player.steps;
    const tile = this.place.tile(Math.floor(player.x), Math.floor(player.y));
    const ground = tile && this.grounds[tile.ground];
    if (!ground?.footstep) return;
    const side = this.steps % 2 ? 1 : -1;
    const hurry = Math.min(1, player.pace / player.look.speed);
    // The words are drawn at different sizes; at the feet they are all one height, and small.
    const size = STEP / this.lettering[ground.footstep].image.height;
    this.say(ground.footstep, player.x, player.y, player.z, {
      dx: side * between(62, 88), dy: between(-34, 2), size, last: 0.4, turn: side * between(0.02, 0.16), drift: [side * 14, -30]
    }, 0.55 + 0.45 * hurry);
    // Setting off on earth or sand kicks up a little dust behind the heel.
    if (first && ground.dust) {
      const facing = project(Math.cos(player.facing * Math.PI / 4), Math.sin(player.facing * Math.PI / 4))[0];
      this.dust.push(this.sprite(this.effects.dust, {x: player.x, y: player.y, z: player.z, mirrored: facing < 0, flatBox: true}));
    }
  }

  // ---- The bell ----

  // Walking into the bell rings it. It takes a fresh bump: leaning on it
  // does not ring it again.
  strike(player) {
    for (const thing of player.touched) {
      const bell = this.bells.get(thing);
      if (!bell) continue;
      const fresh = this.time - bell.touched > 0.4;
      bell.touched = this.time;
      if (fresh) this.toll(thing);
    }
  }

  // The bell is rung: by whoever walked into it, or by its keeper, at dawn
  // and at dusk. From close by it fills the screen and shakes the picture;
  // from the other end of the village it is still heard, and still written,
  // smaller, on the side it comes from.
  toll(thing) {
    const bell = this.bells.get(thing);
    if (!bell || this.time - bell.rung < 1.1) return;
    bell.rung = this.time;
    const far = Math.hypot(bell.x - this.ear.x, bell.y - this.ear.y);
    const loud = Math.max(HEARD, 1 / (1 + (Math.max(0, far - 5) / 12) ** 2));
    this.quake = Math.max(this.quake, loud);
    const pan = (project(bell.x, bell.y)[0] - project(this.ear.x, this.ear.y)[0]) / 2600;
    this.sound.play('dong', {gain: loud, pan: Math.max(-0.6, Math.min(0.6, pan))});
    const word = this.write('dong', bell.x, bell.y, bell.z, {
      dx: bell.dx, dy: -bell.lift - 40, size: 1, sharp: 2, last: 1.7, turn: between(-0.07, 0.07), drift: [0, -34], quiver: 1
    });
    if (word) {
      word.pop = 0.16;
      word.fill = 0.82 * (0.4 + 0.6 * loud); // of the screen, across: huge from close by, wherever it is seen from
      word.jolt = [0, 0];
    }
    // Everything hears it. The gulls go up, the cat starts, the maples let go of a few leaves.
    for (const gull of this.gulls) gull.startle(thing.x, thing.y);
    if (this.cat) this.cat.startle(thing.x, thing.y);
    for (const maple of this.maples) {
      if (Math.hypot(maple.thing.x - thing.x, maple.thing.y - thing.y) < 12) {
        for (let n = 0; n < 4; n++) this.shed(maple, between(0, 0.5));
      }
    }
  }

  // ---- Smoke ----

  smoke(dt) {
    const sheet = this.effects.smoke;
    for (const chimney of this.chimneys) {
      if (Math.hypot(chimney.x - this.ear.x, chimney.y - this.ear.y) > NEAR + 6) continue;
      // No smoke without fire: a hearth that someone tends (people.js) smokes while it burns.
      if (chimney.thing.burning === false) continue;
      chimney.next -= dt;
      if (chimney.next > 0) continue;
      chimney.next = PUFFS * sheet.pace * between(0.92, 1.08);
      const puff = this.sprite(sheet, chimney);
      puff.from = chimney.dx;
      // Smoke is above the roof it leaves, whatever the roof is.
      puff.box.z0 = chimney.thing.box.z1;
      puff.box.z1 = puff.box.z0 + 6;
      this.puffs.push(puff);
    }
    // Each puff plays its drawings once, and the wind carries it further the
    // higher it has risen.
    for (const puff of this.puffs) {
      const blow = this.wind.at(puff.x, puff.y);
      puff.blown = (puff.blown || 0) + 150 * blow * dt * puff.age / (sheet.pace * sheet.frames);
      puff.dx = puff.from + puff.blown;
    }
  }

  // ---- Leaves ----

  fall(dt) {
    for (const maple of this.maples) {
      const {thing} = maple;
      if (Math.hypot(thing.x - this.ear.x, thing.y - this.ear.y) > NEAR) continue;
      const blow = this.wind.at(thing.x, thing.y);
      maple.next -= dt * (0.25 + 2.6 * blow * blow);
      if (maple.next > 0) continue;
      maple.next = between(1.6, 3.6);
      this.shed(maple);
    }
    const sheet = this.effects.leaf;
    const place = this.place;
    for (const leaf of this.leaves) {
      if (leaf.lying) continue;
      const blow = this.wind.at(leaf.x, leaf.y);
      // It turns as it falls, drifts with the wind and swings across it.
      const swing = Math.sin(leaf.age * 3.1 + leaf.seed) * 0.5;
      const speed = (0.25 + 1.5 * blow) * dt;
      leaf.x += DOWNWIND.x * speed + DOWNWIND.y * swing * dt;
      leaf.y += DOWNWIND.y * speed - DOWNWIND.x * swing * dt;
      leaf.lift -= (105 + 30 * Math.sin(leaf.age * 4.3 + leaf.seed) - 55 * blow) * dt;
      const ground = place.groundAt(leaf.x, leaf.y);
      const floor = ground === null ? -Infinity : (ground - leaf.z) * LEVEL;
      if (leaf.lift > floor) continue;
      if (ground === null || floor - leaf.lift > 60) {
        leaf.age = Infinity; // off the map, or blown against a wall
      } else if (this.water[Math.floor(leaf.y) * place.width + Math.floor(leaf.x)]) {
        leaf.age = Infinity;
        this.rings.push(this.sprite(this.effects.ring, {x: leaf.x, y: leaf.y, z: ground, flatBox: true}));
      } else {
        // On the ground it lies flat a while.
        leaf.z = ground;
        leaf.lift = 0;
        leaf.lying = true;
        leaf.flat = 0.55;
        leaf.frame = Math.floor(leaf.age / sheet.pace) % sheet.frames;
        leaf.ends = leaf.age + between(4, 8);
        leaf.box.z0 = leaf.box.z1 = ground;
      }
    }
  }

  // A leaf lets go of a maple, somewhere in the lower part of its crown.
  shed(maple, wait = 0) {
    // Too many about: the one that has lain longest goes, and makes room.
    if (this.leaves.length >= LEAVES) {
      const lying = this.leaves.find(leaf => leaf.lying && leaf.ends > leaf.age + 0.5);
      if (lying) lying.ends = lying.age + 0.5;
      if (!lying || this.leaves.length >= LEAVES + 8) return;
    }
    const {thing, crown} = maple;
    const sheet = this.effects.leaf;
    const [cx, cy, rx, ry] = crown;
    const angle = between(0, TAU), reach = Math.sqrt(Math.random());
    const px = cx + rx * reach * Math.cos(angle), py = cy + ry * reach * Math.abs(Math.sin(angle));
    // Its place on the picture, and how deep in the crown it is: the same
    // spot on the picture can be nearer, and higher, or further, and lower.
    const across = (thing.flipped ? thing.anchor[0] - px : px - thing.anchor[0]) / 256;
    const depth = between(-0.5, 0.7);
    const leaf = this.sprite(sheet, {x: thing.x + across + depth, y: thing.y - across + depth, z: thing.z});
    leaf.lift = thing.anchor[1] - py + 128 * depth;
    leaf.seed = between(0, TAU);
    leaf.age = -wait;
    leaf.loops = true;
    leaf.box.z1 = thing.z + leaf.lift / LEVEL + 1;
    this.leaves.push(leaf);
  }

  // ---- The sea ----

  // Each wave that runs up the sand near the player says "shhh" once.
  wash(dt) {
    const {x, y} = this.ear;
    if (!this.surf || Math.hypot(this.surf.x - x, this.surf.y - y) > 9) {
      // The stretch of shore to listen to: one of the nearest, not always the same.
      const near = this.beach.filter(shore => Math.hypot(shore.x - x, shore.y - y) < 8);
      this.surf = near.length ? near[Math.floor(Math.random() * near.length)] : null;
      this.surfPhase = this.surf ? wavePhase(this.time, this.surf.along) : 0;
    }
    if (!this.surf) {
      // No shore near: the open sea breathes at its own pace.
      this.swell = 0.3 + 0.3 * Math.sin(TAU * this.time / WAVE);
      return;
    }
    const phase = wavePhase(this.time, this.surf.along);
    this.swell = rushAt(phase);
    if (this.surfPhase < 0.07 && phase >= 0.07) {
      const {x: sx, y: sy, z, dx, dy} = this.surf;
      this.say('shhh', sx - dx * 0.25, sy - dy * 0.25, z, {dy: -18, size: 0.75, last: 1.5, drift: [18, -10], turn: between(-0.14, 0)}, 0.9);
      this.surf = null; // the next wave is written somewhere else along the shore
    }
    this.surfPhase = phase;
  }

  // Now and then something small breaks the water: rings, and a splash.
  jump(dt) {
    this.fish -= dt;
    if (this.fish > 0) return;
    this.fish = between(9, 22);
    const place = this.place;
    for (let tries = 0; tries < 12; tries++) {
      const angle = between(0, TAU), far = between(3.5, 9);
      const x = this.ear.x + Math.cos(angle) * far, y = this.ear.y + Math.sin(angle) * far;
      if (!this.open(x, y)) continue;
      const z = place.groundAt(x, y);
      this.rings.push(this.sprite(this.effects.ring, {x, y, z, flatBox: true}));
      const second = this.sprite(this.effects.ring, {x: x + 0.12, y: y + 0.08, z, flatBox: true});
      second.age = -0.35;
      this.rings.push(second);
      this.say('splash', x, y, z, {dy: -46, size: 0.7, last: 0.75, drift: [0, -30]}, 0.8);
      return;
    }
  }

  // Whether a point is on open water: sea, with nothing in front of it on the picture.
  open(x, y) {
    const {width, height} = this.place;
    const tx = Math.floor(x), ty = Math.floor(y);
    for (let j = ty - 1; j <= ty + 3; j++) {
      for (let i = tx - 1; i <= tx + 3; i++) {
        if (i < 0 || j < 0 || i >= width || j >= height || !this.water[j * width + i]) return false;
      }
    }
    return true;
  }

  // ---- The chime ----

  // It rings when the wind picks up, more often the harder it blows.
  ring(dt) {
    for (const chime of this.chimes) {
      chime.next -= dt;
      if (chime.next > 0) continue;
      const blow = this.wind.at(chime.x, chime.y);
      if (blow < 0.22 || Math.hypot(chime.x - this.ear.x, chime.y - this.ear.y) > NEAR) {
        chime.next = 0.6;
        continue;
      }
      // A gust rings it once, twice, three times; then it hangs quiet a while.
      if (!chime.left) chime.left = 1 + Math.floor(Math.random() * 3 * blow + 0.5);
      chime.left--;
      chime.next = chime.left ? between(0.2, 0.55) : between(5, 12) / (0.5 + blow);
      this.say('ting', chime.x, chime.y, chime.z, {
        dx: chime.dx + between(30, 60), dy: -chime.lift - between(10, 40), size: 0.65, last: 0.8, drift: [22, -26], turn: between(-0.2, 0.05)
      }, 0.35 + 0.5 * blow);
    }
  }

  // ---- Sprites and words, as time passes ----

  // Something drawn from a sheet of cells, at a point of the world.
  sprite(sheet, {x, y, z, dx = 0, lift = 0, mirrored = false, flatBox = false}) {
    const [w, h] = sheet.cell;
    return {
      sheet, image: sheet.image, sx: 0, sy: 0, w, h, ax: sheet.anchor[0], ay: sheet.anchor[1],
      x, y, z, dx, lift, mirrored, alpha: 1, age: 0, frame: 0,
      box: {x0: x, y0: y, x1: x, y1: y, z0: z, z1: flatBox ? z : z + h / LEVEL}
    };
  }

  fade(dt) {
    // The smoke, the dust and the rings play their drawings once. A leaf
    // turns over and over until it lands, shown by the middle of each
    // drawing, so that it falls where the game says and not within its cell.
    for (const list of [this.puffs, this.dust, this.rings, this.leaves]) {
      let kept = 0;
      for (const sprite of list) {
        sprite.age += dt;
        const {sheet} = sprite;
        let frame = Math.max(0, Math.floor(sprite.age / sheet.pace));
        if (sprite.loops) {
          if (sprite.age === Infinity || (sprite.lying && sprite.age > sprite.ends)) continue;
          frame = sprite.lying ? sprite.frame : frame % sheet.frames;
          [sprite.ax, sprite.ay] = this.leafMiddles[frame];
          sprite.box.x0 = sprite.box.x1 = sprite.x;
          sprite.box.y0 = sprite.box.y1 = sprite.y;
          if (sprite.lying) sprite.alpha = Math.min(1, (sprite.ends - sprite.age) / 0.5);
        } else if (frame >= sheet.frames) {
          continue;
        }
        sprite.alpha = sprite.age < 0 ? 0 : sprite.loops ? sprite.alpha : 1;
        sprite.sx = frame * sheet.cell[0];
        list[kept++] = sprite;
      }
      list.length = kept;
    }

    let kept = 0;
    for (const word of this.words) {
      word.age += dt;
      if (word.age >= word.last) continue;
      const pop = Math.min(1, word.age / (word.pop || 0.09));
      // It lands a little too large, then settles: a stamp of the brush.
      word.size = word.full * (0.5 + 0.5 * (1 + 2.7 * (pop - 1) ** 3 + 1.7 * (pop - 1) ** 2));
      word.alpha = Math.min(1, (word.last - word.age) / (0.3 * word.last));
      word.dx = word.at[0] + word.drift[0] * word.age;
      word.dy = word.at[1] + word.drift[1] * word.age;
      if (word.quiver) {
        // The bell: the word shakes with the picture, and a little on its own.
        const shiver = word.quiver * this.quake * (this.calm ? 0 : 1);
        word.jolt[0] = 7 * shiver * Math.sin(this.time * 91);
        word.jolt[1] = 5 * shiver * Math.sin(this.time * 77 + 2);
        word.turn = word.lean + 0.03 * shiver * Math.sin(this.time * 59);
      }
      this.words[kept++] = word;
    }
    this.words.length = kept;
  }

  // ---- What the ground tells ----

  // For each tile, how far the nearest water is, in tiles.
  distances() {
    const {width, height} = this.place;
    const wet = [];
    this.water.forEach((water, i) => { if (water) wet.push([i % width, Math.floor(i / width)]); });
    const far = new Float32Array(width * height).fill(40);
    if (!wet.length) return far;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let least = Infinity;
        for (const [wx, wy] of wet) least = Math.min(least, (wx - x) ** 2 + (wy - y) ** 2);
        far[y * width + x] = Math.max(0, Math.sqrt(least) - 1);
      }
    }
    return far;
  }

  // The edges where water meets dry ground of its own height, by their
  // middle: where the waves are heard. (dx, dy) points into the water.
  shores() {
    const place = this.place;
    const found = [];
    for (const tile of place.tiles) {
      if (!tile || !this.grounds[tile.ground]?.shore) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const dry = place.tile(tile.x + dx, tile.y + dy);
        if (!dry || dry.ground === tile.ground || dry.stairs || dry.level !== tile.level) continue;
        const x = tile.x + 0.5 + dx / 2, y = tile.y + 0.5 + dy / 2;
        found.push({x, y, z: tile.level, dx: -dx, dy: -dy, along: dx ? y : x});
      }
    }
    return found;
  }
}

// Smoke is drawn in dots of ink alone, which is right against the sky and
// lost against a roof. So it is given a body: paper under the dots, soft at
// the edge, as a manga leaves smoke white where it crosses something dark.
function bodied(image) {
  const w = image.width, h = image.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  ctx.drawImage(image, 0, 0);
  const picture = ctx.getImageData(0, 0, w, h);
  const data = picture.data;
  let body = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) body[i] = data[i * 4 + 3] / 255;
  // Spread the ink about: twice along the lines, twice down them.
  const REACH = 7;
  const spread = (from, step, count, lines, line) => {
    const to = new Float32Array(from.length);
    for (let n = 0; n < lines; n++) {
      let sum = 0;
      for (let k = -REACH; k < count + REACH; k++) {
        if (k + REACH < count) sum += from[n * line + (k + REACH) * step];
        if (k - REACH - 1 >= 0) sum -= from[n * line + (k - REACH - 1) * step];
        if (k >= 0 && k < count) to[n * line + k * step] = sum / (2 * REACH + 1);
      }
    }
    return to;
  };
  for (let pass = 0; pass < 2; pass++) {
    body = spread(body, 1, w, h, w);
    body = spread(body, w, h, w, 1);
  }
  for (let i = 0; i < w * h; i++) {
    const ink = data[i * 4 + 3] / 255;
    const paper = Math.min(0.9, body[i] * 4.5) * (1 - ink);
    const all = ink + paper;
    if (!all) continue;
    for (let c = 0; c < 3; c++) data[i * 4 + c] = (data[i * 4 + c] * ink + 255 * paper) / all;
    data[i * 4 + 3] = Math.round(all * 255);
  }
  ctx.putImageData(picture, 0, 0);
  return canvas;
}

// The middle of the ink in each cell of a sheet: [[x, y], ...].
function middlesOf(sheet) {
  const [w, h] = sheet.cell;
  const canvas = document.createElement('canvas');
  canvas.width = w * sheet.frames;
  canvas.height = h;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  ctx.drawImage(sheet.image, 0, 0);
  const alpha = ctx.getImageData(0, 0, canvas.width, h).data;
  const middles = [];
  for (let frame = 0; frame < sheet.frames; frame++) {
    let weight = 0, sx = 0, sy = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const a = alpha[(y * canvas.width + frame * w + x) * 4 + 3];
        weight += a;
        sx += a * x;
        sy += a * y;
      }
    }
    middles.push(weight ? [sx / weight, sy / weight] : [w / 2, h / 2]);
  }
  return middles;
}
