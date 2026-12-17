// The hours. A day of the village lasts eight minutes, and this is its clock:
// what time it is, how dark it has become, and whether a given lamp is lit.
// Nothing here draws; the view asks (night.js), and so does the little sun
// in the corner of the page. The people of the village live by it too
// (people.js): when the clock is moved forward, so are they.
//
// The evening goes in order. At six the sun touches the horizon and the
// dark starts to grow; by half past seven it is whole. The sea is black a
// little before the streets are. Then the windows are lit, one house after
// the other, each at its own minute, and the last of them an hour and a half
// after the first. The lanterns of the streets wait for whoever lights them.
//
// The morning goes the other way round. The light comes back first: from a
// quarter to five the dark draws back, and by a quarter past six the paper
// is white again, with every lamp still burning on it. Only then are they
// put out, one by one, and the last of them when the morning is well begun:
// that is the hour of art/look.png.

export const DAY = 480;         // seconds from one midnight to the next
export const HOUR = DAY / 24;   // seconds in an hour of the village
const HURRY = 40;               // how much faster the clock goes while it is being moved forward
const DUSK = [18, 19.5];        // the dark grows between these hours
const DAWN = [4.75, 6.25];      // and draws back between these
const LIGHTING = [19.3, 20.8];  // the first lamp is lit, and the last
const SNUFFING = [6.4, 7.9];    // the first lamp is put out, once it is day, and the last
const SEA = 1.3;                // the sea darkens this much faster than the land

const ramp = (hour, [from, to]) => {
  const t = Math.max(0, Math.min(1, (hour - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export class Hours {
  constructor(hour = 9) {
    this.hour = ((Number(hour) % 24) + 24) % 24 || 0;
    this.day = 0;         // midnights gone by since the game opened
    this.hurried = false; // true while someone holds the clock's key, or the sun itself
  }

  // How many seconds of the village go by in one of ours.
  get rate() {
    return this.hurried ? HURRY : 1;
  }

  update(dt) {
    const hour = this.hour + dt * this.rate / HOUR;
    this.day += Math.floor(hour / 24);
    this.hour = hour % 24;
  }

  // The hour, counted from the midnight before the game opened: 27 is three
  // in the morning of the second day. What happened at an hour is dated so,
  // and yesterday evening is not taken for this one.
  get now() {
    return this.day * 24 + this.hour;
  }

  // How dark it is: 0 by day, 1 at night.
  get dark() {
    return this.hour >= 12 ? ramp(this.hour, DUSK) : 1 - ramp(this.hour, DAWN);
  }

  // How dark the sea is: it has turned black while the streets are still greying.
  get sea() {
    return Math.min(1, this.dark * SEA);
  }

  // Whether a lamp is lit now. "turn" is its place in the lamplighter's
  // round of the evening, from 0 (the first lit) to 1 (the last), and "out"
  // its place in the round of the morning, from 0 (the first put out) to 1.
  lit(turn, out) {
    const on = LIGHTING[0] + turn * (LIGHTING[1] - LIGHTING[0]);
    const off = SNUFFING[0] + out * (SNUFFING[1] - SNUFFING[0]);
    return this.hour >= on || this.hour < off;
  }

  // Whether a lamp that someone lit at the hour "at", counted as "now" is,
  // is still burning: it is, until its turn comes to be put out, the morning
  // after. One lit after midnight has only what is left of that night. And
  // it does not come back on the evening after: someone has to light it.
  burning(at, out) {
    if (!Number.isFinite(at)) return false;
    const off = SNUFFING[0] + out * (SNUFFING[1] - SNUFFING[0]);
    const hour = (at % 24 + 24) % 24;
    const lasts = hour >= 12 ? off + 24 - hour : off - hour;
    const since = this.now - at;
    return since >= 0 && since < lasts;
  }

  // Where the sun or the moon is on its way across the sky: which of the
  // two, and how far along, 0 as it rises to 1 as it sets.
  get sky() {
    const sun = this.hour >= 6 && this.hour < 18;
    return {sun, along: ((this.hour - (sun ? 6 : 18) + 24) % 24) / 12};
  }

  // The time as a clock would show it, to the nearest ten minutes.
  get text() {
    const minutes = Math.floor(this.hour * 6) * 10;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
}
