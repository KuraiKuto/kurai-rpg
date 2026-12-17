// Everything that draws. The view owns the canvas and the camera, and turns a
// place and its actors into a picture.
//
// The ground does not change, so it is drawn once into square pieces of
// canvas, at the resolution of the screen, and each frame only copies the
// pieces in view. Things and actors are then drawn over it, back to front.
//
// The camera follows the player. Where the place has a lookout, it steps back
// instead, until what the lookout shows fits in the window.
//
// Nobody is lost behind a house: a house or a tree that hides a walker goes
// faint for as long as they are behind it, and a wall of the ground lets them
// show through as a figure of screentone.
//
// When the view is given the life of the place (life.js), the picture moves:
// the sea is drawn afresh under the ground at every frame, what stands bends
// and swings in the wind, the animals and the smoke take their place among
// the things, and the sounds are lettered over it all. Without it, as on the
// editor's desk, the place stands still.
//
// The sea does not stop where the map does. Where water reaches the edge of
// the map it goes on: toward the viewer, as far as the window shows; to the
// sides, where the coast would leave the page, it runs out as a brush runs
// out of ink, in strokes that dry and break up on the paper.
//
// The people of the place are drawn like the player, among the things, and
// they are passed in front of and behind. Only the player makes a house go
// faint or shows through a wall. A curtain someone has taken in (people.js)
// is not drawn, and one being let down is drawn as far as it has come.
//
// When it is also given the hours and a second canvas for the dots, evening
// falls (night.js): the windows that have a -light.png are lit over their
// drawing, the sea turns black with its ripples in white, and the screentone
// of the night is printed over the picture.

import {project, unproject, LEVEL, HALF_W, HALF_H} from './iso.js';
import {paintOrder} from './depth.js';
import {cellOf} from './actor.js';
import {partsOf} from './parts.js';
import {wavePhase, washAt, swellAt, driftAt, afloat} from './sea.js';
import {Night} from './night.js';

// How much of the world art/look.png shows: its size in pixels, and how many
// of its pixels one source pixel of the art takes there (Kurai is 232 px tall
// in it, 320 px in the sheets). A window of any shape shows the same amount.
const LOOK = {width: 1672, height: 941, scale: 0.725};
const BACK = 0.82;    // the camera stands a little further back than in that picture
const FOCUS = 150;    // the camera looks this many source pixels above the feet
const FOLLOW = 9;     // how briskly the camera catches up, per second
const WIDEN = 2.2;    // how briskly it steps back at a lookout, and returns
const MARGIN = 0.05;  // of the window, kept free around what a lookout shows
const STRETCH = 1.3;  // how far the ground may be resized while the camera steps back
const MAX_RATIO = 3;  // device pixels per CSS pixel worth drawing
const PIECE = 512;    // side of a piece of ground, in device pixels
const HIDES = 300;    // a drawing this wide and this tall, in source pixels, can hide a walker
const COARSE = 16;    // source pixels for each cell of the grid that remembers where a drawing is opaque
const FAINT = 0.24;   // how much is left of a drawing while someone walks behind it
const FADE = 7;       // how briskly it goes faint and comes back, per second
const VEIL = 1600;    // milliseconds someone stays faint after last covering the angler: longer than a turn of their job

// The side of a step that shows its riser, by the way the flight climbs.
const RISER = {ne: 'sw', nw: 'se', sw: 'ne', se: 'nw'};

const PAPER = '#fff'; // style.css multiplies the canvas onto the paper colour
const INK = '#111';
const TONE = 8;       // spacing of the screentone dots, in source pixels

const BAND = 18;      // source pixels: the sea is drawn in bands this tall, each moved by the swell
const SEA = [1024, 512]; // source pixels: the sheet of the sea repeats this often, four times the drawing of art/tiles
const STROKE = 84;    // source pixels: how tall a stroke of the brush is where the sea runs out, more or less
const REACH = 640;    // source pixels: how far the longest of them goes beyond the edge of the map
const NOTHING = {width: 0, height: 0}; // the canvas of a piece of ground that has nothing on it
const HEM = 0.085;    // how far the hem of a curtain swings in a gust, as a part of its length
const TAU = 2 * Math.PI;

export class View {
  constructor(canvas, place, art, catalog, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', {alpha: false});
    this.place = place;
    this.art = art;
    this.guides = Boolean(options.guides); // outline every tile
    this.debug = Boolean(options.debug);   // show what is solid
    this.life = options.life || null;      // what moves in the place, if it does
    this.cap = MAX_RATIO;                  // device pixels per CSS pixel, at most
    this.camera = null; // what the centre of the view shows, in source pixels
    this.company = null; // whoever the player is speaking with: the camera then stays close, lookout or not
    this.watch = null;  // [dx, dy] in source pixels while the player is fishing: the camera stays close too, and leans that far toward the float
    this.width = 0;     // CSS pixels
    this.height = 0;
    this.ratio = 0;     // device pixels per CSS pixel
    this.near = 0;      // device pixels per source pixel, when following the player
    this.scale = 0;     // the same, now
    this.steady = true; // false while the camera is stepping back or returning
    this.drawn = '';
    this.inked = 0;     // the scale the pieces of ground were drawn at
    this.pieces = new Map();
    this.textures = new Map();
    this.smaller = new Map();
    this.frames = new Map();
    this.tones = null;
    this.scratch = null; // two small canvases, for a walker seen through a wall
    this.shapes = new Map();
    this.fading = false; // true while a drawing is going faint or coming back
    this.clock = 0;

    // The ground, slab by slab, back to front, with the room each takes on screen.
    this.ground = place.slabs.map(slab => {
      const drop = Math.max(0, ...slab.faces.map(face => face.top - face.bottom)) * LEVEL;
      const ground = catalog.grounds[slab.tile.ground] || {};
      const held = catalog.grounds[slab.tile.wall] || ground;
      return {
        slab,
        hides: slab.hides, // tall enough, and so placed, that a walker can pass behind it
        water: Boolean(ground.shore),
        image: art.get(ground.image) || null,
        wall: art.get(held.face) || null,
        step: art.get(held.step) || null,
        rims: rimsOf(place, slab),
        shores: ground.shore ? shoresOf(place, slab) : [],
        box: {x0: slab.x0, y0: slab.y0, x1: slab.x1, y1: slab.y1, z0: -Infinity, z1: slab.h},
        left: project(slab.x0, slab.y1)[0] - 4,
        right: project(slab.x1, slab.y0)[0] + 4,
        top: project(slab.x0, slab.y0, slab.h)[1] - 4,
        bottom: project(slab.x1, slab.y1, slab.h)[1] + drop + 4,
        paint: (ctx, item) => this.drawSlab(ctx, item)
      };
    });

    // Which tiles are water.
    this.wet = new Uint8Array(place.width * place.height);
    for (const item of this.ground) if (item.water) this.wet[item.slab.tile.y * place.width + item.slab.tile.x] = 1;

    // The sea moves when the place is alive and all its water lies at one
    // height: it is then left out of the pieces of ground, and drawn under
    // them at every frame. Its edges on the shore are kept to draw the waves.
    const water = this.ground.filter(item => item.water);
    this.tide = Boolean(this.life) && water.length > 0 && water.every(item => item.slab.h === water[0].slab.h) && Boolean(water[0].image);
    this.sea = this.tide ? {
      image: water[0].image,
      h: water[0].slab.h,
      left: Math.min(...water.map(item => item.left)), right: Math.max(...water.map(item => item.right)),
      top: Math.min(...water.map(item => item.top)), bottom: Math.max(...water.map(item => item.bottom)),
      shores: water.flatMap(item => item.shores.map(([x0, y0, x1, y1, dx, dy]) => {
        const [ax, ay] = project(x0, y0, item.slab.h), [bx, by] = project(x1, y1, item.slab.h);
        return {
          x0, y0, x1, y1, dx, dy, h: item.slab.h,
          along: x0 === x1 ? (y0 + y1) / 2 : (x0 + x1) / 2, // its place along the shore, for the wave to travel
          left: Math.min(ax, bx) - 80, right: Math.max(ax, bx) + 80, top: Math.min(ay, by) - 50, bottom: Math.max(ay, by) + 50
        };
      }))
    } : null;
    // Where that water reaches the edge of the map, the sea goes on beyond it.
    if (this.sea) {
      const beyond = this.sea.beyond = seaBeyond(place, tile => Boolean(tile && catalog.grounds[tile.ground]?.shore));
      if (beyond) {
        this.sea.left = -Infinity;
        this.sea.right = Infinity;
        if (beyond.ahead.length) this.sea.bottom = Infinity;
      }
    }

    // What stands on it: things, and the slabs of ground tall enough to hide a walker.
    const parts = new Map();
    this.standing = place.things.map(thing => {
      const image = art.get(thing.image);
      const traits = thing.traits || {};
      const [x, y] = project(thing.x, thing.y, thing.z);
      const left = x - (thing.flipped ? image.naturalWidth - thing.anchor[0] : thing.anchor[0]);
      const top = y - thing.anchor[1];
      // What moves in it: cloth and what hangs, lifted off the drawing once.
      if (this.life && !parts.has(image)) parts.set(image, traits.footprint || traits.hangs ? partsOf(image, traits.hangs) : null);
      return {
        thing, image, box: thing.box, left, top, right: left + image.naturalWidth, bottom: top + image.naturalHeight,
        flipped: Boolean(thing.flipped),
        // Large enough to hide a walker: where it is opaque, and how much of it shows now.
        shape: image.naturalWidth >= HIDES && image.naturalHeight >= HIDES ? this.shapeOf(image) : null,
        shown: 1,
        // How it takes the wind: bending from its foot, riding the water, its cloth and its lantern.
        sway: this.life ? traits.sway || 0 : 0,
        floats: Boolean(this.life && traits.floats),
        parts: parts.get(image) || null,
        foot: y,
        seed: (thing.x * 12.9898 + thing.y * 78.233) % TAU,
        paint: (ctx, item) => this.drawThing(ctx, item)
      };
    }).concat(this.ground.filter(item => item.hides));

    // The evening, when the place has its hours and a canvas for the dots.
    this.night = options.hours && options.tone ? new Night(this, options.tone, options.hours, catalog) : null;
    this.pale = new Map(); // drawings in white, for what is drawn on black water
    this.veils = new Map(); // someone standing in front of the angler → how much of them shows
  }

