// Kurai's bag: a small drawing of it in a corner of the page, with how many
// fish are in it, and the open bag over the page when it is pressed, or B.
//
// The open bag is the art lead's drawing in ink (ART.md, Fishing): the bag
// with its mouth open, one of each kind caught showing in it behind the
// lip, and under it each kind with its name and how many there are. It is
// laid out for a phone held upright: nothing in it is lettered smaller than
// 17 points, and it scrolls if the screen is shorter than what it holds.
//
// What is in the bag is kept by save.js. A fish still in the air is not in
// it yet: "pending" says which, and it is counted when it has dropped in.
//
// It is also where a fish is given from (giving.js). While someone is there
// to hold one out to, the bag in the corner stands open, with what is in it
// showing; and in the open bag each kind is a button: a press on it hands
// one over, and closes the bag on what they say.

const TILT = [-0.2, 0.24, -0.46, 0.5]; // radians from nose down: how the fish in the mouth lean, each its own way
const SHIFT = [-14, 30, -58, 70];      // source pixels to the side of the middle of the mouth
const POKE = 118;                      // source pixels of a fish left showing above the rim
const HEAD = 96;                       // source pixels of room above the bag, for the tails
const RIM = 118;                       // where the rim of the open mouth is, down the cell of the bag
const LEAST = 76, MOST = 136;          // CSS pixels: how wide the smallest and the largest fish are drawn in the list
const CORNER = 144;                    // pixels: the side of the drawing in the corner
const OFFERED = {bag: 0.94, fish: 0.8, lean: -0.3, sunk: 0.2}; // the corner with a fish to give: how wide the open bag is and how long the fish, of that side; how the fish leans, in radians from nose down; how much of it is in the bag

export class Bag {
  // "config" is "fishing" in data/catalog.json.
  constructor(button, sheet, art, config, save, pending = () => null) {
    this.button = button;
    this.sheet = sheet;
    this.art = art;
    this.config = config;
    this.save = save;
    this.pending = pending;
    this.open = false;
    this.count = -1;
    this.drawn = '';
    this.onClose = null;
    this.taker = () => null; // what whoever a fish could be handed to is called, "the cook", or null
    this.onGive = null;      // kind => hand them one of that kind
    this.corner = null;      // what the corner shows: '' the tied bag, or the kinds showing in the open one

    button.hidden = false;
    button.addEventListener('click', () => {
      this.toggle();
      button.blur();
    });
    // A press beside the open bag, or on its cross, closes it.
    sheet.addEventListener('pointerdown', event => {
      if (event.target === sheet) {
        event.preventDefault();
        this.hide();
      }
    });
    sheet.querySelector('.shut').addEventListener('click', () => this.hide());
    // Up and down go from one fish to the next, when they can be pressed.
    sheet.querySelector('.kinds').addEventListener('keydown', event => {
      const step = event.code === 'ArrowDown' ? 1 : event.code === 'ArrowUp' ? -1 : 0;
      const buttons = [...sheet.querySelectorAll('.kinds button')];
      const at = buttons.indexOf(document.activeElement);
      if (!step || at < 0) return;
      event.preventDefault();
      buttons[(at + step + buttons.length) % buttons.length].focus({preventScroll: false});
    });
    save.listen(() => this.refresh());
    this.refresh();
  }

  // How many of each kind are in the bag now: the kinds this game knows,
  // less the one that is still in the air.
  get held() {
    const held = {};
    for (const kind of Object.keys(this.config.catch)) if (this.save.bag[kind] > 0) held[kind] = this.save.bag[kind];
    const coming = this.pending();
    if (coming && held[coming]) held[coming]--;
    return held;
  }

  // Bring the corner, and the open bag if it is open, up to date.
  refresh() {
    const held = this.held;
    const count = Object.values(held).reduce((sum, n) => sum + n, 0);
    const taker = count ? this.taker() : null;
    // The corner: tied, or open on a fish while someone is there to give it
    // to: the kind there is most of.
    const corner = taker ? Object.keys(held).reduce((most, kind) => held[kind] > held[most] ? kind : most) : '';
    const opened = Boolean(corner) && !this.corner;
    if (corner !== this.corner) {
      this.corner = corner;
      this.icon(corner);
      this.button.classList.toggle('giving', Boolean(corner)); // and it stands larger
    }
    if (count !== this.count || taker !== this.told) {
      const more = this.count >= 0 && count > this.count;
      this.count = count;
      this.told = taker;
      const badge = this.button.querySelector('.count');
      badge.textContent = count > 999 ? '999+' : String(count);
      badge.hidden = count === 0;
      this.button.setAttribute('aria-label', `Kurai's bag: ${fishes(count)}. Open it${taker ? ` to hand one to ${taker}` : ''}`);
      this.button.title = taker ? `Bag: ${fishes(count)} (B) · hand one to ${taker} (G)` : `Bag: ${fishes(count)} (B)`;
      if (more || opened) {
        // One more, or someone to give one to: the bag gives a little jump.
        this.button.classList.remove('more');
        void this.button.offsetWidth;
        this.button.classList.add('more');
      }
    }
    if (this.open) this.fill(held);
  }

