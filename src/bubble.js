// What people say, lettered over the picture as a manga letters it: a bubble
// drawn with a pen, with a tail that points at whoever is speaking. Never a
// box at the bottom of the screen.
//
// The bubble is drawn on a canvas of its own, over the picture and over the
// dots of the night, so that it is bare paper at any hour. It is measured on
// the screen, not in the world: the letters are the same size on a phone as
// on a desk, and when the camera has stepped back the bubble does not shrink
// with the village.
//
// The pen is not a ruler. The outline is an oval a little squarer than an
// ellipse, a little uneven, and never twice the same: its unevenness is taken
// from the line it holds. The pen presses more here and less there, and where
// it comes round to its start it runs past it. The tail leaves the outline
// toward the head of the speaker, a little bent, and stops short of it.
//
// A bubble keeps clear of the two who are speaking when it can: over the
// speaker's head first, to one side if that would hide Kurai, and always
// whole inside the window, away from the sun and the loudspeaker in its
// corners.
//
// Someone who has turned to Kurai and has not been spoken to yet shows a
// small bubble with three dots in it: they are waiting. It can be clicked or
// tapped, and so can they. Someone who walks past shows it too, without
// stopping, and someone who is at home shows it at their door.
//
// Two of the village who have a word with each other have a bubble too, a
// small one, over whichever is speaking. What they say is their own affair:
// it is a scribble.

import {project} from './iso.js';

const SQUARE = 2.5;     // the oval: 2 is an ellipse, more is squarer
const SHAPE = 2.1;      // how many times wider than tall a bubble likes to be
const MARGIN = 10;      // pixels kept free between a bubble and the edge of the window
const GAP = 9;          // pixels between the tip of a tail and the head it points at
const TAIL = 150;       // pixels: a tail is never longer
const POP = 0.17;       // seconds for a bubble to open
const SLIDE = 12;       // how briskly a bubble moves to another side of a head, per second
const STAY = 0.12;      // of a bubble's area: another place must be this much better to move there
const AROUND = 96;      // points on an outline
const TAU = 2 * Math.PI;

// Where a bubble may sit about a head, best first: how far to the side, in
// half widths of the bubble, and which row, over the head or beside it.
const PLACES = [
  {side: 0, row: 'over', cost: 0},
  {side: 0.55, row: 'over', cost: 0.02}, {side: -0.55, row: 'over', cost: 0.02},
  {side: 1.15, row: 'over', cost: 0.05}, {side: -1.15, row: 'over', cost: 0.05},
  {side: 1, row: 'beside', cost: 0.12}, {side: -1, row: 'beside', cost: 0.12},
  {side: 0, row: 'under', cost: 0.3}
];

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