  // Match the canvas to the window. Returns true when something changed.
  fit() {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, this.cap);
    if (width === this.width && height === this.height && ratio === this.ratio) return false;
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.canvas.width = Math.max(1, Math.round(width * ratio));
    this.canvas.height = Math.max(1, Math.round(height * ratio));
    // The drawings are never enlarged: at most one pixel of the screen for
    // each of theirs. A screen too sharp or too large for that shows more of
    // the place instead.
    const zoom = LOOK.scale * BACK * Math.sqrt(width * height / (LOOK.width * LOOK.height));
    this.near = Math.min(1, zoom * ratio);
    this.scale = 0; // the next look() goes straight to its view
    this.drawn = '';
    return true;
  }

  // Draw the ground again from now on, at the scale of the moment.
  ink() {
    for (const piece of this.pieces.values()) piece.canvas.width = 0;
    this.pieces.clear();
    this.textures.clear();
    this.inked = this.scale;
    this.tones = {light: this.makeTone(0.95), shade: this.makeTone(1.5), figure: this.makeTone(2.2)};
  }

  // Where the world's origin lands on the canvas, in whole device pixels, so
  // that scrolling never resamples the ink.
  get origin() {
    const shake = this.life?.shake;
    return [
      Math.round(this.canvas.width / 2 - this.camera.x * this.scale + (shake ? shake.x * this.ratio : 0)),
      Math.round(this.canvas.height / 2 - this.camera.y * this.scale + (shake ? shake.y * this.ratio : 0))
    ];
  }

  // The width of a line of the ground, in source pixels: never thinner than
  // most of a pixel of the screen, so that the lie of the land still reads
  // from far away.
  pen(width) {
    return Math.max(width, 0.8 / this.inked);
  }

  // A source coordinate moved onto the nearest device pixel.
  snap(value) {
    return Math.round(value * this.scale) / this.scale;
  }

  // Where a point of the picture, in source pixels, is in the window, in CSS pixels.
  toWindow(x, y) {
    const [ox, oy] = this.origin;
    return [(x * this.scale + ox) / this.ratio, (y * this.scale + oy) / this.ratio];
  }

  // The point of the world, at height z, under a point of the window.
  worldAt(cssX, cssY, z = 0) {
    const [ox, oy] = this.origin;
    return unproject((cssX * this.ratio - ox) / this.scale, (cssY * this.ratio - oy) / this.scale, z);
  }

  // What the camera should show for this actor: a point of the picture, in
  // source pixels, and a scale. On a lookout, that is everything the lookout
  // shows, the actor included.
  aim(actor) {
    const [x, y] = project(actor.x, actor.y, actor.z);
    // Two people speaking are looked at from close by, wherever they stand;
    // and so is someone fishing, with the float in the picture.
    const lookout = this.company || this.watch ? null : this.place.lookoutAt(actor.x, actor.y);
    const [leanX, leanY] = this.watch || [0, 0];
    if (!lookout) return {x: x + leanX, y: y - FOCUS + leanY, scale: this.near};
    const frame = this.frameOf(lookout);
    const {anchor} = actor.look;
    const [cell] = cellOf(actor.look);
    const left = Math.min(frame.left, x - cell / 2), right = Math.max(frame.right, x + cell / 2);
    const top = Math.min(frame.top, y - anchor[1]), bottom = Math.max(frame.bottom, y);
    const room = 1 - 2 * MARGIN;
    const fits = Math.min(this.canvas.width * room / (right - left), this.canvas.height * room / (bottom - top));
    return {x: (left + right) / 2, y: (top + bottom) / 2, scale: Math.min(this.near, fits)};
  }

  // The part of the picture a lookout shows: everything, or the tiles of a
  // rectangle [x0, y0, x1, y1] and what stands on them.
  frameOf(lookout) {
    let frame = this.frames.get(lookout);
    if (frame) return frame;
    const [x0, y0, x1, y1] = Array.isArray(lookout.shows) ? lookout.shows : [-Infinity, -Infinity, Infinity, Infinity];
    frame = {left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity};
    for (const {box, left, top, right, bottom} of this.ground.concat(this.standing)) {
      if (box.x1 <= x0 || box.x0 >= x1 || box.y1 <= y0 || box.y0 >= y1) continue;
      frame.left = Math.min(frame.left, left);
      frame.top = Math.min(frame.top, top);
      frame.right = Math.max(frame.right, right);
      frame.bottom = Math.max(frame.bottom, bottom);
    }
    this.frames.set(lookout, frame);
    return frame;
  }

  // Move the camera toward what it should show. Following the player is
  // brisk; stepping back at a lookout, and coming back, takes its time.
  look(actor, dt) {
    const target = this.aim(actor);
    if (!this.camera || !this.scale) {
      this.camera = {x: target.x, y: target.y};
      this.scale = target.scale;
      this.steady = true;
      return;
    }
    const pace = this.steady && target.scale === this.scale ? FOLLOW : WIDEN;
    const ease = 1 - Math.exp(-pace * dt);
    this.camera.x += (target.x - this.camera.x) * ease;
    this.camera.y += (target.y - this.camera.y) * ease;
    this.scale *= (target.scale / this.scale) ** ease;
    // Close enough that no pixel would move: stop, so the view can rest.
    const here = Math.abs(target.x - this.camera.x) * this.scale < 0.25 && Math.abs(target.y - this.camera.y) * this.scale < 0.25;
    if (here) {
      this.camera.x = target.x;
      this.camera.y = target.y;
    }
    this.steady = Math.abs(target.scale / this.scale - 1) < 0.002;
    if (this.steady) this.scale = target.scale;
  }

  // Draw a frame, unless it would be the same as the last one. A place that
  // is alive never gives the same frame twice. "actors" are led by the
  // player; "people" live in the place, and "props" is what their jobs have
  // left standing where nobody is working: a counter.
  draw(actors, people = [], props = []) {
    const now = performance.now();
    const elapsed = Math.min(0.05, (now - this.clock) / 1000);
    this.clock = now;
    const life = this.life;
    const [ox, oy] = this.origin;
    const walkers = actors.concat(people).map((actor, n) => {
      const {radius} = actor.look;
      const pose = actor.pose();
      // A pose may have a cell and a ground point of its own: the angler's
      // is wider than the walker's, for the rod and the line.
      const anchor = pose.anchor || actor.look.anchor;
      const [wide, tall] = pose.size || cellOf(actor.look);
      const [x, y] = project(actor.x, actor.y, actor.z).map(value => this.snap(value));
      // A villager at work may be turned over: room is kept on both sides.
      const reach = Math.max(anchor[0], wide - anchor[0]);
      return {
        actor, pose, x, y,
        led: n < actors.length, // the player: followed by the camera, never lost behind a house
        box: {x0: actor.x, y0: actor.y, x1: actor.x, y1: actor.y, z0: actor.ground, z1: actor.ground + actor.look.anchor[1] / LEVEL},
        left: x - reach, top: y - anchor[1], right: x + reach, bottom: Math.max(y - anchor[1] + tall, y + radius * HALF_W),
        paint: (ctx, item) => this.drawActor(ctx, item)
      };
    });
    const leads = walkers.filter(walker => walker.led);
    const state = [ox, oy, this.scale, props.length, ...walkers.flatMap(({pose, x, y}) => [pose.image, pose.cell, pose.mirrored, pose.alpha, x, y])].join();
    if (!life && state === this.drawn && !this.fading) return false;
    this.drawn = state;

    const ctx = this.ctx;
    const {width, height} = this.canvas;
    const night = this.night;
    if (night) night.update(elapsed);

    // The ground: copy the pieces in view, drawing those not seen before.
    // While the camera steps back, the pieces at hand are resized rather than
    // drawn again for every frame; they are inked afresh once it rests.
    let resize = this.scale / this.inked;
    if (this.steady ? resize !== 1 : resize > STRETCH || resize < 1 / STRETCH) {
      this.ink();
      resize = 1;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (resize !== 1) {
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, width, height);
    }
    const left = -ox / this.scale, top = -oy / this.scale;
    const right = left + width / this.scale, bottom = top + height / this.scale;
    ctx.setTransform(resize, 0, 0, resize, ox, oy);
    if (this.tide) this.drawSea(ctx, ox, oy, resize);
    const across = width / resize, down = height / resize;
    for (let j = Math.floor(-oy / resize / PIECE); j * PIECE + oy / resize < down; j++) {
      for (let i = Math.floor(-ox / resize / PIECE); i * PIECE + ox / resize < across; i++) {
        const piece = this.piece(i, j);
        piece.used = now;
        if (!piece.empty) ctx.drawImage(piece.canvas, i * PIECE, j * PIECE);
      }
    }
    this.forget((Math.ceil(across / PIECE) + 2) * (Math.ceil(down / PIECE) + 2));

    // Everything standing in view, back to front, and among it what the
    // life of the place adds: the animals, the smoke, the leaves.
    ctx.setTransform(this.scale, 0, 0, this.scale, ox, oy);
    ctx.imageSmoothingQuality = 'high';
    if (this.tide) this.drawShore(ctx, left, top, right, bottom);
    const inView = this.standing.filter(item => item.left < right && item.right > left && item.top < bottom && item.bottom > top && !item.thing?.gone);
    for (const sprite of life ? props.concat(life.sprites) : props) {
      if (this.locate(sprite) && sprite.left < right && sprite.right > left && sprite.top < bottom && sprite.bottom > top) inView.push(sprite);
    }
    const order = paintOrder(inView.concat(walkers.filter(walker => walker.led ||
      (walker.left < right && walker.right > left && walker.top < bottom && walker.bottom > top))));
    // What is drawn after a walker and over them goes faint, little by little.
    const hiding = new Set();
    for (const walker of leads) {
      for (const item of order.slice(order.indexOf(walker) + 1)) {
        if (item.shape && this.hidden(walker, item)) hiding.add(item);
      }
    }
    this.fading = false;
    for (const item of inView) {
      const target = hiding.has(item) ? FAINT : 1;
      if (!item.shape || item.shown === target) continue;
      item.shown += (target - item.shown) * (1 - Math.exp(-FADE * elapsed));
      if (Math.abs(target - item.shown) < 0.01) item.shown = target;
      else this.fading = true;
    }
    // And so does someone standing in front of the player while a line is
    // out: the angler stays where they are, and must see the float.
    for (const walker of walkers) {
      if (walker.led) continue;
      const after = order.indexOf(walker);
      const angler = leads.find(lead => lead.actor.stance && order.indexOf(lead) < after);
      const veil = this.veils.get(walker.actor) || {shown: 1, until: 0};
      // Someone at work covers them at one moment of the job and not at the
      // next: they stay faint from one to the other.
      if (after >= 0 && angler && this.veiled(walker, angler)) veil.until = now + VEIL;
      const target = angler && now < veil.until ? FAINT : 1;
      if (veil.shown !== target) {
        veil.shown += (target - veil.shown) * (1 - Math.exp(-FADE * elapsed));
        if (Math.abs(target - veil.shown) < 0.01) veil.shown = target;
        else this.fading = true;
      }
      if (veil.shown === 1 && target === 1) this.veils.delete(walker.actor);
      else this.veils.set(walker.actor, veil);
      if (veil.shown < 1) walker.pose.alpha = (walker.pose.alpha ?? 1) * veil.shown;
    }
    for (const item of order) item.paint(ctx, item);
    for (const walker of leads) this.drawThrough(ctx, walker, order.slice(order.indexOf(walker) + 1), ox, oy);
    if (this.debug) this.drawDebug(ctx, actors);
    if (life) this.drawWords(ctx, life.words, left, top, right, bottom);
    if (night) night.draw(order, ox, oy, life ? life.words : []);
    return true;
  }

  // What the game believes, over what it shows: sides that cannot be crossed,
  // solid shapes, and the circle of each actor.
  drawDebug(ctx, actors) {
    const place = this.place;
    const ring = (x, y, r, z) => {
      const [sx, sy] = project(x, y, z);
      ctx.moveTo(sx + r * HALF_W * Math.SQRT2, sy);
      ctx.ellipse(sx, sy, r * HALF_W * Math.SQRT2, r * HALF_H * Math.SQRT2, 0, 0, 2 * Math.PI);
    };
    const line = (x0, y0, x1, y1, z) => {
      ctx.moveTo(...project(x0, y0, z));
      ctx.lineTo(...project(x1, y1, z));
    };
    ctx.beginPath();
    for (let y = 0; y < place.height; y++) {
      for (let x = 0; x < place.width; x++) {
        const tile = place.tile(x, y);
        if (!tile || !tile.walk) continue;
        const z = tile.level;
        if (!place.canCross(x, y, 'se')) line(x + 1, y, x + 1, y + 1, z);
        if (!place.canCross(x, y, 'sw')) line(x, y + 1, x + 1, y + 1, z);
        if (!place.canCross(x, y, 'nw')) line(x, y, x, y + 1, z);
        if (!place.canCross(x, y, 'ne')) line(x, y, x + 1, y, z);
      }
    }
    for (const solid of place.solids) {
      const z = place.groundAt(solid.x ?? solid.x0, solid.y ?? solid.y0) ?? 0;
      if (solid.r !== undefined) {
        ring(solid.x, solid.y, solid.r, z);
      } else {
        line(solid.x0, solid.y0, solid.x1, solid.y0, z);
        line(solid.x1, solid.y0, solid.x1, solid.y1, z);
        line(solid.x1, solid.y1, solid.x0, solid.y1, z);
        line(solid.x0, solid.y1, solid.x0, solid.y0, z);
      }
    }
    for (const actor of actors) ring(actor.x, actor.y, actor.look.radius, actor.z);
    ctx.strokeStyle = '#0aa';
    ctx.lineWidth = 4;
    ctx.stroke();
    if (!this.life) return;
    // And what moves: the cloth and the hanging parts lifted off the
    // drawings, each hanging part with its pivot, and the points the catalog
    // gives a chimney, a chime, a bell.
    ctx.beginPath();
    for (const item of this.standing) {
      if (!item.parts) continue;
      const across = x => item.flipped ? item.right - x : item.left + x;
      for (const part of [...item.parts.cloth, ...item.parts.hangs]) {
        ctx.rect(Math.min(across(part.x), across(part.x + part.w)), item.top + part.y, part.w, part.h);
        if (!part.pivot) continue;
        ctx.moveTo(across(part.pivot[0]) + 7, item.top + part.pivot[1]);
        ctx.arc(across(part.pivot[0]), item.top + part.pivot[1], 7, 0, TAU);
      }
    }
    for (const mark of this.life.marks) {
      const [x, y] = project(mark.x, mark.y, mark.z);
      const px = x + mark.dx, py = y - mark.lift;
      ctx.moveTo(px - 14, py);
      ctx.lineTo(px + 14, py);
      ctx.moveTo(px, py - 14);
      ctx.lineTo(px, py + 14);
    }
    ctx.strokeStyle = '#e0407b';
    ctx.lineWidth = 3;
    ctx.stroke();
    if (!this.night) return;
    // And the pools the lamps throw on the ground, lit or not.
    ctx.beginPath();
    for (const pool of this.night.pools) {
      const rx = pool.r * Math.SQRT2 * HALF_W;
      ctx.moveTo(pool.px + rx, pool.py);
      ctx.ellipse(pool.px, pool.py, rx, rx / 2, 0, 0, TAU);
      ctx.moveTo(pool.px + 9, pool.py);
      ctx.arc(pool.px, pool.py, 9, 0, TAU);
    }
    ctx.strokeStyle = '#f08020';
    ctx.stroke();
  }

  // ---- The ground ----

  piece(i, j) {
    const key = i + ',' + j;
    let piece = this.pieces.get(key);
    if (piece) return piece;
    const left = i * PIECE / this.inked, top = j * PIECE / this.inked;
    const right = left + PIECE / this.inked, bottom = top + PIECE / this.inked;
    const here = this.ground.filter(item => item.left < right && item.right > left && item.top < bottom && item.bottom > top);
    // Out at sea, beyond anything of the place, there is nothing but water.
    if (!here.length && this.allSea(left, top, right, bottom)) {
      piece = {canvas: NOTHING, used: 0, empty: true};
      this.pieces.set(key, piece);
      return piece;
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PIECE;
    // Where the sea moves, a piece is open over the water, to let it show.
    const ctx = canvas.getContext('2d', {alpha: this.tide});
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, PIECE, PIECE);
    ctx.setTransform(this.inked, 0, 0, this.inked, -i * PIECE, -j * PIECE);
    let dry = false, wet = 0;
    for (const item of here) {
      if (this.tide && item.water) {
        wet += this.openSlab(ctx, item, left, top, right, bottom);
      } else {
        this.drawSlab(ctx, item);
        dry = true;
      }
    }
    if (this.sea?.beyond) wet += this.openSea(ctx, i, j, left, top, right, bottom);
    // A piece that is nothing but open water is not worth copying.
    piece = {canvas, used: 0, empty: !dry && wet > 0 && this.allOpen(ctx)};
    if (piece.empty) canvas.width = canvas.height = 0;
    this.pieces.set(key, piece);
    return piece;
  }

  // Cut a tile of water out of a piece of ground. The cut is a hair wider
  // than the tile, so that two tiles side by side leave no thread of paper
  // between them. Returns 1 when the tile reaches into the piece.
  openSlab(ctx, {slab}, left, top, right, bottom) {
    const h = slab.h;
    const grow = 0.75 / this.inked;
    const [ax, ay] = project(slab.x0, slab.y0, h), [bx, by] = project(slab.x1, slab.y0, h);
    const [cx, cy] = project(slab.x1, slab.y1, h), [dx, dy] = project(slab.x0, slab.y1, h);
    ctx.beginPath();
    ctx.moveTo(ax, ay - grow);
    ctx.lineTo(bx + 2 * grow, by);
    ctx.lineTo(cx, cy + grow);
    ctx.lineTo(dx - 2 * grow, dy);
    ctx.closePath();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = INK; // any solid colour: it is the shape that is taken away
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    return dx < right && bx > left && ay < bottom && cy > top ? 1 : 0;
  }

  // Whether a stretch of the picture, in source pixels, lies wholly in the
  // sea that goes on beyond the map toward the viewer.
  allSea(left, top, right, bottom) {
    const beyond = this.sea?.beyond;
    if (!beyond) return false;
    const corners = [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => unproject(x, y, this.sea.h));
    return beyond.ahead.some(({x0, y0, x1, y1}) => corners.every(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1));
  }

  // Open a piece of ground over the sea beyond the map: all of it where the
  // sea goes on, and where it runs out, the shape of each stroke of the
  // brush. Returns 1 when any of that reaches into the piece.
  //
  // A stroke goes level across the picture, as the waves do, from the edge
  // of the map outward. It is made of a few bristles side by side. Each one
  // is full for a part of its way, then thins to nothing, sooner or later
  // than its neighbours, so that paper shows between them; and where it
  // has given out, the brush still skips once or twice. Where each stroke
  // lies depends only on the place, so the edge of the sea never moves.
  openSea(ctx, i, j, left, top, right, bottom) {
    const {beyond, h} = this.sea;
    const k = this.inked;
    const hair = 1 / k; // source pixels: what is opened overlaps the water of the map by this much
    const lift = -h * LEVEL;
    // The part of the world the piece shows, and a little more.
    const corners = [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => unproject(x, y, h));
    const wx0 = Math.min(...corners.map(c => c[0])) - 2, wx1 = Math.max(...corners.map(c => c[0])) + 2;
    const wy0 = Math.min(...corners.map(c => c[1])) - 2, wy1 = Math.max(...corners.map(c => c[1])) + 2;
    const within = (x0, y0, x1, y1) => {
      const ax = Math.max(x0, wx0), ay = Math.max(y0, wy0), bx = Math.min(x1, wx1), by = Math.min(y1, wy1);
      return ax < bx && ay < by ? [project(ax, ay, h), project(bx, ay, h), project(bx, by, h), project(ax, by, h)] : null;
    };
    const mask = this.wash ||= document.createElement('canvas');
    if (mask.width !== PIECE) mask.width = mask.height = PIECE;
    const pen = mask.getContext('2d');
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, PIECE, PIECE);
    pen.setTransform(k, 0, 0, k, -i * PIECE, -j * PIECE);
    pen.fillStyle = INK; // any solid colour: it is the shape that is taken away
    let any = 0;
    const marks = []; // the dry of each stroke, as a line of the pen: [from, to, row]
    const trace = points => {
      pen.moveTo(...points[0]);
      for (const point of points.slice(1)) pen.lineTo(...point);
      pen.closePath();
    };

    // Toward the viewer, the sea goes on.
    pen.beginPath();
    const tiles = hair / HALF_W;
    for (const {x0, y0, x1, y1} of beyond.ahead) {
      const shape = within(x0 - tiles, y0 - tiles, x1, y1);
      if (!shape) continue;
      trace(shape);
      any = 1;
    }
    pen.fill();

    // To the sides, it runs out.
    beyond.aside.forEach((side, index) => {
      const way = side.along === 'x' ? 1 : -1; // on the picture, the strokes go right from the edge y = 0, left from the edge x = 0
      const first = HALF_H * side.from + lift;  // the row of the picture where this stretch of the edge begins
      const last = HALF_H * side.to + lift;
      const edge = y => way * 2 * (y - lift);   // where the edge of the map is on a row of the picture
      if (bottom <= first || top >= last) return;
      const far = REACH * 1.6;
      if (way > 0 ? edge(bottom) + far < left || edge(top) > right : edge(bottom) - far > right || edge(top) < left) return;
      pen.save();
      // Only beyond the edge, and beside the water of the map.
      const room = side.along === 'x' ? within(side.from, -Infinity, side.to, tiles) : within(-Infinity, side.from, tiles, side.to);
      if (!room) return pen.restore();
      pen.beginPath();
      trace(room);
      pen.clip();
      pen.beginPath();
      pen.rect(left - 1, Math.max(top, first), right - left + 2, bottom - Math.max(top, first));
      pen.clip();
      const seed = 7.3 + index * 19.1;
      const start = n => STROKE * (n + 0.6 * (noise(n, 1, seed) - 0.5));
      const thin = Math.max(2.2, 1 / k); // the least a streak is tall, to stay a line on the screen
      const inked = [], bare = [];       // what the brush leaves, and the paper that shows through it
      for (let n = Math.floor(Math.max(top, first) / STROKE) - 1; start(n) < Math.min(bottom, last); n++) {
        const y0 = start(n), y1 = start(n + 1);
        if (y1 <= top) continue;
        // How far this stroke goes: its own length, and that of the stretch
        // of shore it belongs to, which changes slowly from stroke to stroke.
        const slow = n / 5, whole = Math.floor(slow), part = slow - whole;
        const swell = noise(whole, 5, seed) + (noise(whole + 1, 5, seed) - noise(whole, 5, seed)) * part * part * (3 - 2 * part);
        const long = Math.max(2.5 * (y1 - y0) + 90, REACH * (0.3 + 0.7 * noise(n, 2, seed)) * (0.5 + 0.9 * swell));
        const count = 6 + Math.floor(5 * noise(n, 3, seed));
        const shares = Array.from({length: count}, (unused, b) => 0.5 + noise(n * 31 + b, 4, seed));
        const total = shares.reduce((sum, share) => sum + share, 0);
        const longest = Math.floor(count * noise(n, 6, seed));
        let a = y0;
        for (let b = 0; b < count; b++) {
          const chance = c => noise(n * 31 + b, c, seed);
          const z = b === count - 1 ? y1 : a + (y1 - y0) * shares[b] / total;
          const tall = z - a, middle = edge((a + z) / 2);
          const at = far => middle + way * far;
          // A bristle is full as far as "full"; then it is a streak, thinner
          // and thinner, as far as "end".
          const end = long * (b === longest ? 1 : 0.35 + 0.6 * chance(7));
          const full = Math.max(2 * tall + 8, end * (0.12 + 0.5 * chance(8)));
          const out = Math.max(full + 40, end);
          const neck = Math.min(out - full, 16 + 30 * chance(12));
          const row = a + tall * (0.3 + 0.4 * chance(9));
          const streak = Math.max(thin, tall * (0.25 + 0.35 * chance(13)));
          inked.push([
            [edge(a) - way * hair, a], [at(full), a], [at(full + neck), row - streak / 2], [at(out), row - thin / 2],
            [at(out), row + thin / 2], [at(full + neck), row + streak / 2], [at(full), z], [edge(z) - way * hair, z]
          ]);
          // The streak breaks, where the bristle left the paper for a moment.
          const breaks = [];
          for (let c = 0; c < 1 + Math.floor(2.5 * chance(10)); c++) {
            const from = full + neck + (out - full - neck) * (0.15 + 0.8 * noise(n * 31 + b, 20 + c, seed));
            const gap = 5 + 16 * noise(n * 31 + b, 23 + c, seed);
            bare.push([[at(from), a], [at(from + gap), a], [at(from + gap * 0.6), z], [at(from - gap * 0.4), z]]);
            breaks.push([from, from + gap]);
          }
          // By day the water is paper, and a stroke shows only where it is
          // dry: two streaks in five are drawn, as a line of the pen.
          const drawn = row >= first && row < last && chance(18) < 0.4;
          if (drawn) {
            let from = full + neck * 0.6;
            for (const [gap, on] of breaks.sort((p, q) => p[0] - q[0])) {
              if (gap > from) marks.push([at(from), at(gap), row]);
              from = Math.max(from, on);
            }
            if (out > from) marks.push([at(from), at(out), row]);
          }
          // And paper shows in the full of the stroke before it parts: a hair
          // of white along the bristle, opening toward its end.
          if (b && chance(15) < 0.7) {
            const from = full * (0.2 + 0.5 * chance(16)), wide = 1.2 + 2 * chance(17);
            bare.push([[at(from), a], [at(full + 2), a - wide / 2], [at(full + 2), a + wide / 2]]);
          }
          // Where the bristle has given out, it skips: a dash or two, further on.
          let from = out;
          for (let c = 0; c < Math.floor(3 * chance(10)); c++) {
            from += 12 + 50 * noise(n * 31 + b, 26 + c, seed);
            const dash = 14 + 60 * noise(n * 31 + b, 29 + c, seed);
            inked.push([[at(from), row], [at(from + dash * 0.4), row - thin / 2], [at(from + dash), row], [at(from + dash * 0.4), row + thin / 2]]);
            if (drawn) marks.push([at(from), at(from + dash), row]);
            from += dash;
          }
          a = z;
        }
      }
      pen.beginPath();
      inked.forEach(trace);
      pen.fill();
      pen.globalCompositeOperation = 'destination-out';
      pen.beginPath();
      bare.forEach(trace);
      pen.fill();
      pen.restore();
      any = 1;
    });

    if (any) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(mask, 0, 0);
      ctx.restore();
    }
    if (marks.length) {
      ctx.beginPath();
      for (const [from, to, row] of marks) {
        ctx.moveTo(from, row);
        ctx.lineTo(to, row);
      }
      ctx.strokeStyle = INK;
      // As fine as the ripples, and like them fainter from far away.
      ctx.lineWidth = Math.max(1.2, 0.4 / k);
      ctx.lineCap = 'butt';
      ctx.stroke();
    }
    return any;
  }

  // Whether nothing at all is left of a piece: looked at on a coarse grid.
  allOpen(ctx) {
    const pixels = ctx.getImageData(0, 0, PIECE, PIECE).data;
    for (let y = 0; y < PIECE; y += 8) {
      for (let x = 0; x < PIECE; x += 8) {
        if (pixels[(y * PIECE + x) * 4 + 3]) return false;
      }
    }
    return pixels[(PIECE * PIECE - 1) * 4 + 3] === 0;
  }

  // ---- The sea ----

  // The water, under the ground: the drawing of art/tiles/sea.png, drifting
  // with the wind and moved sideways by the swell, one band of the screen
  // after the other. On the picture the drawing repeats every 512 × 256
  // source pixels, so it is drawn once on a sheet a little wider than the
  // screen, and each band is a strip of that sheet copied at its place.
  // Only the part of the screen the sea can be seen in is covered.
  drawSea(ctx, ox, oy, resize) {
    const sea = this.sea;
    const k = this.inked; // the sheet, like the pieces of ground, is in pixels at this scale
    const x0 = Math.max(Math.floor(sea.left * k), Math.floor(-ox / resize));
    const x1 = Math.min(Math.ceil(sea.right * k), Math.ceil((this.canvas.width - ox) / resize));
    const top = Math.max(Math.floor(sea.top * k), Math.floor(-oy / resize));
    const bottom = Math.min(Math.ceil(sea.bottom * k), Math.ceil((this.canvas.height - oy) / resize));
    if (x0 >= x1 || top >= bottom) return;
    const sheet = this.seaSheet();
    const time = this.life.time;
    const strength = this.life.wind.at((this.camera.x / HALF_W + this.camera.y / HALF_H) / 2, (this.camera.y / HALF_H - this.camera.x / HALF_W) / 2);
    const drift = driftAt(time);
    const band = sheet.band;
    const lift = Math.round(sea.h * LEVEL * k);
    const mod = (n, m) => ((n % m) + m) % m;
    // The bands keep their place in the world, whatever the camera does.
    for (let y = Math.floor(top / band) * band; y < bottom; y += band) {
      const shift = Math.round((drift + swellAt(time, (y + band / 2) / k, strength)) * k);
      ctx.drawImage(sheet.canvas, mod(x0 - shift, sheet.width), mod(y + lift, sheet.height), x1 - x0, band, x0, y, x1 - x0, band);
    }
    // At dusk the water is turned over, dot by dot: black where it was
    // paper, and its ripples white. The dots do not ride the swell; they are
    // those of the land, printed on the page.
    if (this.night && this.night.hours.sea > 0) {
      ctx.globalCompositeOperation = 'difference';
      ctx.fillStyle = this.night.inversion(ctx, k);
      ctx.fillRect(x0, top, x1 - x0, bottom - top);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // The sheet the sea is copied from: paper and ripples, one repeat of the
  // drawing wider than the widest view and one taller than a band.
  //
  // At night the water is black and its waves are white lines, as
  // art/look-night.png has them: long, few, and drawn with a full brush. The
  // fine ripples of the day would be lost on black, so as the dark comes they
  // thin out and these waves swell in their place. They are drawn here in
  // ink like the ripples; drawSea turns the whole sheet over.
  seaSheet() {
    const k = this.inked;
    const across = Math.ceil(this.canvas.width * STRETCH) + 2;
    const swell = this.night ? Math.round(16 * Math.max(0, Math.min(1, (this.night.hours.sea - 0.35) / 0.65))) / 16 : 0;
    let sheet = this.seaMade;
    if (sheet && sheet.inked === k && sheet.across >= across && sheet.swell === swell) return sheet;
    const [wide, tall] = SEA;
    const width = Math.max(8, Math.round(wide * k)), height = Math.max(4, Math.round(tall * k));
    const band = Math.min(height, Math.max(3, Math.round(BAND * k)));
    // One repeat, at the scale of the ground.
    const tile = document.createElement('canvas');
    tile.width = width;
    tile.height = height;
    const pen = tile.getContext('2d', {alpha: false});
    pen.fillStyle = PAPER;
    pen.fillRect(0, 0, width, height);
    pen.setTransform(width / wide, 0, 0, height / tall, 0, 0);
    if (swell < 1) {
      pen.globalAlpha = 1 - swell;
      pen.fillStyle = this.fill(this.sea.image, 0.5, -0.25, -0.5, -0.25, 0, 0);
      pen.fillRect(0, 0, wide, tall);
      pen.globalAlpha = 1;
    }
    if (swell > 0) {
      pen.fillStyle = INK;
      pen.beginPath();
      for (const wave of WAVES) {
        // Each wave is a stroke that swells in its middle and tapers to
        // nothing; it is drawn again on every side, so the sheet repeats.
        for (const [dx, dy] of [[0, 0], [wide, 0], [-wide, 0], [0, tall], [0, -tall]]) {
          for (const side of [1, -1]) {
            for (let n = 0; n <= 24; n++) {
              const t = side > 0 ? n / 24 : 1 - n / 24;
              const x = wave.x + dx + wave.long * t;
              const y = wave.y + dy + wave.high * Math.sin(TAU * wave.turns * t + wave.phase) + wave.slope * wave.long * t;
              const half = 0.5 * swell * wave.body * Math.sin(Math.PI * t) ** 0.7;
              if (n || side < 0) pen.lineTo(x, y + side * half);
              else pen.moveTo(x, y + half);
            }
          }
          pen.closePath();
        }
      }
      pen.fill();
    }
    // Then as many as the sheet needs.
    const canvas = sheet?.canvas || document.createElement('canvas');
    if (canvas.width !== across + width || canvas.height !== height + band) {
      canvas.width = across + width;
      canvas.height = height + band;
    }
    const ctx = canvas.getContext('2d', {alpha: false});
    ctx.fillStyle = ctx.createPattern(tile, 'repeat');
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    tile.width = 0;
    sheet = this.seaMade = {canvas, inked: k, across, width, height, band, swell};
    return sheet;
  }

  // The waves on the shore: where water meets ground of its own height, two
  // broken lines of foam that run up the sand and draw back.
  drawShore(ctx, left, top, right, bottom) {
    const time = this.life.time;
    ctx.beginPath();
    for (const shore of this.sea.shores) {
      if (shore.left >= right || shore.right <= left || shore.top >= bottom || shore.bottom <= top) continue;
      const {x0, y0, x1, y1, dx, dy, h} = shore;
      const phase = wavePhase(time, shore.along);
      const reach = washAt(phase);
      // The edge of the water, whole; then what the wave before left behind.
      for (const [off, from, to] of [[reach, 0, 1], [reach + 0.13, 0.1, 0.52], [reach + 0.15, 0.6, 0.92]]) {
        for (let n = 0; n <= 10; n++) {
          const t = from + (to - from) * n / 10;
          const along = x0 + y0 + (x1 - x0 + y1 - y0) * t;
          const wave = off + 0.035 * Math.sin(along * 9 + (off - reach) * 40 + time * 0.9);
          const point = project(x0 + (x1 - x0) * t + dx * wave, y0 + (y1 - y0) * t + dy * wave, h);
          if (n) ctx.lineTo(point[0], point[1]);
          else ctx.moveTo(point[0], point[1]);
        }
      }
    }
    // Ink on the sand, and on water that has gone black, white: the line
    // takes the opposite of what it crosses.
    const dusk = this.night && this.night.hours.sea > 0;
    if (dusk) ctx.globalCompositeOperation = 'difference';
    ctx.strokeStyle = dusk ? '#fff' : INK;
    ctx.lineWidth = Math.max(1.6, 0.8 / this.scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  // Keep no more pieces than the screen and a margin around it need.
  forget(limit) {
    if (this.pieces.size <= limit) return;
    const oldest = [...this.pieces].sort((a, b) => a[1].used - b[1].used).slice(0, this.pieces.size - limit);
    for (const [key, piece] of oldest) {
      piece.canvas.width = 0;
      this.pieces.delete(key);
    }
  }

  drawSlab(ctx, item) {
    const {slab, image, rims} = item;
    const h = slab.h;
    ctx.beginPath();
    ctx.moveTo(...project(slab.x0, slab.y0, h));
    ctx.lineTo(...project(slab.x1, slab.y0, h));
    ctx.lineTo(...project(slab.x1, slab.y1, h));
    ctx.lineTo(...project(slab.x0, slab.y1, h));
    ctx.closePath();
    ctx.fillStyle = PAPER;
    ctx.fill();
    if (image) {
      ctx.fillStyle = this.texture(image, h);
      ctx.fill();
    }
    if (!image || this.guides) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (rims.length) {
      ctx.beginPath();
      for (const [x0, y0, x1, y1] of rims) {
        ctx.moveTo(...project(x0, y0, h));
        ctx.lineTo(...project(x1, y1, h));
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = this.pen(2.5);
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    // Where water laps at ground of its own height: two broken lines of foam.
    // There is no art for the shore yet; this stands in.
    if (item.shores.length) {
      ctx.beginPath();
      for (const [x0, y0, x1, y1, dx, dy] of item.shores) {
        for (const [off, from, to] of [[0.07, 0, 1], [0.2, 0.12, 0.5], [0.2, 0.62, 0.9]]) {
          for (let n = 0; n <= 12; n++) {
            const t = from + (to - from) * n / 12;
            const along = x0 + y0 + (x1 - x0 + y1 - y0) * t;
            const wave = off + 0.035 * Math.sin(along * 9 + off * 40);
            const point = project(x0 + (x1 - x0) * t + dx * wave, y0 + (y1 - y0) * t + dy * wave, h);
            if (n) ctx.lineTo(...point);
            else ctx.moveTo(...point);
          }
        }
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = this.pen(1.6);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    for (const face of slab.faces) this.drawFace(ctx, face, item);
  }

  // A drawing of art/tiles as a fill. It is first halved until the fill
  // shrinks it by less than two, so that fine ink lines stay whole on small
  // screens. The matrix says where the texels go, in source pixels.
  fill(image, a, b, c, d, e, f) {
    let made = this.textures.get(image);
    if (!made) {
      let source = image;
      let factor = 1;
      while (Math.hypot(0.5, 0.25) * this.inked * factor < 0.5 && source.height > 26) {
        const half = document.createElement('canvas');
        half.width = source.width / 2;
        half.height = source.height / 2;
        half.getContext('2d').drawImage(source, 0, 0, half.width, half.height);
        source = half;
        factor *= 2;
      }
      made = {pattern: this.ctx.createPattern(source, 'repeat'), factor};
      this.textures.set(image, made);
    }
    const k = made.factor;
    made.pattern.setTransform(new DOMMatrix([a * k, b * k, c * k, d * k, e, f]));
    return made.pattern;
  }

  // A ground drawing, following the floor at height h. ART.md: texel (s, t)
  // lies at ((s - t) / 2, -(s + t) / 4) from a grid intersection.
  texture(image, h) {
    return this.fill(image, 0.5, -0.25, -0.5, -0.25, 0, -h * LEVEL);
  }

  // A wall or riser drawing, hung from the upper edge of a face. ART.md: 256
  // texels for each tile along the edge, in step with the world so that the
  // stones run on from one tile to the next, and one texel straight down for
  // each source pixel.
  hanging(image, face) {
    const drop = -face.top * LEVEL;
    if (face.side === 'se') return this.fill(image, 0.5, -0.25, 0, 1, face.x0 * HALF_W, face.x0 * HALF_H + drop);
    return this.fill(image, 0.5, 0.25, 0, 1, -face.y0 * HALF_W, face.y0 * HALF_H + drop);
  }

  // Screentone: black dots on a 45° lattice, drawn at the resolution of the
  // screen so they stay round whatever the zoom.
  makeTone(dot) {
    const size = Math.max(4, Math.round(TONE * this.inked));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = INK;
    for (const [x, y] of [[0.25, 0.25], [0.75, 0.75]]) {
      ctx.beginPath();
      ctx.arc(x * size, y * size, dot * size / TONE, 0, 2 * Math.PI);
      ctx.fill();
    }
    const pattern = this.ctx.createPattern(canvas, 'repeat');
    pattern.setTransform(new DOMMatrix().scale(1 / this.inked));
    return pattern;
  }

  // A drawing, at its place. When the view shows it at less than half its
  // size, a copy already halved is used, once or several times over, so that
  // its fine ink lines stay whole.
  stamp(ctx, image, x, y, sx = 0, sy = 0, w = image.width, h = image.height) {
    let level = 0;
    while (level < 4 && this.scale * 2 ** (level + 1) <= 1 && Math.min(image.width, image.height) >> (level + 1) >= 8) level++;
    if (!level) return ctx.drawImage(image, sx, sy, w, h, x, y, w, h);
    let copies = this.smaller.get(image);
    if (!copies) this.smaller.set(image, copies = [image]);
    while (copies.length <= level) {
      const from = copies[copies.length - 1];
      const half = document.createElement('canvas');
      half.width = Math.ceil(from.width / 2);
      half.height = Math.ceil(from.height / 2);
      const pen = half.getContext('2d');
      pen.imageSmoothingQuality = 'high';
      pen.drawImage(from, 0, 0, half.width, half.height);
      copies.push(half);
    }
    const copy = copies[level];
    const kx = copy.width / image.width, ky = copy.height / image.height;
    ctx.drawImage(copy, sx * kx, sy * ky, w * kx, h * ky, x, y, w, h);
  }

  // A wall of the ground. Where art/tiles has a drawing for it, that drawing:
  // a wall under flat ground, one riser under each tread of a flight of
  // stairs. The side turned away from the light gets a screentone.
  drawFace(ctx, face, {slab, wall, step}) {
    const [ax, ay] = project(face.x0, face.y0, face.top);
    const [bx, by] = project(face.x1, face.y1, face.top);
    const courses = face.top - face.bottom;
    const drop = courses * LEVEL;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx, by + drop);
    ctx.lineTo(ax, ay + drop);
    ctx.closePath();
    ctx.fillStyle = PAPER;
    ctx.fill();

    const stairs = slab.tile.stairs;
    const riser = stairs && face.side === RISER[stairs.up];
    const drawing = riser ? step : wall || step;
    if (drawing) {
      if (face.side === 'sw') {
        ctx.fillStyle = this.tones.light;
        ctx.fill();
      }
      ctx.fillStyle = this.hanging(drawing, face);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(ax, ay + drop);
      ctx.lineTo(bx, by + drop);
      ctx.strokeStyle = INK;
      ctx.lineCap = 'round';
      ctx.lineWidth = this.pen(1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineWidth = this.pen(3);
      ctx.stroke();
      return;
    }

    // No drawing for this ground yet: a screentone and the joints of a few
    // stone courses stand in.
    ctx.fillStyle = face.side === 'sw' ? this.tones.shade : this.tones.light;
    ctx.fill();

    // Joints. Their place depends only on where the wall is in the world, so
    // they run on from one tile to the next and never move.
    const along = face.side === 'se' ? [face.y1, face.y0] : [face.x0, face.x1];
    const from = Math.min(...along), to = Math.max(...along);
    const across = face.side === 'se' ? face.x0 : face.y0;
    const at = u => face.side === 'se' ? project(across, u, face.top) : project(u, across, face.top);
    ctx.beginPath();
    for (let course = 0; course < courses; course++) {
      const level = face.top - course;
      if (course) {
        ctx.moveTo(ax, ay + course * LEVEL);
        ctx.lineTo(bx, by + course * LEVEL);
      }
      const shift = (level & 1) * 0.375;
      for (let n = Math.ceil((from - shift) / 0.75 - 1); n * 0.75 + shift < to + 1; n++) {
        const u = n * 0.75 + shift + (noise(n, level, across) - 0.5) * 0.2;
        if (u <= from + 0.02 || u >= to - 0.02) continue;
        const [x, y] = at(u);
        ctx.moveTo(x, y + course * LEVEL);
        ctx.lineTo(x, y + (course + 1) * LEVEL);
      }
    }
    ctx.strokeStyle = INK;
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // The foot of the wall, then its lip, which is the heavier line.
    ctx.beginPath();
    ctx.moveTo(ax, ay + drop);
    ctx.lineTo(bx, by + drop);
    ctx.lineWidth = this.pen(2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineWidth = this.pen(3.5);
    ctx.stroke();
  }

  // ---- Things, and what moves in them ----

  // A thing standing in the place. When the place is alive, a plant bends
  // from its foot with the wind, a boat rides the water, and the parts lifted
  // off the drawing are put back where the wind has them: the curtain, strip
  // by strip, each a little later than its neighbour; the lantern, swinging
  // from its hook.
  drawThing(ctx, item) {
    const {thing} = item;
    const life = this.life;
    const top = this.snap(item.top);
    ctx.globalAlpha = item.shown;
    // A drawing that has gone faint, for someone behind it, holds still.
    const parts = item.shown === 1 ? item.parts : null;
    // Its lit windows, from its -light.png: drawn over it, as far as each lamp is lit.
    const lamps = item.lamps ? item.lamps.filter(lamp => lamp.shine > 0.01) : [];
    // Its curtain: all of it, unless someone hangs it out and takes it in.
    // Then the drawing is shown without it, and the cloth as far as it is out.
    const hung = thing.hung ?? 1;
    const image = hung < 1 && item.parts ? this.unhung(item) : item.image;
    // And once it is in, the light that fell on it falls on nothing.
    const glow = lamp => hung < 0.5 && item.parts ? this.unhung(item, lamp) : lamp.image;
    // Its lines, gone over with a full pen as the dark grows (night.js).
    const pen = item.lines && this.night.hours.dark > 0 ? item.shown * this.night.hours.dark : 0;
    if (!item.flipped && !item.sway && !item.floats && !parts) {
      this.stamp(ctx, image, this.snap(item.left), top);
      if (pen) {
        ctx.globalAlpha = pen;
        this.stamp(ctx, item.lines, this.snap(item.left), top);
      }
      for (const lamp of lamps) {
        ctx.globalAlpha = item.shown * lamp.shine;
        this.stamp(ctx, glow(lamp), this.snap(item.left), top);
      }
      ctx.globalAlpha = 1;
      return;
    }
    ctx.save();
    let blow = 0;
    if (life) {
      blow = life.wind.at(thing.x, thing.y);
      if (item.sway) {
        const lean = item.sway * (blow * (0.7 + 0.3 * life.wind.quiver(item.seed, 0.9)) + 0.07 * life.wind.quiver(item.seed + 2, 0.33));
        ctx.transform(1, 0, -lean, 1, lean * item.foot, 0);
      } else if (item.floats) {
        const {rise, roll} = afloat(life.time, item.seed, blow);
        const x = (item.left + item.right) / 2;
        ctx.translate(x, item.foot + rise);
        ctx.rotate(roll);
        ctx.translate(-x, -item.foot);
      }
    }
    let left = this.snap(item.left);
    if (item.flipped) {
      ctx.scale(-1, 1);
      left = this.snap(-item.right);
    }
    if (!parts) {
      this.stamp(ctx, image, left, top);
      if (pen) {
        ctx.globalAlpha = pen;
        this.stamp(ctx, item.lines, left, top);
      }
      for (const lamp of lamps) {
        ctx.globalAlpha = item.shown * lamp.shine;
        this.stamp(ctx, glow(lamp), left, top);
      }
    } else {
      // The drawing, but for the places of what hangs free of it.
      const open = parts.hangs.length > 0;
      if (open) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, image.width, image.height);
        for (const part of parts.hangs) ctx.rect(left + part.x + 1, top + part.y + 1, part.w - 2, part.h - 2);
        ctx.clip('evenodd');
      }
      this.stamp(ctx, image, left, top);
      if (pen) {
        ctx.globalAlpha = pen;
        this.stamp(ctx, item.lines, left, top);
        ctx.globalAlpha = 1;
      }
      for (const lamp of lamps) {
        ctx.globalAlpha = lamp.shine;
        this.stamp(ctx, glow(lamp), left, top);
        ctx.globalAlpha = 1;
      }
      if (open) ctx.restore();
      const time = life.time;
      for (const cloth of parts.cloth) {
        this.stamp(ctx, cloth.under, left + cloth.x, top + cloth.y);
        if (hung < 0.02) continue;
        const reach = HEM * (0.25 + 0.75 * Math.min(1, cloth.drop / 150));
        for (let n = 0; n < cloth.strips.length; n++) {
          const from = cloth.strips[n];
          // A wave runs along the cloth; the gust lifts all of it.
          const swing = reach * (blow * (0.5 + 0.5 * Math.sin(time * 5.3 - n * 0.75 + item.seed)) + 0.1 * Math.sin(time * 1.7 - n * 0.4 + item.seed));
          const sx = cloth.out[0] * swing, sy = cloth.out[1] * swing - Math.abs(swing) * 0.25;
          ctx.save();
          ctx.translate(left + cloth.x, top + cloth.y);
          // Being let down, or taken up: gathered toward its rod.
          if (hung < 1) ctx.transform(1, (1 - hung) * cloth.slope, 0, hung, 0, (1 - hung) * cloth.level);
          ctx.transform(1 - sx * cloth.slope, -sy * cloth.slope, sx, 1 + sy, -sx * cloth.level, -sy * cloth.level);
          const wide = Math.min(cloth.strip + 1, cloth.w - from);
          this.stamp(ctx, cloth.piece, from, 0, from, 0, wide, cloth.h);
          ctx.restore();
        }
      }
      for (const part of parts.hangs) {
        this.stamp(ctx, part.under, left + part.x, top + part.y);
        const swing = part.swing * (blow * (0.55 + 0.45 * Math.sin(time * 2.6 + item.seed)) + 0.14 * Math.sin(time * 2.1 + item.seed * 3));
        ctx.save();
        ctx.translate(left + part.pivot[0], top + part.pivot[1]);
        ctx.rotate(item.flipped ? swing : -swing);
        this.stamp(ctx, part.piece, part.x - part.pivot[0], part.y - part.pivot[1]);
        if (pen) {
          ctx.globalAlpha = pen;
          this.stamp(ctx, item.lines, part.x - part.pivot[0], part.y - part.pivot[1], part.x, part.y, part.w, part.h);
          ctx.globalAlpha = 1;
        }
        for (const lamp of lamps) {
          // The light of a lantern swings with it.
          ctx.globalAlpha = lamp.shine;
          this.stamp(ctx, lamp.image, part.x - part.pivot[0], part.y - part.pivot[1], part.x, part.y, part.w, part.h);
          ctx.globalAlpha = 1;
        }
        ctx.restore();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // A drawing without its curtains: what was found behind them (parts.js)
  // put in their place, once. And the light of one of its lamps without
  // what it threw on them.
  unhung(item, lamp = null) {
    const from = lamp || item;
    if (from.plain) return from.plain;
    const canvas = from.plain = document.createElement('canvas');
    canvas.width = item.image.naturalWidth;
    canvas.height = item.image.naturalHeight;
    const pen = canvas.getContext('2d');
    pen.drawImage(from.image, 0, 0);
    for (const cloth of item.parts.cloth) {
      pen.clearRect(cloth.x, cloth.y, cloth.w, cloth.h);
      if (!lamp) pen.drawImage(cloth.under, cloth.x, cloth.y);
    }
    return canvas;
  }

  // Where on the picture a sprite of the life of the place goes. It stands at
  // (x, y, z) in the world, "lift" source pixels above that point and (dx, dy)
  // to the side on screen, and shows the cell (sx, sy, w, h) of its sheet with
  // the point (ax, ay) of the cell on that spot.
  locate(sprite) {
    const [x, y] = project(sprite.x, sprite.y, sprite.z);
    const size = sprite.size || 1;
    sprite.px = this.snap(x + (sprite.dx || 0));
    sprite.py = this.snap(y - (sprite.lift || 0) + (sprite.dy || 0));
    sprite.left = sprite.px - (sprite.mirrored ? sprite.w - sprite.ax : sprite.ax) * size;
    sprite.right = sprite.left + sprite.w * size;
    sprite.top = sprite.py - sprite.ay * size * (sprite.flat || 1);
    sprite.bottom = sprite.top + sprite.h * size * (sprite.flat || 1);
    if (sprite.turn) {
      // Turned about its point: it may reach as far any way as its furthest corner.
      const reach = Math.hypot(Math.max(sprite.ax, sprite.w - sprite.ax), Math.max(sprite.ay, sprite.h - sprite.ay)) * size;
      sprite.left = sprite.px - reach;
      sprite.right = sprite.px + reach;
      sprite.top = sprite.py - reach;
      sprite.bottom = sprite.py + reach;
    }
    sprite.paint = this.sprite;
    return true;
  }

  // ---- What is seen where ----

  // Whether a point of the water can be seen: no ground stands in front of
  // it on the picture, the deck of a pier or the wall under it, and no
  // drawing covers it, a boat or a post.
  seen(x, y, z) {
    const [sx, sy] = project(x, y, z);
    const within = (value, a, b) => value >= Math.min(a, b) && value <= Math.max(a, b);
    for (const item of this.ground) {
      const {slab} = item;
      if (item.water || slab.h <= z || sx < item.left || sx > item.right || sy < item.top || sy > item.bottom) continue;
      const [u, v] = unproject(sx, sy, slab.h);
      if (u >= slab.x0 && u <= slab.x1 && v >= slab.y0 && v <= slab.y1) return false;
      for (const face of slab.faces) {
        // The point of the wall drawn there: on the line x = x0, or y = y0.
        const fx = face.side === 'se' ? face.x0 : face.y0 + sx / HALF_W;
        const fy = face.side === 'se' ? face.x0 - sx / HALF_W : face.y0;
        const fz = ((fx + fy) * HALF_H - sy) / LEVEL;
        if (within(fx, face.x0, face.x1) && within(fy, face.y0, face.y1) && fz >= face.bottom && fz <= face.top) return false;
      }
    }
    for (const item of this.standing) {
      if (!item.thing || item.thing.gone || sx < item.left || sx >= item.right || sy < item.top || sy >= item.bottom) continue;
      const {width, solid} = this.shapeOf(item.image);
      const i = Math.floor((item.flipped ? item.right - sx : sx - item.left) / COARSE), j = Math.floor((sy - item.top) / COARSE);
      if (solid[j * width + i]) return false;
    }
    return true;
  }

  // The point of open water under a point of the window, or null when what
  // is seen there is not the sea. A click lands on the ground at the height
  // it is asked for (worldAt): the water lies lower than the pier.
  waterAt(cssX, cssY) {
    if (!this.sea) return null;
    const [x, y] = this.worldAt(cssX, cssY, this.sea.h);
    return this.open(x, y) ? [x, y] : null;
  }

  // Whether a point of the sea is water that can be seen: a tile of it, or
  // the sea that goes on beyond the map toward the viewer.
  open(x, y) {
    if (!this.sea) return false;
    const tx = Math.floor(x), ty = Math.floor(y), {width, height} = this.place;
    const [sx, sy] = project(x, y, this.sea.h);
    const wet = tx >= 0 && ty >= 0 && tx < width && ty < height ? this.wet[ty * width + tx] === 1 : this.allSea(sx, sy, sx, sy);
    return wet && this.seen(x, y, this.sea.h);
  }

  sprite = (ctx, sprite) => {
    // "floor": a height on the picture below which nothing of it is drawn.
    // A fish coming out of the water shows as far as it is out of it.
    const cut = sprite.floor !== undefined;
    if (cut) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(sprite.left - 8, sprite.floor - 4096, sprite.right - sprite.left + 16, 4096);
      ctx.clip();
    }
    const plain = !sprite.mirrored && !sprite.flat && !sprite.turn && (sprite.size || 1) === 1;
    // A ring on the water is drawn like the ripples: white once the sea is black.
    const wet = Boolean(this.life) && sprite.sheet === this.life.effects.ring && this.night && this.night.hours.sea > 0;
    const image = wet ? this.paleOf(sprite.image) : sprite.image;
    if (wet) ctx.globalCompositeOperation = 'difference';
    if (sprite.alpha < 1) ctx.globalAlpha = sprite.alpha;
    if (sprite.tone) {
      // What it stands on, said with a patch of screentone under it.
      ctx.beginPath();
      ctx.ellipse(sprite.px, sprite.py, sprite.tone * HALF_W, sprite.tone * HALF_H, 0, 0, TAU);
      ctx.fillStyle = this.tones.shade;
      ctx.fill();
    }
    // An animal, like a crate, has its lines gone over with a full pen as
    // the dark grows; smoke, leaves and dust are no more than their dots.
    const dark = this.night ? this.night.hours.dark : 0;
    // What is Kurai's ("bare") is no more printed over than Kurai is, and needs no pen.
    const lines = dark > 0 && !wet && !sprite.bare && !this.life?.passing.has(sprite.sheet) ? this.night.linesOf(sprite.image) : null;
    if (!plain) {
      ctx.save();
      ctx.translate(sprite.px, sprite.py);
      if (sprite.turn) ctx.rotate(sprite.turn);
      const size = sprite.size || 1;
      ctx.scale(sprite.mirrored ? -size : size, size * (sprite.flat || 1));
    }
    const x = plain ? sprite.px - sprite.ax : -sprite.ax, y = plain ? sprite.py - sprite.ay : -sprite.ay;
    this.stamp(ctx, image, x, y, sprite.sx, sprite.sy, sprite.w, sprite.h);
    if (lines) {
      ctx.globalAlpha = (sprite.alpha ?? 1) * dark;
      this.stamp(ctx, lines, x, y, sprite.sx, sprite.sy, sprite.w, sprite.h);
    }
    if (!plain) ctx.restore();
    ctx.globalAlpha = 1;
    if (wet) ctx.globalCompositeOperation = 'source-over';
    if (cut) ctx.restore();
  };

  // A drawing with all its ink in white.
  paleOf(image) {
    let pale = this.pale.get(image);
    if (pale) return pale;
    pale = document.createElement('canvas');
    pale.width = image.width;
    pale.height = image.height;
    const pen = pale.getContext('2d');
    pen.drawImage(image, 0, 0);
    pen.globalCompositeOperation = 'source-in';
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, pale.width, pale.height);
    this.pale.set(image, pale);
    return pale;
  }

  // The sounds, lettered over the picture where they are made. A word is
  // never mirrored, and never hidden by what stands in front: it is read.
  drawWords(ctx, words, left, top, right, bottom) {
    const dusk = this.tide && this.night && this.night.hours.sea > 0;
    for (const word of words) {
      const [x, y] = project(word.x, word.y, word.z);
      // A word that fills the screen (the bell) is measured on the screen,
      // however far the view has drawn back; the others on the ground.
      const wide = word.fill && word.fill * Math.min(this.canvas.width, this.canvas.height) / (word.image.width * this.scale);
      const onScreen = this.ratio / this.scale;
      let px = x + word.dx, py = y + word.dy;
      // Never larger than its ink allows on this screen.
      const size = Math.min(wide ? wide * word.size : word.size, word.sharp / this.scale);
      if (wide) {
        // All of it stays in the picture, and then it shakes.
        const half = word.image.width * size / 2, tall = word.image.height * size, edge = 12 * onScreen;
        px = Math.max(left + half + edge, Math.min(right - half - edge, px));
        py = Math.max(top + tall + edge, Math.min(bottom - edge, py));
        px += word.jolt[0] * onScreen;
        py += word.jolt[1] * onScreen;
      }
      const reach = Math.max(word.image.width, word.image.height) * size;
      // Where it was lettered, for the night to keep its dots off it.
      word.seen = !(px + reach < left || px - reach > right || py + reach < top || py - reach > bottom);
      if (!word.seen) continue;
      word.px = px;
      word.py = py;
      word.shown = size;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(word.turn);
      ctx.scale(size, size);
      ctx.globalAlpha = word.alpha;
      // From the drawing itself, not a smaller copy: a word keeps its size on
      // the screen when the view draws back. A sound made on the water is
      // lettered in white once the sea is black, as the waves are.
      const wet = dusk && this.life.water[Math.floor(word.y) * this.place.width + Math.floor(word.x)];
      if (wet) ctx.globalCompositeOperation = 'difference';
      ctx.drawImage(wet ? this.paleOf(word.image) : word.image, -word.ax, -word.ay);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // ---- Actors ----

  // Someone, at their feet. A pose says which drawing of which sheet, and
  // may add: "columns", when the sheet is not laid out like the others (the
  // strip of a job); "nudge", a shift that puts the drawing back on its feet;
  // "alpha", less than 1 for someone going through a door.
  drawActor(ctx, {actor, pose, x, y}, marker = true) {
    const {radius} = actor.look;
    const anchor = pose.anchor || actor.look.anchor;
    const [wide, tall] = pose.size || cellOf(actor.look);
    const columns = pose.columns || actor.look.columns;
    const seen = pose.alpha ?? 1;
    if (seen < 1) ctx.globalAlpha = seen;
    // The contact marker: a patch of screentone under the feet.
    if (marker) {
      ctx.beginPath();
      ctx.ellipse(x, y, radius * HALF_W * 1.3, radius * HALF_H * 1.3, 0, 0, 2 * Math.PI);
      ctx.fillStyle = this.tones.shade;
      ctx.fill();
    }
    const sheet = this.art.get(pose.image);
    const [nx, ny] = pose.nudge || [0, 0];
    ctx.save();
    ctx.translate(x, y);
    if (pose.mirrored) ctx.scale(-1, 1);
    this.stamp(ctx, sheet, nx - anchor[0], ny - anchor[1], wide * (pose.cell % columns), tall * Math.floor(pose.cell / columns), wide, tall);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // Where a drawing is opaque, on a coarse grid: enough to tell whether it
  // hides someone.
  shapeOf(image) {
    let shape = this.shapes.get(image);
    if (shape) return shape;
    const width = Math.ceil(image.naturalWidth / COARSE), height = Math.ceil(image.naturalHeight / COARSE);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext('2d', {willReadFrequently: true});
    pen.drawImage(image, 0, 0, width, height);
    const pixels = pen.getImageData(0, 0, width, height).data;
    const solid = new Uint8Array(width * height);
    for (let i = 0; i < solid.length; i++) solid[i] = pixels[i * 4 + 3] > 127 ? 1 : 0;
    shape = {width, height, solid};
    this.shapes.set(image, shape);
    return shape;
  }

  // Whether a drawing covers a good part of a walker: at least two of four
  // points up their body, from the shins to the brow.
  hidden(walker, item) {
    const {width, height, solid} = item.shape;
    const tall = walker.actor.look.anchor[1];
    const i = Math.floor((item.flipped ? item.right - walker.x : walker.x - item.left) / COARSE);
    if (i < 0 || i >= width) return false;
    let covered = 0;
    for (const part of [0.12, 0.36, 0.6, 0.84]) {
      const j = Math.floor((walker.y - part * tall - item.top) / COARSE);
      if (j >= 0 && j < height && solid[j * width + i]) covered++;
    }
    return covered >= 2;
  }

  // Whether the drawing of one walker, as it is posed now, covers a good
  // part of another: the same four points up their body.
  veiled(walker, lead) {
    const {pose, actor} = walker;
    const {width, height, solid} = this.shapeOf(this.art.get(pose.image));
    const anchor = pose.anchor || actor.look.anchor;
    const [wide, tall] = pose.size || cellOf(actor.look);
    const columns = pose.columns || actor.look.columns;
    const cx = wide * (pose.cell % columns), cy = tall * Math.floor(pose.cell / columns);
    const high = lead.actor.look.anchor[1];
    const u = (pose.mirrored ? walker.x - lead.x : lead.x - walker.x) + anchor[0];
    if (u < 0 || u >= wide) return false;
    let covered = 0;
    for (const part of [0.12, 0.36, 0.6, 0.84]) {
      const v = lead.y - part * high - walker.y + anchor[1];
      const i = Math.floor((cx + u) / COARSE), j = Math.floor((cy + v) / COARSE);
      if (v >= 0 && v < tall && i < width && j < height && solid[j * width + i]) covered++;
    }
    return covered >= 2;
  }

  // A wall of the ground cannot go faint. What it hides of a walker shows
  // through it instead, as a figure of screentone. "over" is what was drawn
  // after the walker.
  drawThrough(ctx, walker, over, ox, oy) {
    const hiding = over.filter(item => item.hides &&
      item.left < walker.right && item.right > walker.left && item.top < walker.bottom && item.bottom > walker.top);
    if (!hiding.length) return;
    // All of the drawing, whatever the shape of its cell and whichever way it is turned.
    const scale = this.scale;
    const left = Math.floor(walker.left * scale), top = Math.floor(walker.top * scale);
    const wide = Math.ceil((walker.right - walker.left) * scale) + 2, tall = Math.ceil((walker.bottom - walker.top) * scale) + 2;
    this.scratch ||= [document.createElement('canvas'), document.createElement('canvas')];
    const [figure, cover] = this.scratch.map(canvas => {
      if (canvas.width !== wide || canvas.height !== tall) {
        canvas.width = wide;
        canvas.height = tall;
      }
      const pen = canvas.getContext('2d');
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.globalCompositeOperation = 'source-over';
      pen.clearRect(0, 0, wide, tall);
      pen.setTransform(scale, 0, 0, scale, -left, -top);
      pen.imageSmoothingQuality = 'high';
      return pen;
    });
    for (const item of hiding) item.paint(cover, item);
    this.drawActor(figure, walker, false);
    // Keep the shape of the walker, filled with dots, only where it is hidden.
    figure.globalCompositeOperation = 'source-in';
    figure.fillStyle = this.tones.figure;
    figure.fillRect(left / scale, top / scale, wide / scale, tall / scale);
    figure.globalCompositeOperation = 'destination-in';
    figure.setTransform(1, 0, 0, 1, 0, 0);
    figure.drawImage(cover.canvas, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(figure.canvas, left + ox, top + oy);
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
  }
}

// The back edges of a slab that stand above the ground behind them: they get
// an ink line, since no wall is seen there to mark the drop.
function rimsOf(place, slab) {
  const rims = [];
  const middleX = (slab.x0 + slab.x1) / 2;
  const middleY = (slab.y0 + slab.y1) / 2;
  const northEast = place.groundAt(middleX, slab.y0 - 1e-6);
  const northWest = place.groundAt(slab.x0 - 1e-6, middleY);
  if (northEast !== null && northEast < slab.h) rims.push([slab.x0, slab.y0, slab.x1, slab.y0]);
  if (northWest !== null && northWest < slab.h) rims.push([slab.x0, slab.y0, slab.x0, slab.y1]);
  return rims;
}

// The edges where a slab of water meets dry ground of its own height. Each
// is [x0, y0, x1, y1, dx, dy]: the edge, and the way from it into the water.
function shoresOf(place, slab) {
  const {x, y, ground} = slab.tile;
  const dry = (dx, dy) => {
    const tile = place.tile(x + dx, y + dy);
    return tile && tile.ground !== ground && !tile.stairs && tile.level === slab.h;
  };
  const shores = [];
  if (dry(0, -1)) shores.push([slab.x0, slab.y0, slab.x1, slab.y0, 0, 1]);
  if (dry(-1, 0)) shores.push([slab.x0, slab.y0, slab.x0, slab.y1, 1, 0]);
  if (dry(0, 1)) shores.push([slab.x0, slab.y1, slab.x1, slab.y1, 0, -1]);
  if (dry(1, 0)) shores.push([slab.x1, slab.y0, slab.x1, slab.y1, -1, 0]);
  return shores;
}

// Where the sea goes on beyond the map, when water reaches its edge. A point
// outside the map is water if the tile of the edge nearest to it is. Beyond
// the two edges that face the viewer the sea goes on ("ahead": rectangles of
// tiles, endless on one side or two). Beyond the two edges at the back it
// runs out ("aside": the stretch of the edge "from"…"to" that is water, on
// the edge that runs "along" x or y). Null when the sea stays within the map.
function seaBeyond(place, wet) {
  const {width, height} = place;
  // The stretches of water on one edge of the map, each [from, to].
  const stretches = (length, tileAt) => {
    const found = [];
    for (let n = 0; n <= length; n++) {
      const water = n < length && wet(tileAt(n));
      if (water && (!found.length || found[found.length - 1].length === 2)) found.push([n]);
      else if (!water && found.length && found[found.length - 1].length === 1) found[found.length - 1].push(n);
    }
    return found.map(([from, to]) => [from, to === length ? Infinity : to]);
  };
  const ahead = [
    ...stretches(height, y => place.tile(width - 1, y)).map(([from, to]) => ({x0: width, y0: from, x1: Infinity, y1: to})),
    ...stretches(width, x => place.tile(x, height - 1)).map(([from, to]) => ({x0: from, y0: height, x1: to, y1: Infinity}))
  ];
  const aside = [
    ...stretches(width, x => place.tile(x, 0)).map(([from, to]) => ({along: 'x', from, to})),
    ...stretches(height, y => place.tile(0, y)).map(([from, to]) => ({along: 'y', from, to}))
  ];
  return ahead.length || aside.length ? {ahead, aside} : null;
}

// A number from 0 to 1 that depends only on its arguments.
function noise(a, b, c) {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

// The waves of the night sea, on one repeat of its sheet: where each stroke
// starts, how long it is, how high it rolls and how many times, how it
// leans, and how full the brush is, all in source pixels. They are spread
// down the sheet so that no two run into each other.
const WAVES = Array.from({length: 11}, (unused, n) => {
  const any = k => noise(n, k, 3.7);
  return {
    x: SEA[0] * any(1), y: SEA[1] * (n + 0.25 + 0.5 * any(2)) / 11,
    long: 170 + 190 * any(3), high: 5 + 6 * any(4), turns: 0.7 + 0.6 * any(5), phase: TAU * any(6),
    slope: -0.05 + 0.06 * any(7), body: 3 + 1.6 * any(8)
  };
});
