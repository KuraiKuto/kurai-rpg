// A place, as the game knows it: built from the JSON of data/places, with no
// drawing in it. It answers four questions. What is the ground here, and how
// high? What stands where? Who lives here, and where do they work? Where does
// a walker end up when it tries to move?

import {oriented} from '../editor/orientation.js';
import {SIDES, LEVEL, HALF_H} from './iso.js';

const BIT = {se: 1, sw: 2, nw: 4, ne: 8};
const EPSILON = 1e-6;

export class Place {
  constructor(data, catalog) {
    this.name = data.name || '';
    this.start = data.start || {x: 0.5, y: 0.5};

    // The ground is a grid of letters, each standing for a kind of tile. A
    // large place can keep its relief apart, in a second grid of the same
    // size: "levels" gives the height of each tile, added to that of its kind.
    const {legend, rows, levels} = data.ground;
    this.height = rows.length;
    this.width = Math.max(...rows.map(row => row.length));
    this.tiles = new Array(this.width * this.height).fill(null);
    const lift = (x, y) => {
      if (!levels) return 0;
      const letter = levels.rows[y]?.[x];
      if (!(letter in levels.legend)) throw new Error(`Level row ${y} uses "${letter}", which its legend does not define`);
      return levels.legend[letter];
    };
    rows.forEach((row, y) => {
      [...row].forEach((letter, x) => {
        if (!(letter in legend)) throw new Error(`Ground row ${y} uses "${letter}", which the legend does not define`);
        const kind = legend[letter];
        if (!kind) return;
        const stairs = kind.stairs || null;
        if (stairs && !(SIDES[stairs.up] && Number.isInteger(stairs.rise) && stairs.rise > 0)) {
          throw new Error(`Stairs "${letter}" need "up" (se, sw, nw or ne) and a whole "rise"`);
        }
        this.tiles[y * this.width + x] = {
          x, y,
          ground: kind.ground || null,
          wall: kind.wall || null, // the ground whose walls hold this tile up, when not its own
          level: (kind.level || 0) + lift(x, y),
          walk: kind.walk !== false,
          stairs,
          slabs: null
        };
      });
    });

    // The lowest ground anyone can stand on.
    this.lowest = this.tiles.reduce((low, tile) => tile?.walk ? Math.min(low, tile.level) : low, 0);

    // Every tile is one flat slab, or one slab per step. Slabs are what gets
    // drawn, and what an actor stands on.
    this.slabs = [];
    for (const tile of this.tiles) {
      if (!tile) continue;
      tile.slabs = slabsOf(tile);
      this.slabs.push(...tile.slabs);
    }
    this.slabs.sort((a, b) => (a.tile.x + a.tile.y) - (b.tile.x + b.tile.y) || (a.x0 + a.y0) - (b.x0 + b.y0));
    for (const slab of this.slabs) {
      slab.faces = this.facesOf(slab);
      slab.hides = this.canHide(slab);
    }

    // Which sides of each tile cannot be crossed.
    this.blocked = new Uint8Array(this.width * this.height);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        let bits = 0;
        for (const side in SIDES) if (!this.canCross(x, y, side)) bits |= BIT[side];
        this.blocked[y * this.width + x] = bits;
      }
    }

    // Lookouts: standing in the rectangle "from", the camera steps back until
    // it shows the rectangle "shows", or the whole place for "everything".
    this.lookouts = data.lookouts || [];

    // Where one can fish: standing in the rectangle "from", a line can be
    // cast on the water around it (fishing.js).
    this.fishing = data.fishing || [];

    // Things standing in the place, and the solid shapes they bring.
    this.things = [];
    this.solids = [];
    this.owner = new Map(); // solid shape → the thing it is part of
    for (const entry of data.things || []) {
      const kind = oriented(catalog.things[entry.kind], entry.flipped);
      if (!kind) throw new Error(`The place has a "${entry.kind}", which the catalog does not define`);
      const z = entry.level ?? this.groundAt(entry.x, entry.y) ?? 0;
      const [fx0, fy0, fx1, fy1] = kind.footprint || [0, 0, 0, 0];
      const tall = kind.flat ? 0 : kind.height ?? kind.anchor[1] / LEVEL;
      const thing = {
        kind: entry.kind, flipped: entry.flipped,
        late: Boolean(entry.late), // a lamp that is among the last put out in the morning
        traits: kind, // what the catalog says of it, turned as it is
        image: kind.image,
        anchor: kind.anchor,
        x: entry.x, y: entry.y, z,
        box: {x0: entry.x + fx0, y0: entry.y + fy0, x1: entry.x + fx1, y1: entry.y + fy1, z0: z, z1: z + tall}
      };
      this.things.push(thing);
      // The place remembers which thing each solid shape belongs to, so that
      // a walker can be told what it bumped into.
      for (const shape of kind.solid || []) {
        let solid;
        if (shape.circle) {
          const [dx, dy, r] = shape.circle;
          solid = {x: entry.x + dx, y: entry.y + dy, r};
        } else if (shape.box) {
          const [x0, y0, x1, y1] = shape.box;
          solid = {x0: entry.x + x0, y0: entry.y + y0, x1: entry.x + x1, y1: entry.y + y1};
        } else continue;
        this.solids.push(solid);
        this.owner.set(solid, thing);
      }
    }

    // Spots people walk to, by name: {x, y, facing}, or a list of them when
    // there is room for more than one.
    this.spots = data.spots || {};

    // The people of the place, each at their work: "who" is one of the
    // actors of the catalog, (x, y) where their feet are, "flipped" when they
    // work toward the left of the screen instead of the right. Nobody walks
    // through them, nor through what they work at: an anvil, a counter.
    // "home", "guests" and "day" give them a life beyond it (people.js).
    this.people = [];
    for (const entry of data.people || []) {
      const look = catalog.actors?.[entry.who];
      if (!look || !look.work) throw new Error(`The place has a "${entry.who}", who has no work in the catalog`);
      const flipped = Boolean(entry.flipped);
      const person = {
        who: entry.who, look, flipped,
        x: entry.x, y: entry.y, z: this.groundAt(entry.x, entry.y) ?? 0,
        solids: [{x: entry.x, y: entry.y, r: look.radius}], // their body first: it goes where they go
        home: entry.home || null,     // the doorstep of the house they sleep in
        guests: entry.guests || [],   // where those who come for a word stand
        day: (entry.day || []).slice().sort((a, b) => a.from - b.from) // what they do, hour by hour
      };
      person.body = person.solids[0];
      for (const shape of oriented({solid: look.work.solid}, flipped).solid || []) {
        if (!shape.circle) continue;
        const [dx, dy, r] = shape.circle;
        person.solids.push({x: entry.x + dx, y: entry.y + dy, r});
      }
      for (const solid of person.solids) {
        this.solids.push(solid);
        this.owner.set(solid, person);
      }
      this.people.push(person);
    }
  }

  tile(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height ? this.tiles[y * this.width + x] : null;
  }

  // Take a thing's solid shapes away: for what gets up and leaves, a cat or
  // a gull, which the game moves itself.
  release(thing) {
    this.solids = this.solids.filter(solid => this.owner.get(solid) !== thing);
  }

  lookoutAt(x, y) {
    return this.lookouts.find(({from}) => x >= from[0] && y >= from[1] && x < from[2] && y < from[3]) || null;
  }

  fishingAt(x, y) {
    return this.fishing.find(({from}) => x >= from[0] && y >= from[1] && x < from[2] && y < from[3]) || null;
  }

  // Height of the ground under a point, in levels, or null where there is none.
  // On stairs this is the height of the step under the point.
  groundAt(x, y) {
    const tile = this.tile(Math.floor(x), Math.floor(y));
    if (!tile) return null;
    if (!tile.stairs) return tile.level;
    const {up, rise} = tile.stairs;
    const fx = x - tile.x;
    const fy = y - tile.y;
    const along = up === 'se' ? fx : up === 'nw' ? 1 - fx : up === 'sw' ? fy : 1 - fy;
    return tile.level + Math.min(rise, Math.floor(along * rise) + 1);
  }

  // Two neighbouring tiles can be crossed when both can be walked on and they
  // meet at the same height. Stairs meet the ground at their foot and at their
  // head; their flanks only meet the flanks of the same flight.
  canCross(x, y, side) {
    const here = this.tile(x, y);
    const there = this.tile(x + SIDES[side].dx, y + SIDES[side].dy);
    if (!here || !there || !here.walk || !there.walk) return false;
    return edgeHeight(here, side) === edgeHeight(there, SIDES[side].opposite);
  }

  // Move a circle by (dx, dy) and let it slide along whatever it meets.
  // "touched", when given, is a set that receives the things it ran into.
  moveCircle(body, dx, dy, radius, touched = null) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (radius * 0.5)));
    for (let i = 0; i < steps; i++) {
      body.x += dx / steps;
      body.y += dy / steps;
      this.pushOut(body, radius, touched);
    }
  }

  // "solids" is what stands in the way: everything, unless told otherwise.
  pushOut(body, radius, touched = null, solids = this.solids) {
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      const x0 = Math.floor(body.x - radius), x1 = Math.floor(body.x + radius);
      const y0 = Math.floor(body.y - radius), y1 = Math.floor(body.y + radius);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue;
          const bits = this.blocked[y * this.width + x];
          if (bits & BIT.se) moved = pushFromBox(body, radius, x + 1, y, x + 1, y + 1) || moved;
          if (bits & BIT.sw) moved = pushFromBox(body, radius, x, y + 1, x + 1, y + 1) || moved;
          if (bits & BIT.nw) moved = pushFromBox(body, radius, x, y, x, y + 1) || moved;
          if (bits & BIT.ne) moved = pushFromBox(body, radius, x, y, x + 1, y) || moved;
        }
      }
      for (const solid of solids) {
        const hit = solid.r !== undefined
          ? pushFromBox(body, radius + solid.r, solid.x, solid.y, solid.x, solid.y)
          : pushFromBox(body, radius, solid.x0, solid.y0, solid.x1, solid.y1);
        if (!hit) continue;
        moved = true;
        if (touched) touched.add(this.owner.get(solid));
      }
      if (!moved) break;
    }
  }

  // The vertical faces a slab shows to the camera: on its south-east and
  // south-west sides, wherever the ground next to it is lower.
  facesOf(slab) {
    const faces = [];
    const tile = slab.tile;
    // South-east side: the line x = x1, cut wherever the neighbour changes height.
    const beyondX = slab.x1 + EPSILON;
    for (const [a, b] of cuts(slab.y0, slab.y1, this.tile(Math.floor(beyondX), tile.y), 'y0', 'y1')) {
      const bottom = this.groundAt(beyondX, (a + b) / 2);
      if (bottom !== null && bottom < slab.h) faces.push({side: 'se', x0: slab.x1, y0: b, x1: slab.x1, y1: a, top: slab.h, bottom});
    }
    // South-west side: the line y = y1.
    const beyondY = slab.y1 + EPSILON;
    for (const [a, b] of cuts(slab.x0, slab.x1, this.tile(tile.x, Math.floor(beyondY)), 'x0', 'x1')) {
      const bottom = this.groundAt((a + b) / 2, beyondY);
      if (bottom !== null && bottom < slab.h) faces.push({side: 'sw', x0: a, y0: slab.y1, x1: b, y1: slab.y1, top: slab.h, bottom});
    }
    // Each face runs from (x0, y0) to (x1, y1), left to right on screen.
    return faces;
  }

  // A slab can hide a walker when lower ground that can be walked on lies
  // behind it, close enough for its height to cover someone standing there.
  canHide(slab) {
    const {x, y} = slab.tile;
    const reach = tiles => Math.ceil(tiles * LEVEL / HALF_H) + 1;
    const far = reach(slab.h - this.lowest);
    for (let j = 0; j <= Math.min(y, far); j++) {
      for (let i = 0; i <= Math.min(x, far - j); i++) {
        if (i + j === 0) continue;
        const behind = this.tile(x - i, y - j);
        if (!behind || !behind.walk || behind.level >= slab.h) continue;
        if (i + j <= reach(slab.h - behind.level)) return true;
      }
    }
    return false;
  }
}