  // The drawing in the corner. The tied bag, cut to its ink; or, with a
  // "kind" of fish to give, the open bag and one of them coming out of it
  // tail first. Here the fish is drawn larger than the bag would have it: at
  // the size of a thumb it is the fish that has to be told.
  icon(kind) {
    const {config, art} = this;
    const {bag} = config;
    const icon = this.button.querySelector('canvas');
    icon.width = icon.height = CORNER;
    const pen = icon.getContext('2d');
    pen.imageSmoothingQuality = 'high';
    if (!kind) {
      const closed = art.get(bag.closed);
      const [x, y, w, h] = inkOf(closed, 0, 0, bag.cell[0], bag.cell[1]);
      const side = Math.max(w, h);
      pen.drawImage(closed, x - (side - w) / 2, y - (side - h) / 2, side, side, 0, 0, CORNER, CORNER);
      return;
    }
    // The open bag along the bottom, and where its mouth and its brim are then.
    const open = art.get(bag.open);
    const [x, y, w, h] = inkOf(open, 0, 0, bag.cell[0], bag.cell[1]);
    const k = OFFERED.bag * CORNER / w;
    const left = (CORNER - w * k) / 2, top = CORNER - h * k - 1;
    const laid = image => pen.drawImage(image, x, y, w, h, left, top, w * k, h * k);
    laid(open);
    // The fish, its straight drawing, nose down in the mouth.
    const fish = config.catch[kind], image = art.get(fish.image);
    const [fx, , fw] = inkOf(image, fish.cell[0], 0, fish.cell[0], fish.cell[1]);
    const f = OFFERED.fish * CORNER / fw;
    pen.save();
    pen.beginPath();
    pen.rect(0, 0, CORNER, top + (bag.brim - y) * k);
    pen.clip();
    pen.translate(left + (bag.mouth[0] - x) * k, top + (bag.mouth[1] - y) * k);
    pen.rotate(-Math.PI / 2 + OFFERED.lean);
    pen.scale(f, f);
    // Its nose is this far into the bag, along its length.
    pen.drawImage(image, fish.cell[0], 0, fish.cell[0], fish.cell[1], -(fx - fish.cell[0]) - OFFERED.sunk * fw, -fish.pivot[1], fish.cell[0], fish.cell[1]);
    pen.restore();
    laid(art.get(bag.lip));
  }

  toggle() {
    if (this.open) this.hide();
    else this.show();
  }

  show() {
    if (this.open) return;
    this.open = true;
    this.drawn = '';
    this.fill(this.held);
    this.sheet.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    this.keys();
  }

  // The keys go to the first fish that can be given, or to the cross.
  keys() {
    const {sheet} = this;
    (sheet.querySelector('.kinds button') || sheet.querySelector('.shut')).focus({preventScroll: true});
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    this.sheet.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
    // The keys go back to the village.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (this.onClose) this.onClose();
  }

