// A single isometric drawing has two views. Reflecting it across the vertical
// screen axis interchanges the two ground axes, including its collision shapes.
export function oriented(kind, flipped) {
  if (!kind || !flipped) return kind;
  const box = ([x0, y0, x1, y1]) => [y0, x0, y1, x1];
  return {
    ...kind,
    footprint: kind.footprint && box(kind.footprint),
    solid: kind.solid?.map((shape) => {
      if (shape.box) return { box: box(shape.box) };
      const [x, y, r] = shape.circle;
      return { circle: [y, x, r] };
    }),
  };
}