function slabsOf(tile) {
  const {x, y} = tile;
  if (!tile.stairs) return [{x0: x, y0: y, x1: x + 1, y1: y + 1, h: tile.level, tile}];
  const {up, rise} = tile.stairs;
  const slabs = [];
  for (let step = 0; step < rise; step++) {
    const a = step / rise;
    const b = (step + 1) / rise;
    const slab = {x0: x, y0: y, x1: x + 1, y1: y + 1, h: tile.level + step + 1, tile};
    if (up === 'se') { slab.x0 = x + a; slab.x1 = x + b; }
    if (up === 'nw') { slab.x0 = x + 1 - b; slab.x1 = x + 1 - a; }
    if (up === 'sw') { slab.y0 = y + a; slab.y1 = y + b; }
    if (up === 'ne') { slab.y0 = y + 1 - b; slab.y1 = y + 1 - a; }
    slabs.push(slab);
  }
  return slabs;
}

function edgeHeight(tile, side) {
  if (!tile.stairs) return tile.level;
  if (side === tile.stairs.up) return tile.level + tile.stairs.rise;
  if (side === SIDES[tile.stairs.up].opposite) return tile.level;
  return `flank ${tile.level} ${tile.stairs.rise} ${tile.stairs.up}`;
}

// The stretch from..to, cut at every slab boundary of the tile next door.
function cuts(from, to, neighbour, low, high) {
  const marks = [from, to];
  for (const slab of neighbour?.slabs || []) {
    for (const mark of [slab[low], slab[high]]) {
      if (mark > from + EPSILON && mark < to - EPSILON) marks.push(mark);
    }
  }
  marks.sort((a, b) => a - b);
  const pieces = [];
  for (let i = 0; i + 1 < marks.length; i++) {
    if (marks[i + 1] - marks[i] > EPSILON) pieces.push([marks[i], marks[i + 1]]);
  }
  return pieces;
}

// Push a circle out of a box (a segment and a point are flat boxes).
function pushFromBox(body, radius, x0, y0, x1, y1) {
  const nearX = Math.max(x0, Math.min(body.x, x1));
  const nearY = Math.max(y0, Math.min(body.y, y1));
  let dx = body.x - nearX;
  let dy = body.y - nearY;
  const distance = Math.hypot(dx, dy);
  if (distance >= radius) return false;
  if (distance > EPSILON) {
    body.x = nearX + dx / distance * radius;
    body.y = nearY + dy / distance * radius;
    return true;
  }
  // The centre is inside the box: leave by the nearest side.
  const left = body.x - x0, right = x1 - body.x, top = body.y - y0, bottom = y1 - body.y;
  const least = Math.min(left, right, top, bottom);
  if (least === left) body.x = x0 - radius;
  else if (least === right) body.x = x1 + radius;
  else if (least === top) body.y = y0 - radius;
  else body.y = y1 + radius;
  return true;
}