  // The open bag, and the list under it. With someone there to hand a fish
  // to, each kind is a button that hands them one.
  fill(held) {
    const kinds = Object.keys(this.config.catch).filter(kind => held[kind] > 0);
    const taker = (this.onGive && kinds.length && this.taker()) || null;
    const state = kinds.map(kind => kind + held[kind]).join() + this.save.kept + (taker || '');
    if (state === this.drawn) return;
    this.drawn = state;
    const {sheet, config, art} = this;
    const count = kinds.reduce((sum, kind) => sum + held[kind], 0);
    sheet.querySelector('.total').textContent = count ? fishes(count) : 'Nothing in it yet.';
    sheet.querySelector('.how').hidden = count > 0;
    sheet.querySelector('.lost').hidden = this.save.kept;
    const give = sheet.querySelector('.give'), hand = sheet.querySelector('.hand');
    give.hidden = !taker;
    give.textContent = taker ? `For ${taker}? Press a fish to hand it over.` : '';
    hand.hidden = !this.onGive || !count || Boolean(taker);
    this.mouth(sheet.querySelector('.mouth'), kinds);

    const list = sheet.querySelector('.kinds');
    const keyed = list.contains(document.activeElement); // the keys were on a fish: they stay in the bag
    list.classList.toggle('giving', Boolean(taker));
    list.replaceChildren();
    const widths = Object.values(config.catch).map(fish => fish.cell[0]);
    const narrow = Math.min(...widths), wide = Math.max(...widths);
    for (const kind of kinds) {
      const fish = config.catch[kind];
      const image = art.get(fish.image);
      const [x, y, w, h] = inkOf(image, 0, 0, fish.cell[0], fish.cell[1]);
      const item = document.createElement('li');
      const drawing = document.createElement('canvas');
      drawing.width = w;
      drawing.height = h;
      drawing.getContext('2d').drawImage(image, x, y, w, h, 0, 0, w, h);
      // The larger the fish, the larger its drawing, though not by as much.
      const across = LEAST + (MOST - LEAST) * (wide > narrow ? (fish.cell[0] - narrow) / (wide - narrow) : 1);
      drawing.style.width = `${Math.round(across)}px`;
      drawing.setAttribute('aria-hidden', 'true');
      const frame = document.createElement('span');
      frame.className = 'drawing';
      frame.append(drawing);
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = fish.name;
      const many = document.createElement('span');
      many.className = 'many';
      many.textContent = `× ${held[kind]}`;
      many.setAttribute('aria-label', `${held[kind]}`);
      if (taker) {
        const press = document.createElement('button');
        press.type = 'button';
        press.setAttribute('aria-label', `Hand ${taker} a ${fish.name.toLowerCase()}. ${held[kind]} in the bag`);
        press.append(frame, name, many);
        press.addEventListener('click', () => this.onGive(kind));
        item.append(press);
      } else {
        item.append(frame, name, many);
      }
      list.append(item);
    }
    if (keyed && this.open) this.keys();
  }

  // The bag with its mouth open, and one of each kind caught, nose down in
  // it: the largest at the back, each cut where it goes below the brim, and
  // the lip of the bag drawn over them all.
  mouth(canvas, kinds) {
    const {config, art} = this;
    const {bag} = config;
    const [wide, tall] = bag.cell;
    canvas.width = wide;
    canvas.height = tall + HEAD;
    const pen = canvas.getContext('2d');
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(art.get(bag.open), 0, HEAD);
    const largest = kinds.slice().sort((a, b) => config.catch[b].cell[0] - config.catch[a].cell[0]);
    pen.save();
    pen.beginPath();
    pen.rect(0, 0, wide, HEAD + bag.brim);
    pen.clip();
    largest.forEach((kind, n) => {
      const fish = config.catch[kind];
      const [x, , w] = inkOf(art.get(fish.image), 0, 0, fish.cell[0], fish.cell[1]);
      // From the point it hangs by to the end of its tail.
      const long = x + w - fish.pivot[0];
      pen.save();
      pen.translate(bag.mouth[0] + SHIFT[n % SHIFT.length], HEAD + RIM + Math.max(0, long - POKE));
      pen.rotate(-Math.PI / 2 + TILT[n % TILT.length]);
      pen.drawImage(art.get(fish.image), 0, 0, fish.cell[0], fish.cell[1], -fish.pivot[0], -fish.pivot[1], fish.cell[0], fish.cell[1]);
      pen.restore();
    });
    pen.restore();
    pen.drawImage(art.get(bag.lip), 0, HEAD);
  }
}

const fishes = count => count === 1 ? '1 fish' : `${count} fish`;

// The rectangle of a cell that has ink in it: [x, y, w, h] on the sheet.
// Found once for each cell of a drawing.
const inked = new Map();
function inkOf(image, sx, sy, w, h) {
  const key = `${image.src} ${sx} ${sy}`;
  if (!inked.has(key)) inked.set(key, inkIn(image, sx, sy, w, h));
  return inked.get(key);
}

// The same of anything drawn, a drawing or a canvas: looked for each time.
function inkIn(image, sx, sy, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext('2d', {willReadFrequently: true});
  pen.drawImage(image, sx, sy, w, h, 0, 0, w, h);
  const pixels = pen.getImageData(0, 0, w, h).data;
  let left = w, top = h, right = -1, bottom = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (pixels[(y * w + x) * 4 + 3] < 24) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  return right < 0 ? [sx, sy, w, h] : [sx + left, sy + top, right - left + 1, bottom - top + 1];
}
