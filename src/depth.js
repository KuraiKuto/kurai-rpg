// Who is drawn over whom.
//
// Each thing to draw has a box in the world: x0..x1 and y0..y1 in tiles on
// the ground, z0..z1 in levels. Something small is a point (x0 = x1, y0 = y1);
// a building is the rectangle it stands on. It also has the rectangle it
// covers on screen: left, top, right, bottom.

const SLACK = 1e-6;

// Negative when a must be drawn before b, positive when after, 0 when free.
export function compare(a, b) {
  const p = a.box;
  const q = b.box;
  // Entirely below: a flat stone under the feet, the ground under a gull.
  if (p.z1 <= q.z0 + SLACK && !(q.z1 <= p.z0 + SLACK)) return -1;
  if (q.z1 <= p.z0 + SLACK && !(p.z1 <= q.z0 + SLACK)) return 1;
  // Behind on the ground: wholly beyond the other along x or along y.
  const aBehind = p.x1 <= q.x0 + SLACK || p.y1 <= q.y0 + SLACK;
  const bBehind = q.x1 <= p.x0 + SLACK || q.y1 <= p.y0 + SLACK;
  if (aBehind && !bBehind) return -1;
  if (bBehind && !aBehind) return 1;
  // Side by side, or overlapping: the one whose middle is nearer comes last.
  return (p.x0 + p.x1 + p.y0 + p.y1) - (q.x0 + q.x1 + q.y0 + q.y1);
}

// The items, from the first to draw to the last. Only pairs that overlap on
// screen constrain each other, so one large building cannot drag the rest of
// the scene into a wrong order.
export function paintOrder(items) {
  const count = items.length;
  const order = [];
  const state = new Uint8Array(count); // 0 new, 1 in progress, 2 placed
  const visit = i => {
    state[i] = 1;
    const a = items[i];
    for (let j = 0; j < count; j++) {
      if (state[j]) continue;
      const b = items[j];
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom && compare(b, a) < 0) visit(j);
    }
    state[i] = 2;
    order.push(a);
  };
  // Start from the back, so that unrelated things still come out back to front.
  const byDistance = items.map((item, i) => i).sort((i, j) => middle(items[i]) - middle(items[j]));
  for (const i of byDistance) if (!state[i]) visit(i);
  return order;
}

function middle(item) {
  return item.box.x0 + item.box.x1 + item.box.y0 + item.box.y1;
}
