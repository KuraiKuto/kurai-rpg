// The night, as a mangaka draws it: screentone. Black dots are printed over
// the village and grow with the dark, until the streets and the roofs are
// almost black. A lamp opens a pool of white paper in them, with red-orange
// dots where the light gives out. Nothing here is grey.
//
// The dots are printed on the ground: they stand on a lattice that belongs to
// the world, so they stay where they are when the camera moves. They are
// drawn on a canvas of their own, laid over the picture, by a few lines of
// WebGL: for every pixel of the screen, how large is the dot here?
//
// That question is answered by a small picture, the shade, drawn afresh for
// each frame at a sixth of the screen. Red says how much of the dark a
// surface takes, green how much lamplight reaches it, blue how much of
// Kurai's own light. It is painted like the picture itself, back to front:
// the ground and the pools of the lamps, then each thing over them with its
// own share of dark and of light, so that a house in front of a lantern hides
// its pool, and Kurai is never printed over.
//
// How dark a drawing gets is read from the drawing: the more ink and tone it
// carries by day, the larger its dots by night. Roofs, which the art lead
// tones, go almost black; a plastered wall stays pale; vermilion and teal
// take no dots at all. Where a lamp is, and how far it shines, is read from
// its -light.png: each lit window is found on its wall, and its pool is laid
// on the ground in front of it.
//
// A lamp that is still lit when the day is back prints its pool the other
// way round, as art/look.png has it under the lantern: red-orange dots on
// white paper, largest at the foot of the lamp, and none further out.
//
// Which lamps are lit is the clock's business (hours.js), unless the people
// of the place have taken it in hand (people.js): a lantern waits for the
// lamplighter's pole, a house for its owner to be in, a forge for its smith.
//
// And a pen goes over what stands in the street. The small things, a crate, a
// net, a bench, are drawn with a fine grey line, which black dots would rub
// out: as the dark comes, their lines are inked again in full black.

import {project, LEVEL, HALF_W} from './iso.js';
import {cellOf} from './actor.js';

const CELL = 12;        // source pixels: the side of the square that holds two dots, one at a corner, one in the middle
const FINEST = 4.4;     // pixels of the screen: a cell of dots is never smaller than this
const FINE = 8;         // source pixels for each pixel of a plate, the small copy of a drawing the shade is painted with
const GRID = 6;         // pixels of the screen for each pixel of the shade
const STREET = 0.56;    // how much of the dark the ground takes: at night, the part of it that is ink
const SHADED = 1.1;     // and the walls of the ground turned away from the light, that much more
// How much of the dark a drawing takes, from the ink it carries by day,
// averaged over a hand's breadth: [the ink of a pale surface, the ink of a
// toned one, what the pale one takes of the dark, what the toned one takes].
// The two are close: a roof is already toned by day, and the same dots on
// it make it almost black.
const BUILT = [0.15, 0.45, 0.38, 0.5];  // a building
const LOOSE = [0.05, 0.45, 0.16, 0.3];  // anything else, a tree, a barrel, a boat: paler than the street, to stand out on it
const LOW = 0.55;       // light on a wall spreads this much less upward than sideways: a roof is not lit from under its eaves
const ROOFED = 3.5;     // tiles: a thing standing on at least this much ground, and not afloat, is a building
const BREADTH = 3;      // pixels of a plate on each side: the neighbourhood whose ink is averaged
const VIVID = 2.5;      // how fast colour frees a drawing of dots: vermilion and teal are never printed over
const WINDOW = 200;     // source pixels: no smaller speck of a -light.png counts as a lamp
const UPSTAIRS = [320, 480]; // source pixels above the ground: a window loses its pool between these heights
const OUT = 0.55;       // tiles: how far in front of its wall the pool of a window lies
const GLOW = 70;        // source pixels above the ground: where the pool of a lamp is brightest on a wall behind it
const HALO = 0.62;      // how bright Kurai's own light is, about the body
const OWN = 1.15;       // tiles: how far it reaches on the ground
const SHARED = 2.6;     // tiles: and how far on someone who stands by Kurai, to speak with them
const DAYLIT = 0.36;    // by day: how large the red-orange dots of a lamp still lit are at its foot, as a share of full black
const LANTERN = 1;      // how much of its pool a lantern keeps by day
const INDOORS = 0.3;    // and a window, whose light comes through paper: too little for dots of its own
const NEAR = [0.24, 0.42]; // of a pool's light: where its dots of the day begin, and where they are full
const SUNK = 0.35;      // of the dark: below this, the lamplight on walls and things fades, and by day only the ground shows it
const PEN = [0.3, 0.65]; // how much ink a pixel carries: under the first it is shading, over the second a line
const NIB = 0.8;        // source pixels: how much wider the pen makes a line it goes over, on each side
const HEAVY = 0.8;      // the weight of the lines of a house: a drawing as heavy needs no pen
const FINE_NIB = 0.66;  // and that of a drawing made with a fine nib, which needs all of it
const SLIGHT = 0.2;     // of the pen: a drawing that needs less than this is left as it is
const ROUND = 0.6;      // of the morning's snuffing: the part the lamplighter's round takes
const LAST = 0.1;       // and how long before the end each of the late lamps is put out, counted from the last
const CATCH = [0.22, 0.7]; // seconds for a wick to catch, and for a fire to take; either dies twice as slowly
const TAU = 2 * Math.PI;
const AROUND = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]; // a shape printed five times, to make it a little larger

const INK = [0.067, 0.067, 0.067];
const VERMILION = [0.93, 0.36, 0.2];
const EMBER = [0.985, 0.24, 0.04]; // the red-orange under the lantern of art/look.png

// The screen the dots are made with, as printers do: a surface of hills and
// hollows, 0 at the middle of a dot and 1 furthest from any. Wherever it is
// lower than the dark, there is ink. (a, b) are in cells of the lattice.
export function screenAt(a, b) {
  return 0.5 - 0.25 * (Math.cos(TAU * (a + b)) + Math.cos(TAU * (a - b)));
}