// A number from 0 to 1 that depends only on its arguments.
function noise(a, b) {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

// A number that belongs to a line of text.
function seedOf(text) {
  let seed = 7;
  for (let i = 0; i < text.length; i++) seed = (seed * 31 + text.charCodeAt(i)) % 9973;
  return seed;
}

export class Bubbles {
  // "canvas" lies over the picture; "said" is an element that says each line
  // to those who do not see the picture.
  constructor(canvas, view, said = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.view = view;
    this.said = said;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const style = getComputedStyle(canvas);
    this.paper = style.getPropertyValue('--paper').trim() || '#fbf1dd';
    this.ink = style.getPropertyValue('--ink').trim() || '#111';
    this.face = style.fontFamily; // the lettering: style.css chooses it
    this.width = 0;
    this.height = 0;
    this.ratio = 1;
    this.drawn = false;  // whether anything is on the canvas
    this.open = null;    // the bubble of the line being said
    this.waiting = null; // the three dots: {villager, age}
    this.aside = new Map(); // those who speak to each other, and for how long: villager → seconds
    this.areas = [];     // where a click or a finger speaks to someone: {left, top, right, bottom, villager}
    this.clock = 0;
    this.keep = [];      // parts of the window a bubble keeps off: the buttons in its corners
  }

  fit() {
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    if (width === this.width && height === this.height && ratio === this.ratio) return;
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.canvas.width = Math.max(1, Math.round(width * ratio));
    this.canvas.height = Math.max(1, Math.round(height * ratio));
    this.drawn = false;
    if (this.open) this.open.stale = true;
    this.keep = [...document.querySelectorAll('#hour, #mute, #bag')].filter(button => !button.hidden).map(button => {
      const {left, top, right, bottom} = button.getBoundingClientRect();
      return {left: left - 4, top: top - 4, right: right + 4, bottom: bottom + 4};
    });
  }

  // The size of the letters: a little larger on a large screen, never small.
  get size() {
    return Math.round(17 + 3 * clamp((Math.min(this.width, this.height) - 400) / 500, 0, 1));
  }

  // A rectangle of the picture, in source pixels, as one of the window.
  box([left, top, right, bottom]) {
    const [x0, y0] = this.view.toWindow(left, top), [x1, y1] = this.view.toWindow(right, bottom);
    return {left: x0, top: y0, right: x1, bottom: y1};
  }

  // Draw what is being said. "people" are those of the place, "player" is
  // whoever they speak to.
  draw(people, player, dt) {
    this.fit();
    this.clock += dt;
    const ctx = this.ctx;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    if (this.drawn) ctx.clearRect(0, 0, this.width, this.height);
    this.drawn = false;
    this.areas.length = 0;
    if (!people) return;
    const talk = people.talk;
    for (const villager of people.all) {
      if (villager.attending || villager.hails) this.areas.push({...this.box(villager.figure()), villager});
    }
    for (const villager of people.all) {
      if (villager.murmur && !villager.heed && !villager.walking) {
        const age = (this.aside.get(villager) || 0) + dt;
        this.aside.set(villager, age);
        this.scribble(villager, age);
      } else {
        this.aside.delete(villager);
      }
    }
    // Where Kurai is on the screen: a bubble tries not to cover them.
    const {anchor, cell} = player.look;
    const wide = Array.isArray(cell) ? cell[0] : cell;
    const [px, py] = this.view.toWindow(...project(player.x, player.y, player.z));
    const k = this.view.scale / this.view.ratio;
    const listener = {left: px - wide * 0.3 * k, top: py - anchor[1] * 0.95 * k, right: px + wide * 0.3 * k, bottom: py};

    if (talk) {
      let open = this.open;
      if (!open || open.stale || open.text !== talk.text || open.villager !== talk.villager) {
        open = this.open = this.layout(talk.text, talk.villager, open && open.villager === talk.villager ? open : null);
        if (this.said) this.said.textContent = `${talk.told ? talk.told + ' ' : ''}${talk.name}: ${talk.text}`;
      }
      open.age += dt;
      this.speech(open, talk, listener, dt);
    } else {
      this.open = null;
    }

    const waits = people.near && (!talk || talk.villager !== people.near) ? people.near : null;
    if (waits) {
      if (!this.waiting || this.waiting.villager !== waits) this.waiting = {villager: waits, age: 0};
      this.waiting.age += dt;
      this.dots(this.waiting);
    } else {
      this.waiting = null;
    }
  }

  // Whoever a click or a finger at (x, y) of the window speaks to, if anyone.
  press(x, y) {
    for (let n = this.areas.length - 1; n >= 0; n--) {
      const area = this.areas[n];
      if (x >= area.left && x <= area.right && y >= area.top && y <= area.bottom) return area.villager;
    }
    return null;
  }

  // ---- A line, set in its bubble ----

  // Break a line into rows, centred, as even as they can be, and find the
  // oval that holds them. "before" is the bubble this one takes the place
  // of, when the same person goes on speaking: it opens where that one was.
  layout(text, villager, before) {
    const ctx = this.ctx;
    const size = this.size;
    const font = `${size}px ${this.face}`;
    ctx.font = font;
    const lead = Math.round(size * 1.28);
    const most = Math.min(this.width - 2 * MARGIN - 3.2 * size, 15.5 * size);
    const words = text.split(/\s+/).filter(Boolean);
    const space = ctx.measureText(' ').width;
    const widths = words.map(word => ctx.measureText(word).width);
    const breakAt = limit => {
      const rows = [];
      let from = 0, width = 0;
      words.forEach((word, n) => {
        const longer = width ? width + space + widths[n] : widths[n];
        if (width && longer > limit) {
          rows.push({from, to: n, width});
          from = n;
          width = widths[n];
        } else {
          width = longer;
        }
      });
      rows.push({from, to: words.length, width});
      return rows;
    };
    // The oval that holds some rows: its two half axes are in the proportion
    // of the block of text, and just long enough for every corner of every
    // row to be inside.
    const ovalOf = rows => {
      const tall = rows.length * lead;
      const across = Math.max(...rows.map(row => row.width));
      const hx = Math.max(across / 2, size * 1.6), hy = Math.max(tall / 2, lead * 0.5);
      let need = 0;
      rows.forEach((row, n) => {
        const edge = Math.max(Math.abs(n * lead - tall / 2), Math.abs((n + 1) * lead - tall / 2)) - lead * 0.12;
        need = Math.max(need, ((row.width / 2 / hx) ** SQUARE + (Math.max(0, edge) / hy) ** SQUARE) ** (1 / SQUARE));
      });
      return {tall, a: hx * need + size * 0.95, b: hy * need + size * 0.72};
    };
    // The rows as narrow as they can be for their number, so that the last
    // one is not left with a single word.
    const narrowest = count => {
      let low = Math.max(...widths), high = most;
      if (breakAt(low).length <= count) return breakAt(low);
      for (let n = 0; n < 12; n++) {
        const middle = (low + high) / 2;
        if (breakAt(middle).length <= count) high = middle;
        else low = middle;
      }
      return breakAt(high);
    };
    // As few rows as the width allows, or one or two more when that makes a
    // bubble nearer to the shape of one: wider than tall, but not a ribbon.
    const fewest = breakAt(most).length;
    let rows = null, oval = null, off = Infinity;
    for (let count = fewest; count <= fewest + 2; count++) {
      const tried = narrowest(count);
      if (tried.length < count && rows) break; // no more rows to be had
      const shape = ovalOf(tried);
      const wrong = Math.abs(Math.log(shape.a / shape.b / SHAPE)) + (2 * shape.a > this.width - 2 * MARGIN ? 1 : 0);
      if (wrong < off) {
        rows = tried;
        oval = shape;
        off = wrong;
      }
    }
    // Where each row begins in the line, to letter it a letter at a time.
    let at = 0;
    for (const row of rows) {
      row.text = words.slice(row.from, row.to).join(' ');
      row.start = at;
      at += row.text.length + 1;
    }
    const tall = oval.tall;
    const a = Math.min(oval.a, (this.width - 2 * MARGIN) / 2), b = oval.b;
    const seed = seedOf(text);
    return {
      text, villager, rows, font, size, lead, tall, a, b, seed,
      age: before ? POP * 0.55 : 0, // a bubble that follows another does not open from nothing
      place: before ? before.place : null,
      x: before ? before.x : null, y: before ? before.y : null, // its middle, from the middle of the head
      wobble: [1, 2, 3].map(n => TAU * noise(seed, n))
    };
  }

  // The outline of an oval of half axes (a, b) about (0, 0), as the hand
  // draws it: a list of points, clockwise on the screen from the right.
  outline(a, b, wobble, uneven = 1) {
    const points = [];
    const power = 2 / SQUARE;
    for (let n = 0; n < AROUND; n++) {
      const t = TAU * n / AROUND;
      const c = Math.cos(t), s = Math.sin(t);
      const swell = 1 + uneven * (0.016 * Math.sin(2 * t + wobble[0]) + 0.011 * Math.sin(3 * t + wobble[1]) + 0.006 * Math.sin(5 * t + wobble[2]));
      points.push([a * swell * Math.sign(c) * Math.abs(c) ** power, b * swell * Math.sign(s) * Math.abs(s) ** power]);
    }
    return points;
  }

  // Draw a bubble about (0, 0): its outline, with a tail to "tip" if there
  // is one. "nib" is the width of the pen.
  balloon(points, tip, nib, seed) {
    const ctx = this.ctx;
    let line = points;
    let closes = true;
    if (tip) {
      // The tail leaves the outline where it is nearest to the way to the tip.
      const far = Math.hypot(tip[0], tip[1]);
      let middle = 0, best = -Infinity;
      points.forEach(([x, y], n) => {
        const toward = (x * tip[0] + y * tip[1]) / far - 0.35 * Math.abs(x * tip[1] - y * tip[0]) / far;
        if (toward > best) {
          best = toward;
          middle = n;
        }
      });
      const [mx, my] = points[middle];
      const long = Math.hypot(tip[0] - mx, tip[1] - my);
      if (best < far - 6 && long > 8) {
        // Its foot is wider for a longer tail, and is cut out of the outline.
        const foot = clamp(long * 0.36, nib * 3.4, nib * 6.5);
        let from = middle, to = middle, left = 0, right = 0;
        while (left < foot && middle - from < AROUND / 5) {
          const [x0, y0] = points[(from + AROUND) % AROUND], [x1, y1] = points[(from - 1 + AROUND) % AROUND];
          left += Math.hypot(x1 - x0, y1 - y0);
          from--;
        }
        while (right < foot && to - middle < AROUND / 5) {
          const [x0, y0] = points[to % AROUND], [x1, y1] = points[(to + 1) % AROUND];
          right += Math.hypot(x1 - x0, y1 - y0);
          to++;
        }
        const start = points[(to + AROUND) % AROUND], end = points[(from + AROUND) % AROUND];
        // A little bent, always the same way for the same line.
        const bend = (noise(seed, 9) < 0.5 ? -1 : 1) * Math.min(14, long * 0.16);
        const nx = -(tip[1] - my) / long, ny = (tip[0] - mx) / long;
        const curve = (p, q) => {
          const cx = (p[0] + q[0]) / 2 + nx * bend, cy = (p[1] + q[1]) / 2 + ny * bend;
          const side = [];
          for (let n = 1; n <= 8; n++) {
            const t = n / 8, u = 1 - t;
            side.push([u * u * p[0] + 2 * u * t * cx + t * t * q[0], u * u * p[1] + 2 * u * t * cy + t * t * q[1]]);
          }
          return side;
        };
        line = [];
        for (let n = to; n <= from + AROUND; n++) line.push(points[n % AROUND]);
        line.push(...curve(end, tip), ...curve(tip, start));
        closes = false; // the list already ends where it began
      }
    }
    // Paper first, with a rim of paper around the line, so that the pen
    // reads on a black roof as on a white wall.
    ctx.beginPath();
    line.forEach(([x, y], n) => n ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = this.paper;
    ctx.lineWidth = nib + 5;
    ctx.stroke();
    ctx.fillStyle = this.paper;
    ctx.fill();
    // Then the pen: a stroke at a time, pressing more or less as it goes,
    // and past its own start by a few strokes, a little to the outside.
    ctx.strokeStyle = this.ink;
    const count = line.length;
    const press = n => {
      const t = n / count * TAU;
      return nib * (1 + 0.2 * Math.sin(t + seed) + 0.12 * Math.sin(3 * t + seed * 1.7) + 0.06 * Math.sin(7 * t + seed * 0.3));
    };
    const first = closes ? Math.floor(count * (0.56 + 0.2 * noise(seed, 4))) : 0;
    for (let n = 0; n < count; n++) {
      const [x0, y0] = line[(first + n) % count], [x1, y1] = line[(first + n + 1) % count];
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineWidth = press(first + n);
      ctx.stroke();
    }
    if (closes) {
      const over = 6;
      for (let n = 0; n < over; n++) {
        const out = 1 + 0.012 * (n + 1);
        const [x0, y0] = line[(first + n) % count], [x1, y1] = line[(first + n + 1) % count];
        ctx.beginPath();
        ctx.moveTo(x0 * (out - 0.012), y0 * (out - 0.012));
        ctx.lineTo(x1 * out, y1 * out);
        ctx.lineWidth = press(first + n) * (1 - 0.75 * (n + 1) / over);
        ctx.stroke();
      }
    }
  }

  // How much of a rectangle another covers, as an area.
  cover(a, b) {
    return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  }

  // ---- The bubble of a line ----

  speech(open, talk, listener, dt) {
    const ctx = this.ctx;
    const {villager, a, b, size} = open;
    const head = this.box(villager.head());
    const body = this.box(villager.figure());
    const hx = (head.left + head.right) / 2, hy = (head.top + head.bottom) / 2;
    const top = MARGIN;
    // Each place it could sit, kept whole inside the window; and what it
    // would cover there of the speaker, of Kurai and of the buttons.
    const tail = clamp(size * 1.1, 14, 26);
    const spot = place => {
      let x = hx + place.side * (place.row === 'beside' ? a + (head.right - head.left) / 2 + tail : a);
      let y = place.row === 'over' ? head.top - tail - b : place.row === 'under' ? body.bottom + tail + b : hy - 0.25 * b;
      x = clamp(x, MARGIN + a, this.width - MARGIN - a);
      y = clamp(y, top + b, this.height - MARGIN - b);
      const box = {left: x - a * 0.92, right: x + a * 0.92, top: y - b * 0.92, bottom: y + b * 0.92};
      let cost = place.cost;
      cost += 1.6 * this.cover(box, body) / (4 * a * b);
      cost += 1.2 * this.cover(box, listener) / (4 * a * b);
      for (const button of this.keep) cost += 3 * this.cover(box, button) / (4 * a * b);
      // The face of whoever speaks is the last thing a bubble may hide, and
      // a bubble with no room for its tail is nobody's.
      cost += 2 * this.cover(box, head) / Math.max(1, (head.right - head.left) * (head.bottom - head.top));
      const dx = hx - x, dy = hy - y, far = Math.hypot(dx, dy) || 1;
      const edge = far * (1 - Math.min(1, (head.right - head.left) / 2 / Math.abs(dx || 1e-6), (head.bottom - head.top) / 2 / Math.abs(dy || 1e-6)));
      const rim = ((Math.abs(dx) / far / a) ** SQUARE + (Math.abs(dy) / far / b) ** SQUARE) ** (-1 / SQUARE);
      if (edge - rim < tail * 0.6) cost += 0.35;
      return {x, y, cost};
    };
    let chosen = open.place === null ? null : spot(PLACES[open.place]);
    for (let n = 0; n < PLACES.length; n++) {
      const found = spot(PLACES[n]);
      if (!chosen || found.cost < chosen.cost - STAY) {
        chosen = found;
        open.place = n;
      }
    }
    // It goes there at once when it opens, and slides there afterwards.
    const tx = chosen.x - hx, ty = chosen.y - hy;
    if (open.x === null || this.calm) {
      open.x = tx;
      open.y = ty;
    } else {
      const ease = 1 - Math.exp(-SLIDE * dt);
      open.x += (tx - open.x) * ease;
      open.y += (ty - open.y) * ease;
    }
    const x = clamp(hx + open.x, MARGIN + a, this.width - MARGIN - a);
    const y = clamp(hy + open.y, top + b, this.height - MARGIN - b);

    // It opens a little too large, then settles, like a word of the brush.
    const pop = this.calm ? 1 : Math.min(1, open.age / POP);
    const grown = 0.55 + 0.45 * (1 + 2.7 * (pop - 1) ** 3 + 1.7 * (pop - 1) ** 2);

    // The tail: toward the middle of the head, as far as its edge.
    let tip = null;
    const dx = hx - x, dy = hy - y;
    const far = Math.hypot(dx, dy);
    if (far > 1) {
      const halfW = (head.right - head.left) / 2 + GAP, halfH = (head.bottom - head.top) / 2 + GAP;
      const short = Math.min(1, halfW / Math.max(1e-6, Math.abs(dx)), halfH / Math.max(1e-6, Math.abs(dy)));
      const reach = far * (1 - short);
      if (reach > 4) {
        const long = Math.min(reach, Math.hypot(a, b) + TAIL);
        tip = [dx / far * long / grown, dy / far * long / grown];
      }
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(grown, grown);
    this.balloon(this.outline(a, b, open.wobble), tip, Math.max(2, size * 0.125), open.seed);
    // The words, as far as they have been lettered.
    ctx.font = open.font;
    ctx.fillStyle = this.ink;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.globalAlpha = Math.min(1, pop * 1.6);
    open.rows.forEach((row, n) => {
      const shown = clamp(talk.shown - row.start, 0, row.text.length);
      if (shown > 0) ctx.fillText(row.text.slice(0, shown), -row.width / 2, (n + 0.5) * open.lead - open.tall / 2 + size * 0.04);
    });
    ctx.restore();
    this.drawn = true;
    // A press on the bubble asks for what comes next.
    this.areas.push({left: x - a, top: y - b, right: x + a, bottom: y + b, villager});
  }

  // ---- The three dots of someone waiting ----

  dots(waiting) {
    const ctx = this.ctx;
    const {villager} = waiting;
    const head = this.box(villager.head());
    const size = this.size;
    const a = size * 1.45, b = size * 0.95;
    const hx = (head.left + head.right) / 2;
    // Over the head, leaning to the side they look to.
    const lean = villager.leans;
    const bob = this.calm ? 0 : 1.6 * Math.sin(this.clock * 2.6);
    const x = clamp(hx + lean * (head.right - head.left) * 0.42, MARGIN + a, this.width - MARGIN - a);
    const y = clamp(head.top - b - size * 0.55 + bob, MARGIN + b, this.height - MARGIN - b);
    if (x < -a || x > this.width + a || head.bottom < 0 || head.top > this.height) return;
    const pop = this.calm ? 1 : Math.min(1, waiting.age / POP);
    const grown = 0.4 + 0.6 * (1 + 2.7 * (pop - 1) ** 3 + 1.7 * (pop - 1) ** 2);
    const seed = seedOf(villager.who);
    const wobble = [1, 2, 3].map(n => TAU * noise(seed, n));
    const tip = [(hx + lean * (head.right - head.left) * 0.18 - x) / grown, (head.top + size * 0.1 - bob - y) / grown];
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(grown, grown);
    this.balloon(this.outline(a, b, wobble, 1.6), tip[1] > b + 3 ? tip : null, Math.max(1.8, size * 0.11), seed);
    // One dot after the other, over and over.
    ctx.fillStyle = this.ink;
    for (let n = 0; n < 3; n++) {
      const beat = this.calm ? 1 : 0.5 + 0.5 * Math.sin(this.clock * 4.2 - n * 0.9);
      ctx.beginPath();
      ctx.arc((n - 1) * size * 0.5, 0, size * (0.085 + 0.035 * beat), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    this.drawn = true;
    // Large enough for a finger.
    const reach = Math.max(a, 24), tall = Math.max(b, 24);
    this.areas.push({left: x - reach, top: y - tall, right: x + reach, bottom: y + tall, villager});
  }

  // ---- A word between two of the village ----

  // A small bubble over whoever is speaking, with what a manga puts in a
  // bubble nobody is meant to read: two rows of a wavy line, written as far
  // as they have been said.
  scribble(villager, age) {
    const ctx = this.ctx;
    const head = this.box(villager.head());
    if (head.right < 0 || head.left > this.width || head.bottom < 0 || head.top > this.height) return;
    const size = this.size * 0.9;
    const a = size * 1.7, b = size * 1.05;
    const hx = (head.left + head.right) / 2;
    const lean = villager.leans;
    const x = clamp(hx + lean * (head.right - head.left) * 0.5, MARGIN + a, this.width - MARGIN - a);
    const y = clamp(head.top - b - size * 0.5, MARGIN + b, this.height - MARGIN - b);
    const pop = this.calm ? 1 : Math.min(1, age / POP);
    const grown = 0.4 + 0.6 * (1 + 2.7 * (pop - 1) ** 3 + 1.7 * (pop - 1) ** 2);
    const seed = seedOf(villager.who) + 3;
    const wobble = [1, 2, 3].map(n => TAU * noise(seed, n));
    const tip = [(hx + lean * (head.right - head.left) * 0.2 - x) / grown, (head.top + size * 0.1 - y) / grown];
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(grown, grown);
    this.balloon(this.outline(a, b, wobble, 1.6), tip[1] > b + 3 ? tip : null, Math.max(1.6, size * 0.1), seed);
    ctx.strokeStyle = this.ink;
    ctx.lineWidth = Math.max(1.4, size * 0.085);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const written = this.calm ? 2 : age * 2.2; // rows
    for (let row = 0; row < 2; row++) {
      const part = clamp(written - row, 0, 1) * (row ? 0.62 : 1);
      if (part <= 0) break;
      const from = -a * 0.56, long = a * 1.12 * part, level = (row - 0.5) * size * 0.62;
      ctx.beginPath();
      for (let n = 0; n <= 24 * part; n++) {
        const t = n / 24;
        const px = from + t * a * 1.12, py = level + size * 0.11 * Math.sin(t * 19 + seed + row * 2.1) * (0.6 + 0.4 * noise(seed + row, Math.floor(t * 6)));
        if (px > from + long) break;
        n ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
    this.drawn = true;
  }
}
