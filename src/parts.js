// The parts of a drawing that move on their own.
//
// A house is one PNG, but its curtain blows and its lantern swings. So, once,
// when the art is loaded, the moving part is lifted off the drawing: what was
// behind it is filled in, and the part is kept on a small canvas of its own,
// which the view draws back in place, bent by the wind.
//
// Cloth is found by its colour. ART.md keeps vermilion for the cloth, so every
// patch of vermilion in a drawing is a curtain hanging from its upper edge,
// and a newly inked house needs nothing more than its noren printed in that
// colour. What hangs and swings, a lantern on its chain, is given in
// data/catalog.json as an outline and the point it hangs from.

const COARSE = 4;      // the drawing is first searched at a quarter of its size
const SMALLEST = 500;  // source pixels: a patch of vermilion smaller than this is not a curtain
const CLOSE = 3;       // source pixels: the paper dots and folds of a curtain are filled in this far
const EDGE = 2;        // source pixels: its ink contour moves with it
const ROOM = 10;       // source pixels kept around a part, for it to move in
const STRIP = 14;      // source pixels: a curtain is drawn in strips this wide, each with its own swing

// Vermilion, as printed in art/sprites: about (237, 98, 57).
function vermilion(r, g, b, a) {
  return a > 160 && r > 165 && g < 150 && b < 120 && r - g > 65 && g - b > -10;
}

// Every moving part of a drawing: {cloth: [...], hangs: [...]}, or null when
// it has none. "hangs" is what the catalog says of this kind of thing.
export function partsOf(image, hangs = []) {
  const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
  const cloth = clothOf(image, width, height);
  const hung = hangs.map(part => hangingOf(image, width, height, part)).filter(Boolean);
  return cloth.length || hung.length ? {cloth, hangs: hung} : null;
}

function pixelsOf(image, x, y, w, h, scale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w * scale));
  canvas.height = Math.max(1, Math.ceil(h * scale));
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  ctx.imageSmoothingEnabled = scale === 1;
  ctx.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return {canvas, ctx, data: ctx.getImageData(0, 0, canvas.width, canvas.height)};
}

// ---- Cloth ----

function clothOf(image, width, height) {
  // Where is there vermilion? Look at one pixel in sixteen first.
  const small = pixelsOf(image, 0, 0, width, height, 1 / COARSE);
  const w = small.canvas.width, h = small.canvas.height, rgba = small.data.data;
  const red = new Uint8Array(w * h);
  let any = false;
  for (let i = 0; i < red.length; i++) {
    if (vermilion(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], rgba[i * 4 + 3])) red[i] = any = 1;
  }
  small.canvas.width = 0;
  if (!any) return [];

  // Patches that touch, or nearly: the leaves of one curtain are one patch.
  const label = new Int32Array(w * h).fill(-1);
  const boxes = [];
  const stack = [];
  for (let start = 0; start < red.length; start++) {
    if (!red[start] || label[start] >= 0) continue;
    const box = {x0: w, y0: h, x1: 0, y1: 0, count: 0};
    label[start] = boxes.length;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop();
      const x = i % w, y = (i - x) / w;
      box.count++;
      if (x < box.x0) box.x0 = x;
      if (x > box.x1) box.x1 = x;
      if (y < box.y0) box.y0 = y;
      if (y > box.y1) box.y1 = y;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (red[j] && label[j] < 0) {
            label[j] = boxes.length;
            stack.push(j);
          }
        }
      }
    }
    boxes.push(box);
  }

  const found = [];
  for (const box of boxes) {
    if (box.count * COARSE * COARSE < SMALLEST) continue;
    const x = Math.max(0, box.x0 * COARSE - ROOM), y = Math.max(0, box.y0 * COARSE - ROOM);
    const right = Math.min(width, (box.x1 + 1) * COARSE + ROOM), bottom = Math.min(height, (box.y1 + 1) * COARSE + ROOM);
    const cloth = curtain(image, x, y, right - x, bottom - y);
    if (cloth) found.push(cloth);
  }
  return found;
}

// One curtain, in the rectangle (x, y, w, h) of its drawing.
function curtain(image, x, y, w, h) {
  const {canvas: under, ctx: underCtx, data} = pixelsOf(image, x, y, w, h);
  const rgba = data.data;
  let mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) {
    mask[i] = vermilion(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], rgba[i * 4 + 3]) ? 1 : 0;
  }
  // Fill in the dots and the folds, then take the ink contour along.
  mask = grow(grow(mask, w, h, CLOSE, 1), w, h, CLOSE, 0);
  mask = grow(mask, w, h, EDGE, 1);

  // The rod it hangs from: a straight line through the top of the cloth.
  // On a wall that runs up to the right it rises to the right, and the cloth
  // swings toward the bottom right; on the other wall, the other way.
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  const tops = new Int32Array(w).fill(-1), ends = new Int32Array(w).fill(-1);
  for (let col = 0; col < w; col++) {
    for (let row = 0; row < h; row++) {
      if (!mask[row * w + col]) continue;
      if (tops[col] < 0) tops[col] = row;
      ends[col] = row;
    }
    if (tops[col] < 0) continue;
    n++;
    sx += col;
    sy += tops[col];
    sxx += col * col;
    sxy += col * tops[col];
  }
  if (n < 8) return null;
  const spread = n * sxx - sx * sx;
  const slope = spread ? Math.max(-0.7, Math.min(0.7, (n * sxy - sx * sy) / spread)) : 0;
  const level = (sy - slope * sx) / n; // the rod is at row = level + slope × col
  let drop = 1;
  for (let col = 0; col < w; col++) {
    if (ends[col] >= 0) drop = Math.max(drop, ends[col] - (level + slope * col));
  }

  // The cloth alone, on its own canvas.
  const piece = document.createElement('canvas');
  piece.width = w;
  piece.height = h;
  const pieceCtx = piece.getContext('2d');
  const lifted = pieceCtx.createImageData(w, h);
  // And the drawing without it. Only the free edges of the cloth ever
  // uncover what is behind, by a few pixels, so each column is simply
  // continued upward from what shows under the hem.
  for (let col = 0; col < w; col++) {
    let below = -1;
    for (let row = h - 1; row >= 0; row--) {
      const i = row * w + col;
      if (!mask[i]) {
        below = i;
        continue;
      }
      for (let c = 0; c < 4; c++) {
        lifted.data[i * 4 + c] = rgba[i * 4 + c];
        rgba[i * 4 + c] = below < 0 ? 0 : rgba[below * 4 + c];
      }
    }
  }
  pieceCtx.putImageData(lifted, 0, 0);
  underCtx.putImageData(data, 0, 0);

  // The way it swings, on screen, for a swing of 1: out from its wall, and
  // up a little, as a hem does when it lifts.
  const out = slope <= 0 ? [0.894, 0.447] : [-0.894, 0.447];
  const strips = [];
  for (let from = 0; from < w; from += STRIP) {
    let covered = false;
    for (let col = from; col < Math.min(w, from + STRIP) && !covered; col++) covered = tops[col] >= 0;
    if (covered) strips.push(from);
  }
  return {x, y, w, h, under, piece, slope, level, drop, out, strips, strip: STRIP};
}