// How a pool of light falls off from its middle (0) to its edge (1): never
// quite white, so that small dots are left even under the lamp, for the
// red-orange to be printed with. Where two pools meet, the paper is bare.
const fall = u => u >= 1 ? 0 : 0.76 * (1 - u) ** 1.1;

export class Night {
  constructor(view, canvas, hours, catalog) {
    this.view = view;
    this.canvas = canvas;
    this.hours = hours;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches; // then no lamp flickers
    this.time = 0;
    this.begun = false;
    this.printed = false; // whether the canvas of the dots has anything on it
    this.made = new Map();
    this.gone = new Map(); // the drawings the pen has gone over, and those it had no need to
    this.shade = document.createElement('canvas');
    this.pen = this.shade.getContext('2d', {alpha: false});
    this.under = document.createElement('canvas'); // the ground and its pools alone, for the ground to be put back from
    this.underPen = this.under.getContext('2d', {alpha: false});
    this.warm = spot('0,255,0');
    this.cool = spot('0,0,255');
    this.map = this.groundMap(catalog);
    this.lamps = [];
    this.pools = [];
    this.lit = [];
    this.lampsOf(catalog);
    this.reach();
    this.tile = null;
    this.gl = null;
    this.setUp();
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      this.gl = null;
    });
    canvas.addEventListener('webglcontextrestored', () => this.setUp());
  }

  // ---- What the dark knows of a drawing ----

  // Three small copies of a drawing, FINE times smaller: "tone", how much of
  // the dark each part of it takes; "warm", its shape, to be lit by a lamp;
  // "bare", its shape again, to keep the dots off it altogether.
  plates(image, built = false) {
    let made = this.made.get(image);
    if (made) return made;
    const [pale, toned, least, most] = built ? BUILT : LOOSE;
    const {w, h, data} = small(image);
    // For each pixel: how much of it is drawing, how much of that is ink,
    // and how much is colour, which counts neither as ink nor as paper.
    let ink = new Float32Array(w * h), plain = new Float32Array(w * h);
    const colour = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const a = data[i * 4 + 3] / 255;
      if (!a) continue;
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
      colour[i] = Math.min(1, VIVID * (Math.max(r, g, b) - Math.min(r, g, b)) / 255);
      plain[i] = a * (1 - colour[i]);
      ink[i] = plain[i] * (1 - (0.3 * r + 0.59 * g + 0.11 * b) / 255);
    }
    // The tone of a place is that of its surroundings: a roof is dark as a
    // whole, not tile by tile.
    const spread = (from, step, count, lines, line) => {
      const to = new Float32Array(from.length);
      for (let n = 0; n < lines; n++) {
        let sum = 0;
        for (let k = -BREADTH; k < count + BREADTH; k++) {
          if (k + BREADTH < count) sum += from[n * line + (k + BREADTH) * step];
          if (k - BREADTH - 1 >= 0) sum -= from[n * line + (k - BREADTH - 1) * step];
          if (k >= 0 && k < count) to[n * line + k * step] = sum;
        }
      }
      return to;
    };
    ink = spread(spread(ink, 1, w, h, w), w, h, w, 1);
    const around = spread(spread(plain, 1, w, h, w), w, h, w, 1);
    const canvases = ['tone', 'warm', 'bare'].map(() => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      return canvas;
    });
    const pictures = canvases.map(canvas => canvas.getContext('2d').createImageData(w, h));
    for (let i = 0; i < w * h; i++) {
      const alpha = data[i * 4 + 3];
      if (!alpha) continue;
      const t = around[i] > 0.01 ? Math.max(0, Math.min(1, (ink[i] / around[i] - pale) / (toned - pale))) : 0;
      const dark = (least + (most - least) * t * t * (3 - 2 * t)) * (1 - colour[i]);
      pictures[0].data[i * 4] = Math.round(255 * dark);
      pictures[1].data[i * 4 + 1] = 255;
      for (const picture of pictures) picture.data[i * 4 + 3] = alpha;
    }
    canvases.forEach((canvas, n) => canvas.getContext('2d').putImageData(pictures[n], 0, 0));
    made = {tone: canvases[0], warm: canvases[1], bare: canvases[2], w, h};
    this.made.set(image, made);
    return made;
  }

  // The lines of a drawing, gone over with a full pen: black wherever the
  // drawing has a line, however grey, a little wider than it was, and nothing
  // where it only shades. It is laid over the drawing as the dark grows.
  //
  // How much the pen adds is read from the drawing. The weight of its lines
  // is the ink found around them, within two pixels: about 0.8 for a house,
  // drawn with a brush, and 0.5 for a crate, drawn with a fine nib. A drawing
  // as heavy as a house is left alone (null); one in between gets a lighter
  // pen. So a new drawing needs no entry anywhere to hold in the dark.
  linesOf(image) {
    let lines = this.gone.get(image);
    if (lines !== undefined) return lines;
    const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const pen = canvas.getContext('2d', {willReadFrequently: true});
    pen.drawImage(image, 0, 0);
    const picture = pen.getImageData(0, 0, w, h), data = picture.data;
    const ink = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const a = data[i * 4 + 3] / 255;
      if (!a) continue;
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
      const colour = Math.min(1, VIVID * (Math.max(r, g, b) - Math.min(r, g, b)) / 255);
      ink[i] = a * (1 - colour) * (1 - (0.3 * r + 0.59 * g + 0.11 * b) / 255);
    }
    // The weight of its lines: halfway between a usual one and its heaviest.
    const around = boxed(boxed(ink, 1, w, h, w, 2), w, h, w, 1, 2);
    const counts = new Uint32Array(101);
    let count = 0;
    for (let i = 0; i < w * h; i++) {
      if (ink[i] <= 0.5) continue;
      counts[Math.min(100, Math.round(100 * around[i]))]++;
      count++;
    }
    const share = part => {
      let seen = 0, n = 0;
      while (n < 100 && seen + counts[n] < part * count) seen += counts[n++];
      return n / 100;
    };
    const weight = (share(0.5) + share(0.9)) / 2;
    const need = count ? Math.max(0, Math.min(1, (HEAVY - weight) / (HEAVY - FINE_NIB))) : 0;
    lines = null;
    if (need >= SLIGHT) {
      const line = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) {
        const t = Math.max(0, Math.min(1, (ink[i] - PEN[0]) / (PEN[1] - PEN[0])));
        line[i] = t * t * (3 - 2 * t);
      }
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          // The pen is wider than the line it follows.
          const beside = Math.max(x ? line[i - 1] : 0, x < w - 1 ? line[i + 1] : 0, y ? line[i - w] : 0, y < h - 1 ? line[i + w] : 0);
          data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 0; // the black of the houses' own lines
          data[i * 4 + 3] = Math.round(255 * need * Math.max(line[i], NIB * need * beside));
        }
      }
      pen.putImageData(picture, 0, 0);
      lines = canvas;
    } else {
      canvas.width = 0;
    }
    this.gone.set(image, lines);
    return lines;
  }

  // The lit parts of a -light.png, each as one lamp: where its middle is, in
  // source pixels of the drawing, and how large it is (the side of a square
  // of the same area). The panes of one window, parted by their bars, are one
  // lamp. The largest come first.
  lampsIn(image) {
    const {w, h, data, fine} = small(image);
    const label = new Int32Array(w * h).fill(-1);
    const found = [];
    const stack = [];
    const lit = i => data[i * 4 + 3] > 50;
    for (let start = 0; start < w * h; start++) {
      if (!lit(start) || label[start] >= 0) continue;
      let weight = 0, sx = 0, sy = 0;
      label[start] = found.length;
      stack.push(start);
      while (stack.length) {
        const i = stack.pop();
        const x = i % w, y = (i - x) / w, a = data[i * 4 + 3] / 255;
        weight += a;
        sx += a * (x + 0.5);
        sy += a * (y + 0.5);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const j = ny * w + nx;
            if (lit(j) && label[j] < 0) {
              label[j] = found.length;
              stack.push(j);
            }
          }
        }
      }
      found.push({x: sx / weight * fine[0], y: sy / weight * fine[1], size: Math.sqrt(weight * fine[0] * fine[1])});
    }
    return found.filter(lamp => lamp.size * lamp.size >= WINDOW).sort((a, b) => b.size - a.size).slice(0, 8);
  }

  // ---- The lamps of the place ----

  // Every thing that has a -light.png is a lamp, with the pools it throws on
  // the ground. A lit window is on one of the two walls that face us: left of
  // the front corner of the drawing, the wall that runs up to the left;
  // right of it, the other. Its pool lies on the ground in front of that
  // wall, unless the window is upstairs. What stands on a point, a lantern,
  // throws one pool around its foot, a little to the side its lamp hangs on.
  lampsOf(catalog) {
    const view = this.view;
    for (const item of view.standing) {
      const thing = item.thing;
      const light = thing && !thing.gone && thing.traits.light && view.art.get(thing.traits.light);
      if (!light) continue;
      const traits = thing.traits;
      const [ax, ay] = thing.anchor;
      const swap = thing.flipped; // a drawing turned over has its two ground axes exchanged
      const foot = traits.footprint && (swap ? [traits.footprint[1], traits.footprint[0]] : traits.footprint);
      item.lamps = [];
      // A drawing whose -light.png holds a fire as well as windows ("fire":
      // the part of it that is the fire) is two lamps: the fire burns while
      // someone works at it, the windows when someone is in.
      const all = this.lampsIn(light);
      const box = traits.fire;
      const inFire = lit => Boolean(box) && lit.x >= box[0] && lit.x <= box[2] && lit.y >= box[1] && lit.y <= box[3];
      const kinds = box ? [{fire: true, windows: all.filter(inFire)}, {fire: false, windows: all.filter(lit => !inFire(lit))}] : [{fire: false, windows: all}];
      for (const {fire, windows} of kinds) {
        if (box && !windows.length) continue;
        const image = box ? partOf(light, box, fire) : light;
        const lamp = {
          item, image, windows, fire, bare: this.plates(image).bare,
          day: traits.footprint ? INDOORS : LANTERN, // how strong its pool is once the day is back
          glow: 0,  // how far it is lit, 0 to 1
          now: 0,   // the same, with its flicker: how much light it gives
          shine: 0, // and how much of its -light.png shows
          flicker: (!box || fire ? traits.flicker : undefined) ?? (traits.footprint ? 0.04 : 0.16),
          catches: fire ? CATCH[1] : CATCH[0], // seconds for it to take, and to die
          seed: item.seed * 7.7 + (fire ? 2.3 : 0),
          turn: 0, // its place in the round of the evening
          out: 0   // and in that of the morning
        };
        item.lamps.push(lamp);
        this.lamps.push(lamp);
        for (const lit of foot ? windows : windows.slice(0, 1)) {
          const dx = lit.x - ax;
          let x = 0, y = 0, outX = 0, outY = 0, high, r;
          if (foot) {
            if (dx < 0) {
              x = Math.max(foot[0], dx / (2 * HALF_W));
              outY = OUT;
            } else {
              y = Math.max(foot[1], -dx / (2 * HALF_W));
              outX = OUT;
            }
            high = ay - Math.abs(dx) / 2 - lit.y;
            r = Math.max(1, Math.min(1.7, 0.8 + lit.size / 120));
          } else {
            x = dx / (4 * HALF_W);
            y = -x;
            high = ay - lit.y;
            r = Math.max(1.3, Math.min(2.3, 0.7 + lit.size / 160 + high / 300));
          }
          const power = Math.max(0, Math.min(1, (UPSTAIRS[1] - high) / (UPSTAIRS[1] - UPSTAIRS[0])));
          if (power < 0.05) continue;
          const pool = {
            lamp, r, power,
            x: thing.x + (swap ? y + outY : x + outX),
            y: thing.y + (swap ? x + outX : y + outY),
            z: thing.z
          };
          [pool.px, pool.py] = project(pool.x, pool.y, pool.z);
          this.pools.push(pool);
        }
      }
    }
    // The lamplighter's round: the same every evening, and in no order one could guess.
    const round = this.lamps.slice().sort((a, b) => hash(a.item.thing) - hash(b.item.thing));
    round.forEach((lamp, n) => { lamp.turn = (n + 0.5) / round.length; });
    // In the morning the round is another, and it leaves out the lamps the
    // place calls late ("late": true): those are put out after all the
    // others, a house before the lantern at its door.
    const late = lamp => lamp.item.thing.late;
    const morning = round.filter(lamp => !late(lamp)).sort((a, b) => (a.turn * 7.3) % 1 - (b.turn * 7.3) % 1);
    const share = round.some(late) ? ROUND : 1;
    morning.forEach((lamp, n) => { lamp.out = share * (n + 0.5) / morning.length; });
    const last = round.filter(late).sort((a, b) => Boolean(b.item.thing.traits.footprint) - Boolean(a.item.thing.traits.footprint));
    last.forEach((lamp, n) => { lamp.out = 1 - LAST * (last.length - 1 - n); });
  }

  // What each thing receives of each lamp. This never changes, so it is
  // worked out once. A small thing takes the light that falls where it
  // stands, evenly. A large one, a house or a tree, is lit around its own
  // windows, and around the pool of any lamp that stands before it or beside
  // it; never by one behind it, since that side is not the one we see.
  reach() {
    const view = this.view;
    const ownGlow = new Map();
    for (const item of view.standing) {
      const thing = item.thing;
      if (!thing || thing.gone) continue;
      const base = thing.traits.footprint;
      const built = Boolean(base) && !thing.traits.floats && (base[2] - base[0]) * (base[3] - base[1]) >= ROOFED;
      item.plates = this.plates(item.image, built);
      // A building is inked heavily enough to hold in the dark; the rest may need the pen.
      item.lines = built ? null : this.linesOf(item.image);
      if (!item.shape) {
        const received = new Map();
        for (const pool of this.pools) {
          const share = pool.power * fall(Math.hypot(pool.x - thing.x, pool.y - thing.y) / pool.r);
          if (share > 0.04) received.set(pool.lamp, Math.min(1, (received.get(pool.lamp) || 0) + share));
        }
        item.lit = [...received].map(([lamp, share]) => ({lamp, share}));
        continue;
      }
      item.glows = [];
      const {w, h} = item.plates;
      const kx = w / item.image.naturalWidth, ky = h / item.image.naturalHeight;
      const plate = paint => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const pen = canvas.getContext('2d');
        pen.globalCompositeOperation = 'lighter';
        paint((x, y, r, strength) => {
          const glow = pen.createRadialGradient(0, 0, 0, 0, 0, r);
          for (let n = 0; n <= 5; n++) glow.addColorStop(n / 5, `rgba(0,255,0,${Math.min(1, strength * fall(n / 5))})`);
          pen.fillStyle = glow;
          pen.setTransform(kx, 0, 0, ky * LOW, x * kx, y * ky);
          pen.fillRect(-r, -r, 2 * r, 2 * r);
          pen.setTransform(1, 0, 0, 1, 0, 0);
        });
        // Only the drawing itself is lit, not the air around it.
        pen.globalCompositeOperation = 'destination-in';
        pen.drawImage(item.plates.bare, 0, 0);
        return canvas;
      };
      for (const lamp of item.lamps || []) {
        // Around its own windows: the same for every house of its kind.
        const key = lamp.fire ? lamp.image : item.image;
        let own = ownGlow.get(key);
        if (!own) {
          // The light of a window falls on the wall beside it and below it.
          own = plate(glow => { for (const lit of lamp.windows) glow(lit.x, lit.y + 0.3 * lit.size, 70 + 1.5 * lit.size, 1.1); });
          ownGlow.set(key, own);
        }
        // A lit patch on a curtain lights the wall like a window: not once
        // the curtain has been taken in (people.js). That plate is made
        // when it is first needed.
        const onCloth = (lit, cloths) => cloths.some(cloth => lit.x >= cloth.x && lit.x <= cloth.x + cloth.w && lit.y >= cloth.y && lit.y <= cloth.y + cloth.h);
        const without = cloths => plate(glow => {
          for (const lit of lamp.windows) if (!onCloth(lit, cloths)) glow(lit.x, lit.y + 0.3 * lit.size, 70 + 1.5 * lit.size, 1.1);
        });
        item.glows.push({lamp, plate: own, without, plain: null});
      }
      const {x0, y0, x1, y1} = item.box;
      for (const lamp of this.lamps) {
        if (item.lamps?.includes(lamp)) continue;
        const reaching = this.pools.filter(pool => {
          if (pool.lamp !== lamp || (pool.x < x1 - 0.15 && pool.y < y1 - 0.15)) return false;
          const far = Math.hypot(pool.x - Math.max(x0, Math.min(x1, pool.x)), pool.y - Math.max(y0, Math.min(y1, pool.y)));
          return pool.power * fall(far / pool.r) > 0.04;
        });
        if (!reaching.length) continue;
        item.glows.push({lamp, plate: plate(glow => {
          for (const pool of reaching) {
            const x = item.flipped ? item.right - pool.px : pool.px - item.left;
            glow(x, pool.py - GLOW - item.top, pool.r * Math.SQRT2 * HALF_W, pool.power);
          }
        })});
      }
    }
  }

  // ---- The ground ----

  // How much of the dark each piece of the ground takes, drawn once for the
  // whole place, FINE times smaller than the art. Where the sea moves, it is
  // left open: the view turns the water black itself (render.js), with its
  // waves in white, and no dot must fall on those.
  groundMap(catalog) {
    const view = this.view;
    const left = Math.min(...view.ground.map(item => item.left)), top = Math.min(...view.ground.map(item => item.top));
    const right = Math.max(...view.ground.map(item => item.right)), bottom = Math.max(...view.ground.map(item => item.bottom));
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((right - left) / FINE);
    canvas.height = Math.ceil((bottom - top) / FINE);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1 / FINE, 0, 0, 1 / FINE, -left / FINE, -top / FINE);
    const red = share => `rgb(${Math.round(255 * Math.min(1, share))},0,0)`;
    const grow = FINE / 2; // tiles overlap by a hair, to leave no seam between them
    for (const item of view.ground) {
      const {slab} = item;
      const tone = STREET * (catalog.grounds[slab.tile.ground]?.tone ?? 1);
      const [ax, ay] = project(slab.x0, slab.y0, slab.h), [bx, by] = project(slab.x1, slab.y0, slab.h);
      const [cx, cy] = project(slab.x1, slab.y1, slab.h), [dx, dy] = project(slab.x0, slab.y1, slab.h);
      ctx.beginPath();
      ctx.moveTo(ax, ay - grow);
      ctx.lineTo(bx + 2 * grow, by);
      ctx.lineTo(cx, cy + grow);
      ctx.lineTo(dx - 2 * grow, dy);
      ctx.closePath();
      if (view.tide && item.water) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        continue;
      }
      ctx.fillStyle = red(item.water ? 1 : tone);
      ctx.fill();
      for (const face of slab.faces) {
        const held = STREET * (catalog.grounds[slab.tile.wall || slab.tile.ground]?.tone ?? 1);
        ctx.beginPath();
        facePath(ctx, face);
        ctx.fillStyle = red(held * (face.side === 'sw' ? SHADED : 1));
        ctx.fill();
      }
    }
    return {canvas, left, top};
  }

  // The side of a cell of dots, in source pixels, for a view that shows a
  // source pixel on "scale" pixels of the screen. When the camera has stepped
  // so far back that the screen could not hold the dots, a coarser tone is
  // used, twice or four times as wide: its dots fall on dots of the fine one.
  cell(scale) {
    return CELL * 2 ** Math.max(0, Math.ceil(Math.log2(FINEST / (CELL * scale))));
  }

  // ---- The sea ----

  // What the view fills the sea with, in "difference", to turn it over: the
  // same dots as on the land, in white, so that the water goes black dot by
  // dot and its ripples come out white; at night, plain white, and the sea is
  // black all over. "k" is how many pixels a source pixel takes where it is drawn.
  inversion(ctx, k) {
    const level = Math.round(this.hours.sea * 64) / 64;
    if (level >= 1) return '#fff';
    const side = this.cell(this.view.scale) * k;
    const n = Math.max(4, Math.round(side));
    let tile = this.tile;
    if (!tile || tile.level !== level || tile.n !== n) {
      const canvas = tile?.canvas || document.createElement('canvas');
      if (canvas.width !== n) canvas.width = canvas.height = n;
      const pen = canvas.getContext('2d');
      const picture = pen.createImageData(n, n);
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          let inside = 0;
          for (let j = 0; j < 3; j++) {
            for (let i = 0; i < 3; i++) {
              if (screenAt((x + (i + 0.5) / 3) / n, (y + (j + 0.5) / 3) / n) < level) inside++;
            }
          }
          picture.data.set([255, 255, 255, Math.round(255 * inside / 9)], (y * n + x) * 4);
        }
      }
      pen.putImageData(picture, 0, 0);
      tile = this.tile = {canvas, level, n, pattern: ctx.createPattern(canvas, 'repeat')};
    }
    tile.pattern.setTransform(new DOMMatrix().scale(side / n));
    return tile.pattern;
  }

  // ---- Every frame ----

  // Whether a lamp should be lit now. By the clock, each at its own minute
  // of the evening and of the morning; unless the people of the place have
  // a say (people.js). A fire burns while someone tends it. A lantern is lit
  // by hand, and burns from then until its minute of the morning. A house
  // that is someone's has its windows lit, at the hours windows are lit,
  // when they are in.
  wanted(lamp) {
    const thing = lamp.item.thing;
    if (lamp.fire && thing.burning !== undefined) return thing.burning;
    if (thing.kindled !== undefined) return this.hours.burning(thing.kindled, lamp.out);
    const lit = this.hours.lit(lamp.turn, lamp.out);
    return thing.occupied === undefined ? lit : lit && thing.occupied;
  }

  // Light the lamps whose minute has come, put out those whose time is over,
  // and let the flames move.
  update(dt) {
    this.time += dt;
    const t = this.time;
    for (const lamp of this.lamps) {
      const target = this.wanted(lamp) ? 1 : 0;
      if (!this.begun) lamp.glow = target;
      else if (lamp.glow !== target) {
        // A wick catches in a moment, and a little unsteadily; a fire takes longer.
        lamp.glow += (target - lamp.glow) * (1 - Math.exp(-dt / (lamp.catches * (target ? 1 : 2))));
        if (Math.abs(target - lamp.glow) < 0.01) lamp.glow = target;
      }
      lamp.dip = this.calm ? 0 : 0.5 + 0.28 * Math.sin(t * 10.7 + lamp.seed) + 0.14 * Math.sin(t * 24.5 + lamp.seed * 1.7) + 0.08 * Math.sin(t * 57 + lamp.seed * 2.9);
      lamp.now = lamp.glow * (1 - lamp.flicker * lamp.dip);
      lamp.shine = lamp.glow * (1 - 0.6 * lamp.flicker * lamp.dip);
    }
    this.begun = true;
  }

  // How much lamplight falls on a point of the ground, now.
  lightAt(x, y) {
    let sum = 0;
    for (const pool of this.lit) sum += pool.lamp.now * pool.power * fall(Math.hypot(pool.x - x, pool.y - y) / pool.r);
    return Math.min(1, sum);
  }

  // Print the dots for this frame. "order" is what the view has just drawn
  // over the ground, back to front, and "words" the sounds it lettered over
  // all of it; (ox, oy) is where the world's origin is on the canvas.
  draw(order, ox, oy, words) {
    const view = this.view;
    const dark = this.hours.dark;
    if (this.canvas.width !== view.canvas.width || this.canvas.height !== view.canvas.height) {
      this.canvas.width = view.canvas.width;
      this.canvas.height = view.canvas.height;
      this.printed = false;
    }
    const gl = this.gl;
    if (!gl) return;
    // By day there is nothing to print, unless a lamp is still lit.
    if (dark <= 0 && !this.lamps.some(lamp => lamp.now >= 0.01)) {
      if (this.printed) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.printed = false;
      }
      return;
    }
    const {width, height} = this.canvas;
    const scale = view.scale;

    // The shade: a grid that keeps its place in the world while the camera
    // moves, so that the edge of a shadow does not shimmer.
    const gx = Math.floor(-ox / GRID), gy = Math.floor(-oy / GRID);
    const cols = Math.ceil(width / GRID) + 2, rows = Math.ceil(height / GRID) + 2;
    for (const canvas of [this.shade, this.under]) {
      if (canvas.width !== cols || canvas.height !== rows) {
        canvas.width = cols;
        canvas.height = rows;
      }
    }
    const ctx = this.pen;
    const k = scale / GRID;
    const left = gx / k, top = gy / k, right = left + cols / k, bottom = top + rows / k;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cols, rows);
    ctx.setTransform(k, 0, 0, k, -gx, -gy);

    // The light that lamps throw on walls and things belongs to the dark: by
    // day it is in the drawing already, in the -light.png.
    this.sunk = Math.min(1, dark / SUNK);

    // The ground, and on it the pools of the lamps and Kurai's own.
    const map = this.map;
    ctx.drawImage(map.canvas, map.left, map.top, map.canvas.width * FINE, map.canvas.height * FINE);
    ctx.globalCompositeOperation = 'lighter';
    const lit = this.lit;
    lit.length = 0;
    for (const pool of this.pools) {
      const lamp = pool.lamp;
      if (lamp.now < 0.01) continue;
      lit.push(pool);
      const rx = pool.r * Math.SQRT2 * HALF_W * (1 - 0.5 * lamp.flicker * lamp.dip), ry = rx / 2;
      if (pool.px + rx < left || pool.px - rx > right || pool.py + ry < top || pool.py - ry > bottom) continue;
      // By night a lamp gives all its light; by day, what the sun leaves of it.
      ctx.globalAlpha = Math.min(1, lamp.glow * pool.power) * (dark + (1 - dark) * lamp.day);
      ctx.drawImage(this.warm, pool.px - rx, pool.py - ry, 2 * rx, 2 * ry);
    }
    ctx.globalAlpha = HALO;
    const leads = order.filter(item => item.led);
    for (const item of leads) {
      const rx = OWN * Math.SQRT2 * HALF_W;
      ctx.drawImage(this.cool, item.x - rx, item.y - rx / 2, 2 * rx, rx);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // Then everything that stands on it, as the view drew it. A wall of the
    // ground that was drawn again, over whoever walks behind it, has the
    // ground put back on it as it was before anything stood there.
    if (order.some(item => item.slab)) this.underPen.drawImage(this.shade, 0, 0);
    const over = []; // where something has been painted over the ground
    for (const item of order) {
      if (item.slab) {
        if (over.some(box => box.left < item.right && box.right > item.left && box.top < item.bottom && box.bottom > item.top)) this.shadeSlab(ctx, item);
        continue;
      }
      if (item.thing) this.shadeThing(ctx, item);
      else if (item.led) this.shadeWalker(ctx, item);
      else if (item.actor) this.shadeVillager(ctx, item, leads);
      else if (item.image) this.shadeSprite(ctx, item);
      else continue;
      over.push(item);
    }
    // A sound is read, by night as by day: no dot on its letters.
    for (const word of words) {
      if (word.seen) this.shadeWord(ctx, word, GRID / scale);
    }

    // The dots.
    const side = this.cell(scale) * scale;
    const frac = n => n - Math.floor(n);
    gl.viewport(0, 0, width, height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, this.shade);
    gl.uniform2f(this.uniforms.size, width, height);
    gl.uniform4f(this.uniforms.grid, ox + gx * GRID, oy + gy * GRID, cols * GRID, rows * GRID);
    gl.uniform3f(this.uniforms.lattice, side, frac(-ox / side), frac(-oy / side));
    gl.uniform1f(this.uniforms.dark, dark);
    gl.uniform1f(this.uniforms.day, 1 - dark);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.printed = true;
  }

  shadeThing(ctx, item) {
    const {image, plates} = item;
    const w = image.naturalWidth, h = image.naturalHeight;
    let left = item.left;
    if (item.flipped) {
      ctx.save();
      ctx.scale(-1, 1);
      left = -item.right;
    }
    ctx.globalAlpha = item.shown;
    ctx.drawImage(plates.tone, left, item.top, w, h);
    // Its lit windows are light itself: no dot on them.
    for (const lamp of item.lamps || []) {
      if (lamp.glow <= 0.01) continue;
      ctx.globalAlpha = item.shown * lamp.glow;
      ctx.drawImage(lamp.bare, left, item.top, w, h);
    }
    ctx.globalCompositeOperation = 'lighter';
    if (item.glows) {
      for (const glow of item.glows) {
        if (glow.lamp.now < 0.01) continue;
        ctx.globalAlpha = item.shown * glow.lamp.now * this.sunk;
        const bare = glow.without && item.parts && item.thing.hung < 0.5;
        if (bare && !glow.plain) glow.plain = glow.without(item.parts.cloth);
        ctx.drawImage(bare ? glow.plain : glow.plate, left, item.top, w, h);
      }
    } else {
      let sum = 0;
      for (const {lamp, share} of item.lit) sum += lamp.now * share;
      if (sum > 0.02) {
        ctx.globalAlpha = item.shown * Math.min(1, sum) * this.sunk;
        ctx.drawImage(plates.warm, left, item.top, w, h);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    // A curtain that has been taken in: what it hung on takes the dark as
    // the drawing behind it does, not as the cloth did, and an open doorway
    // holds none of the light of the windows beside it.
    if (item.parts && item.thing.hung < 0.5) {
      ctx.globalAlpha = item.shown;
      for (const cloth of item.parts.cloth) ctx.drawImage(this.plates(cloth.under, true).tone, left + cloth.x, item.top + cloth.y, cloth.w, cloth.h);
    }
    ctx.globalAlpha = 1;
    if (item.flipped) ctx.restore();
  }

  // Kurai: a light of their own, around the body, over whatever is behind;
  // then the body itself, which no dot touches.
  shadeWalker(ctx, {actor, pose, x, y}) {
    // The cell of the pose, which is not always the walker's square: the
    // angler's is 800 × 592, with its own ground point (ART.md, Fishing).
    const columns = pose.columns || actor.look.columns;
    const anchor = pose.anchor || actor.look.anchor;
    const [wide, tall] = pose.size || cellOf(actor.look);
    const sheet = this.view.art.get(pose.image);
    const plates = this.plates(sheet);
    // The light is about the body, whatever is held out from it.
    const r = actor.look.anchor[1] * 0.8;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = HALO;
    ctx.drawImage(this.cool, x - r, y - actor.look.anchor[1] * 0.45 - r, 2 * r, 2 * r);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const kx = plates.w / sheet.naturalWidth, ky = plates.h / sheet.naturalHeight;
    ctx.save();
    ctx.translate(x, y);
    if (pose.mirrored) ctx.scale(-1, 1);
    ctx.drawImage(plates.bare, wide * (pose.cell % columns) * kx, tall * Math.floor(pose.cell / columns) * ky, wide * kx, tall * ky, -anchor[0], -anchor[1], wide, tall);
    ctx.restore();
  }

  // Someone of the village: the dark falls on them as on a barrel or a
  // boat, their apron stays red, and a lamp near them lights them. Kurai's
  // own light reaches whoever stands close enough to be spoken to.
  shadeVillager(ctx, {actor, pose, x, y}, leads) {
    const {anchor} = actor.look;
    const [wide, tall] = cellOf(actor.look);
    const columns = pose.columns || actor.look.columns;
    const lamp = this.lightAt(actor.x, actor.y) * this.sunk;
    let own = 0;
    for (const lead of leads) own = Math.max(own, 1.3 * fall(Math.hypot(lead.actor.x - actor.x, lead.actor.y - actor.y) / SHARED));
    const seen = pose.alpha ?? 1; // less in a doorway
    const image = this.view.art.get(pose.image);
    const plates = this.plates(image);
    const kx = plates.w / (image.naturalWidth || image.width), ky = plates.h / (image.naturalHeight || image.height);
    const [nx, ny] = pose.nudge || [0, 0];
    const cut = [wide * (pose.cell % columns) * kx, tall * Math.floor(pose.cell / columns) * ky, wide * kx, tall * ky, nx - anchor[0], ny - anchor[1], wide, tall];
    ctx.save();
    ctx.translate(x, y);
    if (pose.mirrored) ctx.scale(-1, 1);
    ctx.globalAlpha = seen;
    ctx.drawImage(plates.tone, ...cut);
    if (own > 0.02) {
      ctx.globalAlpha = seen * Math.min(1, own);
      ctx.drawImage(plates.bare, ...cut);
    }
    // What they carry that is too thin to hold under the dots (the
    // lamplighter's pole) is kept clear of them.
    const kept = pose.kept && this.view.art.get(pose.kept);
    if (kept) {
      ctx.globalAlpha = seen;
      ctx.drawImage(this.plates(kept).bare, ...cut);
    }
    if (lamp > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = seen * Math.min(1, lamp);
      ctx.drawImage(plates.warm, ...cut);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // An animal, a puff of smoke, a leaf: its own tone, and the lamplight of
  // the spot it is at.
  shadeSprite(ctx, sprite) {
    const image = sprite.image;
    const plates = this.plates(image);
    const kx = plates.w / (image.naturalWidth || image.width), ky = plates.h / (image.naturalHeight || image.height);
    const size = sprite.size || 1;
    const alpha = sprite.alpha ?? 1;
    const cut = [sprite.sx * kx, sprite.sy * ky, sprite.w * kx, sprite.h * ky, -sprite.ax, -sprite.ay, sprite.w, sprite.h];
    ctx.save();
    if (sprite.floor !== undefined) {
      // As much of it as the view drew.
      ctx.beginPath();
      ctx.rect(sprite.left - 8, sprite.floor - 4096, sprite.right - sprite.left + 16, 4096);
      ctx.clip();
    }
    ctx.translate(sprite.px, sprite.py);
    if (sprite.turn) ctx.rotate(sprite.turn);
    ctx.scale(sprite.mirrored ? -size : size, size * (sprite.flat || 1));
    ctx.globalAlpha = alpha;
    // What is Kurai's, the float, the catch, the bag, is kept as clear of
    // the dots as Kurai is.
    ctx.drawImage(sprite.bare ? plates.bare : plates.tone, ...cut);
    const light = sprite.bare ? 0 : this.lightAt(sprite.x, sprite.y) * this.sunk;
    if (light > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * light;
      ctx.drawImage(plates.warm, ...cut);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // A word: its letters bare, and the paper bare a little way around them,
  // "margin" source pixels of the picture.
  shadeWord(ctx, word, margin) {
    const image = word.image;
    const plates = this.plates(image);
    const m = margin / word.shown;
    ctx.save();
    ctx.translate(word.px, word.py);
    ctx.rotate(word.turn);
    ctx.scale(word.shown, word.shown);
    ctx.globalAlpha = word.alpha;
    for (const [dx, dy] of AROUND) ctx.drawImage(plates.bare, dx * m - word.ax, dy * m - word.ay, image.naturalWidth, image.naturalHeight);
    ctx.restore();
  }

  shadeSlab(ctx, {slab}) {
    const h = slab.h;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(...project(slab.x0, slab.y0, h));
    ctx.lineTo(...project(slab.x1, slab.y0, h));
    ctx.lineTo(...project(slab.x1, slab.y1, h));
    ctx.lineTo(...project(slab.x0, slab.y1, h));
    ctx.closePath();
    for (const face of slab.faces) facePath(ctx, face);
    ctx.clip();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.under, 0, 0);
    ctx.restore();
  }

  // ---- The dots themselves ----

  setUp() {
    const gl = this.canvas.getContext('webgl', {alpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false});
    if (!gl) {
      console.info('No WebGL here: the night will come without its dots');
      return;
    }
    const precise = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision > 0;
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    };
    const program = gl.createProgram();
    try {
      gl.attachShader(program, compile(gl.VERTEX_SHADER, 'attribute vec2 corner; void main() { gl_Position = vec4(corner, 0.0, 1.0); }'));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `
        precision ${precise ? 'highp' : 'mediump'} float;
        uniform sampler2D shade;
        uniform vec2 size;     // of the screen
        uniform vec4 grid;     // where the shade lies on it, and how large
        uniform vec3 lattice;  // the side of a cell of dots on the screen, and where the lattice starts
        uniform float dark;
        uniform float day;
        void main() {
          vec2 at = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
          vec3 here = texture2D(shade, (at - grid.xy) / grid.zw).rgb;
          float night = dark * here.r * (1.0 - min(1.0, here.g + here.b));
          // By day a lamp still lit prints its pool on the ground, and nowhere
          // else: dots that are largest near the lamp, where the night has none.
          float glow = day * smoothstep(${NEAR[0].toFixed(3)}, ${NEAR[1].toFixed(3)}, here.g) * step(0.02, here.r);
          float tone = night + ${DAYLIT.toFixed(3)} * glow;
          vec2 cell = at / lattice.x + lattice.yz;
          float screen = 0.5 - 0.25 * (cos(6.2831853 * (cell.x + cell.y)) + cos(6.2831853 * (cell.x - cell.y)));
          // The edge of a dot is one pixel soft.
          float soft = clamp(1.1 / lattice.x, 0.02, 0.5);
          float ink = smoothstep(-soft, soft, tone * (1.0 + 2.0 * soft) - soft - screen);
          // Near a lamp the dots are printed in red-orange, while they are small.
          vec3 colour = mix(vec3(${INK}), vec3(${VERMILION}), smoothstep(0.12, 0.26, here.g) * (1.0 - smoothstep(0.37, 0.5, night)));
          colour = mix(colour, vec3(${EMBER}), glow / max(glow + night, 0.001));
          gl_FragColor = vec4(colour * ink, ink);
        }`));
    } catch (error) {
      console.info(`The dots of the night could not be made: ${error.message}`);
      return;
    }
    gl.bindAttribLocation(program, 0, 'corner');
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    this.uniforms = Object.fromEntries(['size', 'grid', 'lattice', 'dark', 'day'].map(name => [name, gl.getUniformLocation(program, name)]));
    this.gl = gl;
    this.printed = true; // whatever is on the canvas, clear it at the next frame of day
  }
}

// Values on a grid, each replaced by the mean of those within "reach" of it
// along one way: "step" from one to the next, "count" of them in each of the
// "lines", "line" from one line to the next. Twice, across and down, it is
// the mean over a square.
function boxed(from, step, count, lines, line, reach) {
  const to = new Float32Array(from.length);
  for (let n = 0; n < lines; n++) {
    let sum = 0;
    for (let k = -reach; k < count + reach; k++) {
      if (k + reach < count) sum += from[n * line + (k + reach) * step];
      if (k - reach - 1 >= 0) sum -= from[n * line + (k - reach - 1) * step];
      if (k >= 0 && k < count) to[n * line + k * step] = sum / (2 * reach + 1);
    }
  }
  return to;
}

// A drawing made FINE times smaller, by halves, so that every pixel of it
// counts: its pixels, and how many source pixels each stands for.
function small(image) {
  const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
  let from = image, w = width, h = height;
  for (let size = FINE; size > 1; size /= 2) {
    const half = document.createElement('canvas');
    half.width = Math.max(1, Math.ceil(w / 2));
    half.height = Math.max(1, Math.ceil(h / 2));
    const pen = half.getContext('2d', {willReadFrequently: size === 2});
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(from, 0, 0, w, h, 0, 0, half.width, half.height);
    if (from !== image) from.width = 0;
    from = half;
    w = half.width;
    h = half.height;
  }
  const data = from.getContext('2d').getImageData(0, 0, w, h).data;
  from.width = 0;
  return {w, h, data, fine: [width / w, height / h]};
}

// A round pool of light, to be drawn as large and as flat as needed: white
// paper at its heart, then less and less. "rgb" is the channel of the shade
// it adds to.
function spot(rgb) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const pen = canvas.getContext('2d');
  const glow = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (let n = 0; n <= 10; n++) glow.addColorStop(n / 10, `rgba(${rgb},${fall(n / 10)})`);
  pen.fillStyle = glow;
  pen.fillRect(0, 0, 64, 64);
  return canvas;
}

// The outline of a wall of the ground, added to the path being drawn.
function facePath(ctx, face) {
  const [ax, ay] = project(face.x0, face.y0, face.top);
  const [bx, by] = project(face.x1, face.y1, face.top);
  const drop = (face.top - face.bottom) * LEVEL;
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineTo(bx, by + drop);
  ctx.lineTo(ax, ay + drop);
  ctx.closePath();
}

// A number from 0 to 1 that depends only on where a thing stands.
function hash(thing) {
  const n = Math.sin(thing.x * 127.1 + thing.y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

// A part of a -light.png on a canvas of its own: what lies in the rectangle
// "box" of it, [left, top, right, bottom], or everything but that.
function partOf(image, [x0, y0, x1, y1], inside) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const pen = canvas.getContext('2d');
  pen.drawImage(image, 0, 0);
  if (inside) {
    pen.globalCompositeOperation = 'destination-in';
    pen.fillRect(x0, y0, x1 - x0, y1 - y0);
  } else {
    pen.clearRect(x0, y0, x1 - x0, y1 - y0);
  }
  return canvas;
}
