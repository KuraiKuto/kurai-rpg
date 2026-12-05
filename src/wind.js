// The wind. There is one, and everything that moves in the village asks it:
// the sea, the smoke, the cloth and the lanterns, the grass, the leaves of
// the maple, the chime, and the sound of the wind itself.
//
// It blows toward the right of the screen, as the smoke of art/sprites is
// drawn. Its strength is a number from 0 (still air) to 1 (a gust), and it
// depends on where and when: gusts are born on the hill and cross the village
// to the sea, so the grass bends before the curtain a few houses on.

// The way it blows, in the world: toward the right of the screen.
export const DOWNWIND = {x: Math.SQRT1_2, y: -Math.SQRT1_2};

const TAU = 2 * Math.PI;

export class Wind {
  constructor() {
    this.time = 0;
  }

  update(dt) {
    this.time += dt;
  }

  // How hard it blows at a point of the world, now: 0 to 1.
  at(x, y) {
    const t = this.time;
    const along = x * DOWNWIND.x + y * DOWNWIND.y;   // tiles downwind
    const across = x * DOWNWIND.y - y * DOWNWIND.x;  // tiles across it
    // The weather of the minute: calmer spells and windier ones.
    const spell = 0.5 + 0.2 * Math.sin(TAU * t / 47) + 0.1 * Math.sin(TAU * t / 19 + 1.3);
    // Long gusts, fourteen tiles from crest to crest, at 2.6 tiles a second,
    // their fronts a little bent.
    const gust = Math.sin(0.45 * (along - 2.6 * t) + 0.7 * Math.sin(0.23 * across + 0.11 * t));
    // Short ones riding on them.
    const flurry = Math.sin(1.15 * (along - 3.5 * t) + 0.4 * across + 1.7);
    const strength = spell + 0.3 * gust + 0.13 * flurry;
    return strength <= 0 ? 0 : strength >= 1 ? 1 : strength * strength * (3 - 2 * strength);
  }

  // A small steady quiver, different for each thing that asks: -1 to 1.
  // "seed" tells them apart, "pace" is how many times a second it goes round.
  quiver(seed, pace = 1) {
    const t = this.time * pace;
    return 0.6 * Math.sin(TAU * t + seed) + 0.4 * Math.sin(TAU * t * 1.73 + seed * 2.1);
  }
}