// Widen (to = 1) or narrow (to = 0) a mask by "by" pixels, in a square.
function grow(mask, w, h, by, to) {
  const across = new Uint8Array(mask.length);
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      let found = false;
      for (let k = Math.max(0, col - by); k <= Math.min(w - 1, col + by) && !found; k++) found = mask[row * w + k] === to;
      across[row * w + col] = found ? to : 1 - to;
    }
  }
  const down = new Uint8Array(mask.length);
  for (let col = 0; col < w; col++) {
    for (let row = 0; row < h; row++) {
      let found = false;
      for (let k = Math.max(0, row - by); k <= Math.min(h - 1, row + by) && !found; k++) found = across[k * w + col] === to;
      down[row * w + col] = found ? to : 1 - to;
    }
  }
  return down;
}

// ---- What hangs ----

// part: {"shape": [[x, y], ...], "pivot": [x, y], "swing": radians at full
// wind}, in source pixels of the drawing. Everything inked inside the shape
// swings about the pivot.
function hangingOf(image, width, height, part) {
  const xs = part.shape.map(point => point[0]), ys = part.shape.map(point => point[1]);
  const x = Math.max(0, Math.floor(Math.min(...xs))), y = Math.max(0, Math.floor(Math.min(...ys)));
  const w = Math.min(width, Math.ceil(Math.max(...xs))) - x, h = Math.min(height, Math.ceil(Math.max(...ys))) - y;
  if (w <= 0 || h <= 0) return null;
  const cut = ctx => {
    ctx.beginPath();
    part.shape.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](px - x, py - y));
    ctx.closePath();
  };
  // The part alone.
  const piece = document.createElement('canvas');
  piece.width = w;
  piece.height = h;
  const pieceCtx = piece.getContext('2d');
  pieceCtx.save();
  cut(pieceCtx);
  pieceCtx.clip();
  pieceCtx.drawImage(image, x, y, w, h, 0, 0, w, h);
  pieceCtx.restore();
  // The rest of that rectangle, with a hole where the part was.
  const under = document.createElement('canvas');
  under.width = w;
  under.height = h;
  const underCtx = under.getContext('2d', {willReadFrequently: true});
  underCtx.drawImage(image, x, y, w, h, 0, 0, w, h);
  underCtx.globalCompositeOperation = 'destination-out';
  cut(underCtx);
  underCtx.fill();
  underCtx.globalCompositeOperation = 'source-over';
  mend(underCtx, pieceCtx, w, h);
  return {x, y, w, h, under, piece, pivot: part.pivot, swing: part.swing ?? 0.07};
}

// What was behind a hanging part is not in the drawing, and only the edge of
// the hole ever shows, as the part swings. So the edge is grown inward from
// what is just outside it, a few pixels deep: a post stays a post, a window
// a window, and the open air stays open.
const RIM = 9;
function mend(underCtx, pieceCtx, w, h) {
  const picture = underCtx.getImageData(0, 0, w, h);
  const data = picture.data;
  const part = pieceCtx.getImageData(0, 0, w, h).data;
  // 0: of the drawing. 1: the hole, still empty. 2: filled on this pass.
  const state = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) state[i] = part[i * 4 + 3] > 0 ? 1 : 0;
  for (let pass = 0; pass < RIM; pass++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (state[i] !== 1) continue;
        let n = 0, r = 0, g = 0, b = 0, a = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h || state[ny * w + nx]) continue;
            const j = (ny * w + nx) * 4, alpha = data[j + 3];
            r += data[j] * alpha;
            g += data[j + 1] * alpha;
            b += data[j + 2] * alpha;
            a += alpha;
            n++;
          }
        }
        if (!n) continue;
        if (a) {
          data[i * 4] = r / a;
          data[i * 4 + 1] = g / a;
          data[i * 4 + 2] = b / a;
        }
        data[i * 4 + 3] = a / n;
        state[i] = 2;
      }
    }
    for (let i = 0; i < w * h; i++) if (state[i] === 2) state[i] = 0;
  }
  underCtx.putImageData(picture, 0, 0);
}
