// The people of the village, and their day.
//
// Each has a place, in data/places, and a job there: the cook serves at the
// counter, the smith strikes the anvil, the fisher dips the net, the keeper
// sweeps. Each has a house to sleep in, and a day, written beside them in the
// place as a list of hours and what to do from that hour on: work, walk to
// the well, go and see someone, hang the curtain out, ring the bell, light
// the lanterns, go home. They live by the clock of the village (hours.js):
// when it is moved forward, so are they.
//
// They walk the way the cat does (cat.js): on the ground cut into half
// tiles, along its two axes, turning only in the middle of a half tile,
// which are also the four ways they are drawn. They never walk through what
// is solid, nor through whoever is led about, nor, if they can help it,
// through each other: they wait, or find a way round.
//
// What they do shows in the village. A house whose owner is in has its
// windows lit, once it is dark. The smith's fire burns while the smith is at
// the anvil. The cook's curtain hangs from the morning to the night. And a
// lantern is lit when the keeper's pole touches it.
//
// They stop for a visitor as they always did: whoever stands working turns
// to someone who comes close, and waits to be spoken to. Someone on their way
// goes on walking, but stops when they are spoken to. Someone at home answers
// through the door. What they say is in data/lines.json, apart from the
// code: a few lines for each thing they may be doing, and bubble.js letters
// it over the picture.
//
// And they can be handed something (giving.js): a fish from Kurai's bag.
// Whether they take it is theirs to say, and so is what they say of it, in
// the same file: nobody takes anything through a shut door, or with both
// paws on the lamplighter's pole, and the cook will not have a puffer.
//
// A villager is an actor, like Kurai, drawn from the sheets of ART.md: two
// ways to walk and to stand, to the bottom right and to the top right, and
// their mirror images; a strip of four drawings for the job; for three of
// them a strip that stands with the tool of the job in hand, for when they
// stop at it; and for the keeper the four drawings that light a lantern,
// and the sheets that walk and stand with the pole in both paws.

import {Actor, cellOf, sheetOf} from './actor.js';
import {project, unproject, COMPASS} from './iso.js';
import {Footing, WAYS} from './cat.js';
import {HOUR} from './hours.js';

const NOTICE = 1.75;   // tiles: nearer than this, they stop and turn
const FORGET = 2.4;    // tiles: further than this, the visitor has left
const BACK = 0.8;      // seconds they look after someone before going back to work
const APART = 2.5;     // levels: someone on another terrace is not noticed
const SLACK = 0.22;    // how much nearer another side must be before they turn to it
const FRONT = 0.12;    // how much they would rather show their face than their back
const MOUTH = 0.19;    // seconds for each drawing of the mouth (ART.md)
const PEN = 34;        // letters a second, as a line is lettered
const BREATH = {'.': 0.28, '!': 0.28, '?': 0.28, ',': 0.12, ';': 0.16, ':': 0.16, '…': 0.3}; // seconds of pause after a mark
const SYLLABLE = 3;    // letters for each sound of the voice
const SEARCH = 12;     // source pixels: how far a drawing may sit from the one it follows

const STEP = 0.25;     // seconds: their day is lived in steps no longer than this, however fast the clock goes
const BASE = 3;        // the hour of the night at which everyone is where the night has put them
const CLIMB = 14;      // levels per second, for feet catching up with a step
const DOOR = 0.5;      // tiles: from the doorstep to inside the house
const KNOCK = 1.9;     // tiles from a doorstep: near enough to be heard through the door
const WORD = 2.5;      // tiles: two of them this close, one of them on a visit, have a word
const SAY = [0.4, 2, 2.8, 4.4, 5]; // seconds: one speaks from the first to the second, the other from the third to the fourth, over and over
const HUM = 0.3;       // how loud that is, beside what is said to Kurai
const ROOFED = 1;      // tiles: someone this close to their own house is at home, and its lamp says so
const ROUND_THE_CORNER = 3; // tiles from the house within which someone who was there still is
const CLEAR = 0.04;    // tiles kept between two who pass each other
const WAIT = 0.6;      // seconds someone waits behind whoever is in the way before looking for a way round
const GIVE = 6;        // seconds after which two of them stuck face to face slip past each other
const NEARLY = 5;      // half tiles: this close to a spot that is taken, they stay where they are
const ROUND = 10;      // half tiles: a way round someone may be this much longer, and no more
const ROLL = 1.3;      // seconds for a curtain to be let down, or taken up
const TOLL = 2.4;      // seconds from one stroke of the bell to the next
const LUNGE = 0.32;    // seconds: the push that swings the log into the bell
const LIT = 18;        // the hour the lanterns are taken to have been lit at, the evening before the game opened
const READ = [1.4, 0.035]; // seconds a line stays up once it is lettered, before whoever said it may go: this, and this for each letter
const NEARER = 0.15;   // tiles: how much nearer someone else must be before a key speaks to them instead
const APACE = 0.2;     // seconds, of ours: the sound of a job is not made more often than this, however fast the clock goes

// What cannot be left half done: begun, it is finished, and then the next
// thing of the day is begun at once.
const TASKS = new Set(['hang', 'fold', 'ring', 'light']);
// What keeps someone about their own house, when they are beside it.
const ABOUT = new Set(['work', 'home', 'hang', 'fold']);
// What is said of being on the way somewhere: only for these.
const TRIPS = new Set(['work', 'go', 'see', 'home']);

const between = (low, high) => low + Math.random() * (high - low);
const facingOf = (dx, dy) => Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 4) : (dy > 0 ? 2 : 6);
const compass = name => Math.max(0, COMPASS.indexOf(name || 'se'));

export class Villager extends Actor {
  constructor(person, art, town) {
    super(person.look, {x: person.x, y: person.y, facing: person.flipped ? 'sw' : 'se'});
    const look = this.look;
    this.who = person.who;
    this.person = person;
    this.town = town;
    this.flipped = person.flipped; // working toward the left of the screen
    this.station = {x: person.x, y: person.y};
    this.body = person.body;       // the circle nobody walks into: it follows them
    this.z = this.ground = person.z;
    this.speed = look.speed || 2.2;                 // tiles a second
    this.stride = look.stride || this.speed * 0.8;  // tiles for one turn of the walk
    this.plan = town.hours ? person.day : [];       // without a clock they stay at work
    this.entry = null;     // what the day has them doing
    this.early = false;    // begun before its hour, because what came before was done
    this.todo = [{kind: 'job', on: true}]; // and how: one thing after the other, the first being done now
    this.home = null;      // {x, y, dx, dy, facing, thing, roofed}: their doorstep, the way in, the house
    this.hearth = null;    // the thing whose fire burns while they work
    this.inside = false;   // at home, behind the door
    this.alpha = 1;        // less in a doorway
    this.carrying = false; // the lamplighter's pole is in their paws
    this.way = 0;          // which of the four ways they last walked
    this.shift = Math.random() * 4; // seconds into the job, so that no two start together
    this.bump = 0;         // seconds left of a push at the bell
    this.heed = null;      // whoever they have turned to and wait on: the visitor
    this.away = 0;         // seconds since the visitor left
    this.asked = false;    // stopped on their way by being spoken to
    this.released = false; // and free to go on: the talk is over
    this.hails = false;    // near enough the visitor to be spoken to, though not turned to them
    this.company = null;   // one of the others, come for a word, or gone to for one
    this.partner = null;
    this.chat = 0;         // seconds of that
    this.murmur = false;   // the mouth moves, in a talk between two of them
    this.speaking = false; // the mouth moves, for the visitor
    this.spoken = 0;       // seconds of either
    this.turns = {};       // for each thing they speak of, how many lines were said

    const job = look.work;
    const sheet = art.get(job.image);
    // What the job leaves standing when the worker turns or walks away from
    // it: the counter with the bowl on it. Cut once from the strip of the job.
    this.stays = job.stays && sheet ? cutOut(sheet, look, job.stays) : null;
    // The drawings of the blink and of the mouth do not all sit quite where
    // the standing one does. They are put back on their feet, once.
    this.nudges = new Map();
    for (const path of [...Actor.sheetsOf(look), ...Villager.carriedOf(look)]) {
      const image = art.get(path);
      if (!image) continue;
      this.nudges.set(path, registered(image, look, look.columns, look.idle, [look.blink, ...look.talk]));
    }
    for (const path of Villager.toolsOf(look)) {
      const image = art.get(path), tool = look.tool;
      if (image) this.nudges.set(path, registered(image, look, tool.frames, tool.idle, [tool.blink, ...tool.talk]));
    }
  }

  // ---- What the others, and the game, ask of them ----

  // Whether they are turned to someone who is still there.
  get attending() {
    return Boolean(this.heed) && this.away === 0;
  }

  // Whether they are standing somewhere, with nothing in hand that cannot
  // wait: someone who comes close is then turned to.
  get settled() {
    const now = this.todo[0];
    return !now || now.kind === 'idle' || (now.kind === 'job' && now.on) || (now.kind === 'wait' && !now.busy);
  }

  // Whether they have come somewhere to see someone, and stand there.
  get calling() {
    const now = this.todo[0];
    return Boolean(now) && now.kind === 'idle' && now.visit && !this.inside;
  }

  // Whether they are at their job, working or stopped at it.
  get working() {
    const now = this.todo[0];
    return Boolean(now) && now.kind === 'job' && Boolean(now.on);
  }

  // What they could speak of now, the nearest to what they are doing first:
  // the names under which data/lines.json keeps their lines.
  get topics() {
    const entry = this.entry, now = this.todo[0];
    if (!entry) return ['work'];
    const name = entry.say || (entry.do === 'go' ? entry.to : entry.do === 'see' ? entry.who : entry.do);
    // On the way: to a spot, to someone, to the job, home; or to what is
    // tended, before the first of its spots is reached.
    const onTheWay = now && (now.kind === 'walk' || now.kind === 'leave') && (TRIPS.has(entry.do) || now.trip);
    const topics = [];
    if (this.inside) topics.push('home');
    else if (onTheWay) topics.push('to ' + (now.trip || name), 'walking');
    else if (this.company) topics.push('with ' + this.company.who, name);
    else topics.push(name);
    topics.push('work');
    return topics;
  }

  // One step of their life, "dt" seconds of the village long. "visitor" is
  // whoever walks about, Kurai, or nobody while the day is being caught up
  // with; "hour" is the time.
  live(dt, visitor, hour) {
    this.clock += dt;
    if (this.bump > 0) this.bump -= dt;
    this.notice(dt, visitor);
    this.mind(hour);
    if (this.heed || (this.company && this.settled)) {
      // Stopped, for someone.
      this.walking = false;
      if (this.company && !this.heed) this.face(this.company.x - this.x, this.company.y - this.y);
    } else {
      this.carryOn(dt);
    }
    if (this.speaking || this.murmur) this.spoken += dt;

    const place = this.town.place;
    this.ground = place.groundAt(this.x, this.y) ?? this.ground;
    const gap = this.ground - this.z;
    this.z += Math.sign(gap) * Math.min(Math.abs(gap), CLIMB * dt);
    this.body.x = this.x;
    this.body.y = this.y;
  }

  // The visitor: turned to when they come close to someone who stands, let
  // go when they leave. Someone on their way only notes that they could be
  // spoken to.
  notice(dt, visitor) {
    if (!visitor) {
      this.heed = null;
      this.hails = false;
      return;
    }
    const dx = visitor.x - this.x, dy = visitor.y - this.y;
    const far = Math.hypot(dx, dy);
    const level = Math.abs(visitor.z - this.z) < APART;
    // Someone with a line in the water ("busy") is left to it: nobody turns
    // to them unasked, and whoever had turned goes back to what they were
    // about once what they were saying has been read. The fisher goes on
    // dipping the net beside Kurai's float.
    const busy = Boolean(visitor.busy);
    if (!this.heed) {
      const near = far < (this.inside ? KNOCK : NOTICE) && level && (this.inside || this.alpha === 1);
      this.hails = near;
      if (near && this.settled && !busy) this.attend(visitor);
      return;
    }
    this.hails = false;
    if (!this.inside) this.face(dx, dy);
    const talk = this.town.talk;
    const saying = Boolean(talk) && talk.villager === this && !talk.over;
    const stays = far < (this.inside ? KNOCK + 0.5 : FORGET) && level && !(this.asked && this.released) && !(busy && !saying);
    if (stays) {
      this.away = 0;
      return;
    }
    this.away += dt;
    if (this.away > BACK) this.resume();
  }

  // Turn to someone. "asked" when they were on their way and were spoken to.
  attend(visitor, asked = false) {
    this.heed = visitor;
    this.asked = asked;
    this.released = false;
    this.away = 0;
    this.clock = 0;
    this.walking = false;
    this.hails = false;
    if (!this.inside) this.face(visitor.x - this.x, visitor.y - this.y, true);
  }

  // Back to what they were about: the job, from its first drawing.
  resume() {
    this.heed = null;
    this.away = 0;
    this.asked = false;
    this.speaking = false;
    if (this.working) this.shift = 0;
    if (this.company) this.face(this.company.x - this.x, this.company.y - this.y, true);
  }

  // The day: is it time for something else? What is in hand is finished
  // first when it cannot be left half done, and nobody leaves in the middle
  // of a line: but a line that has been said, and has had the time to be
  // read, holds nobody back.
  mind(hour) {
    const plan = this.plan;
    if (!plan.length) return;
    const now = this.todo[0];
    if (now && now.t !== undefined && (now.kind === 'enter' || now.kind === 'leave')) return; // not from a doorway
    const talk = this.town.talk;
    if (talk?.villager === this && !talk.over) return;
    if (this.town.receiver === this) return; // nor while something is on its way to their paws
    const due = dueAt(plan, hour);
    const over = !this.todo.length;
    if (!this.entry) return this.begin(due);
    if (TASKS.has(this.entry.do) && !over) return;
    if (over) {
      // Done: on to the next thing, though its hour has not come.
      const next = plan[(plan.indexOf(this.entry) + 1) % plan.length];
      this.begin(next);
      this.early = next !== due;
      return;
    }
    const ahead = (plan.indexOf(this.entry) - plan.indexOf(due) + plan.length) % plan.length;
    if (ahead === 0 || (ahead === 1 && this.early)) return;
    // What the hour asks for, but nothing that must be done is left out on the way to it.
    let n = plan.indexOf(this.entry), next;
    do {
      n = (n + 1) % plan.length;
      next = plan[n];
    } while (next !== due && !TASKS.has(next.do));
    this.begin(next);
  }

  // Take up one thing of the day: lay out what it takes, step by step.
  begin(entry) {
    const town = this.town, home = this.home;
    this.entry = entry;
    this.early = false;
    this.heed = null;
    this.speaking = false;
    const todo = this.todo = [];
    const go = (spot, soft = false) => todo.push({kind: 'walk', x: spot.x, y: spot.y, soft});
    const face = facing => todo.push({kind: 'aim', facing});
    if (this.inside && entry.do !== 'home') todo.push({kind: 'leave'});
    switch (entry.do) {
      case 'go':
      case 'see': {
        // To a spot of the place, or to where someone receives those who call.
        const spot = entry.do === 'go' ? town.spotFor(this, town.place.spots[entry.to]) : town.spotFor(this, town.named[entry.who]?.person.guests);
        if (spot) {
          go(spot, true);
          face(compass(spot.facing));
        }
        todo.push({kind: 'idle', visit: true});
        break;
      }
      case 'tend':
        todo.push({kind: 'call', fn: () => this.tend(entry, 0, true)});
        break;
      case 'home':
        if (home && !this.inside) {
          go(home);
          todo.push({kind: 'enter'});
        }
        todo.push({kind: 'idle'});
        break;
      case 'hang':
      case 'fold':
        // The curtain over their own door: out in the morning, in at night.
        if (!home) break;
        go(home);
        face(home.facing);
        todo.push({kind: 'wait', left: 0.4, busy: true}, {kind: 'roll', to: entry.do === 'hang' ? 1 : 0}, {kind: 'wait', left: 0.3, busy: true});
        break;
      case 'ring': {
        const spot = town.spotFor(this, town.place.spots[entry.at]), bell = spot && town.bellBy(spot);
        if (!spot) break;
        go(spot);
        face(compass(spot.facing));
        todo.push({kind: 'wait', left: 0.5, busy: true});
        for (let n = 0; n < (entry.times || 1); n++) todo.push({kind: 'toll', bell}, {kind: 'wait', left: TOLL, busy: true});
        break;
      }
      case 'light':
        // The round of the lanterns, pole in both paws.
        if (!town.round.length) break;
        town.unlit();
        this.carrying = true;
        todo.push({kind: 'call', fn: () => this.nextLamp(0)});
        break;
      default:
        go(this.station);
        todo.push({kind: 'job'});
    }
  }

  // Where the night has left them, when the game opens: at home if that is
  // what the hour says, and otherwise taking up the day from where they stand.
  wake(hour) {
    if (!this.plan.length) return;
    const due = dueAt(this.plan, hour);
    if (due.do === 'home' && this.home) {
      this.entry = due;
      this.todo = [{kind: 'idle'}];
      this.inside = true;
      this.alpha = 0;
      this.x = this.home.x;
      this.y = this.home.y;
      this.town.release(this);
    } else {
      this.begin(due);
    }
  }

  // Along the rack, or whatever is tended: a while at one spot, then at another.
  // "first" on the way to the first of them: they say where they are going.
  tend(entry, n, first = false) {
    const spots = [].concat(this.town.place.spots[entry.at] || []);
    if (!spots.length) return this.todo.push({kind: 'idle'});
    const spot = spots[n % spots.length];
    const next = spots.length > 1 ? (n + 1 + Math.floor(Math.random() * (spots.length - 1))) % spots.length : 0;
    this.todo.push(
      {kind: 'walk', x: spot.x, y: spot.y, trip: first ? entry.at : null}, {kind: 'aim', facing: compass(spot.facing)},
      {kind: 'wait', left: between(3.5, 8)}, {kind: 'call', fn: () => this.tend(entry, next)}
    );
  }

  // The next lantern of the round that is not lit: walk to where the pole
  // reaches it, light it, and so on to the last.
  nextLamp(n) {
    const round = this.town.round;
    while (n < round.length && Number.isFinite(round[n].thing.kindled)) n++;
    if (n >= round.length) return;
    const lamp = round[n], lights = this.look.lights;
    this.todo.push(
      {kind: 'walk', x: lamp.x, y: lamp.y},
      {kind: 'strip', cells: lamp.how.cells, at: lamp.how.at, pace: lights.pace, mirrored: lamp.mirrored, then: () => this.town.kindle(lamp.thing)},
      {kind: 'call', fn: () => this.nextLamp(n + 1)}
    );
  }

  // ---- One thing after the other ----

  // Go on with what is in hand for "dt" seconds. Each kind of step is a
  // method of its name, which answers with the time it did not need when it
  // is over, and with null when it is not.
  carryOn(dt) {
    let left = dt;
    for (let turns = 0; left > 0 && this.todo.length && turns < 60; turns++) {
      const now = this.todo[0];
      const spare = this[now.kind](now, left);
      if (spare === null) return;
      if (this.todo[0] === now) this.todo.shift();
      left = spare;
    }
  }

  job(now, dt) {
    if (!now.on) {
      now.on = true;
      this.shift = 0;
      this.walking = false;
      this.facing = this.flipped ? 2 : 0;
    }
    // The sound of the job, each time its drawing comes round: the hammer.
    const job = this.look.work, before = Math.floor(this.shift / job.pace);
    this.shift += dt;
    if (job.sound) {
      for (let n = Math.floor(this.shift / job.pace); n > before; n--) {
        if (n % job.frames !== job.sound.cell) continue;
        this.town.heard(this, job.sound);
        break;
      }
    }
    return null;
  }

  idle() {
    this.walking = false;
    return null;
  }

  wait(now, dt) {
    this.walking = false;
    now.left -= dt;
    return now.left <= 0 ? -now.left : null;
  }

  // Stand a given way: toward the well, the stall, the door.
  aim(now, dt) {
    this.facing = now.facing;
    return dt;
  }

  // Turn to one of the four sides: the one nearest to where (dx, dy) points.
  // Between two of them, the one that shows their face; and once turned,
  // they do not turn again for a step to the side.
  face(dx, dy, atOnce = false) {
    const angle = Math.atan2(dy, dx);
    const toward = facing => Math.cos(angle - facing * Math.PI / 4) + (facing < 4 ? FRONT : 0);
    let best = 0;
    for (const facing of [2, 4, 6]) if (toward(facing) > toward(best)) best = facing;
    if (atOnce || toward(best) > toward(this.facing) + SLACK) this.facing = best;
  }

  call(now, dt) {
    now.fn();
    return dt;
  }

  // The four drawings of a gesture, once through: the lantern.
  strip(now, dt) {
    if (now.t === undefined) {
      now.t = 0;
      this.walking = false;
      this.facing = now.mirrored ? 2 : 0;
    }
    now.t += dt;
    const long = now.cells.length * now.pace;
    if (!now.did && now.t >= now.at * now.pace) {
      now.did = true;
      now.then();
    }
    return now.t >= long ? now.t - long : null;
  }

  // The curtain of their house, let down or taken up.
  roll(now, dt) {
    const thing = this.home.thing;
    if (now.t === undefined) {
      now.t = 0;
      now.from = thing.hung ?? 1;
    }
    now.t += dt;
    const u = Math.min(1, now.t / ROLL);
    thing.hung = now.from + (now.to - now.from) * u * u * (3 - 2 * u);
    return u >= 1 ? now.t - ROLL : null;
  }

  // One stroke of the bell.
  toll(now, dt) {
    this.bump = LUNGE;
    this.town.toll(now.bell);
    return dt;
  }

  // Through the door: a few steps into the house, and gone.
  enter(now, dt) {
    const home = this.home, long = DOOR / this.speed;
    if (now.t === undefined) {
      now.t = 0;
      this.facing = home.facing;
      this.town.release(this);
    }
    const t = Math.min(long, now.t + dt), used = t - now.t;
    now.t = t;
    this.threshold(t / long, used);
    if (t < long) return null;
    this.inside = true;
    this.alpha = 0;
    this.walking = false;
    this.carrying = false;
    this.x = home.x;
    this.y = home.y;
    return dt - used;
  }

  // And out of it, when nobody stands on the doorstep.
  leave(now, dt) {
    const home = this.home, long = DOOR / this.speed;
    if (now.t === undefined) {
      if (this.town.taken(this, home.x, home.y)) return null;
      now.t = 0;
      this.inside = false;
      this.facing = (home.facing + 4) % 8;
    }
    const t = Math.min(long, now.t + dt), used = t - now.t;
    now.t = t;
    this.threshold(1 - t / long, used);
    if (t < long) return null;
    this.alpha = 1;
    this.town.restore(this);
    return dt - used;
  }

  // In a doorway, "along" of the way in.
  threshold(along, used) {
    const home = this.home;
    this.x = home.x + home.dx * DOOR * along;
    this.y = home.y + home.dy * DOOR * along;
    this.alpha = 1 - along ** 1.5;
    this.stepped(used * this.speed);
  }

  // Walk on toward a spot: from where they are to the middle of their half
  // tile, from there to the next, and at the end to the very spot.
  walk(now, dt) {
    const town = this.town, footing = town.footingOf(this);
    if (!now.route) {
      const goal = footing.nearest(now.x, now.y), from = footing.nearest(this.x, this.y);
      const steps = footing.toward(goal);
      if (goal < 0 || from < 0 || steps[from] < 0) {
        // No way there. The day goes on all the same.
        if (!town.lost.has(this.who + now.x + now.y)) {
          town.lost.add(this.who + now.x + now.y);
          console.warn(`${this.who} finds no way to ${now.x}, ${now.y}`);
        }
        this.x = now.x;
        this.y = now.y;
        this.walking = false;
        return dt;
      }
      now.route = {steps, plain: steps, goal, cell: from, to: null, held: 0, tried: 0, past: false};
    }
    const route = now.route;
    let left = this.speed * dt;
    while (left > 1e-9) {
      if (!route.to) {
        route.to = this.next(route, now, footing);
        if (!route.to) {
          this.walking = false;
          return left / this.speed;
        }
        const dx = route.to.x - this.x, dy = route.to.y - this.y;
        if (Math.abs(dx) + Math.abs(dy) > 1e-6) {
          this.facing = facingOf(dx, dy);
          this.way = this.facing / 2;
        }
      }
      const dx = route.to.x - this.x, dy = route.to.y - this.y, far = Math.abs(dx) + Math.abs(dy);
      const go = Math.min(far, left);
      if (far > 1e-9) {
        const x = this.x + dx / far * go, y = this.y + dy / far * go;
        const inTheWay = town.inTheWay(this, x, y, route.past);
        if (inTheWay) return this.held(now, route, inTheWay, dt, footing) ? 0 : null;
        this.x = x;
        this.y = y;
        this.stepped(go);
      }
      left -= go;
      if (go >= far - 1e-9) {
        this.x = route.to.x;
        this.y = route.to.y;
        if (route.to.cell !== undefined) route.cell = route.to.cell;
        route.to = null;
      }
    }
    route.held = route.tried = 0;
    return null;
  }

  // Someone is in the way. Wait a moment; then look for a way round them;
  // and if it is one of the village who will not move either, slip past in
  // the end. A spot that is taken is as good as reached from close by.
  // Returns true when this is as far as they will go.
  held(now, route, inTheWay, dt, footing) {
    this.walking = false;
    route.held += dt;
    if (route.held - route.tried < WAIT) return false;
    route.tried = route.held;
    const shut = this.town.shutFor(this, footing);
    shut[route.cell] = 0;
    if (shut[route.goal]) {
      if (now.soft && route.steps[route.cell] >= 0 && route.steps[route.cell] <= NEARLY) return true;
    } else {
      // Round them, if that is a few steps more: not round the whole village.
      const steps = footing.toward(route.goal, shut);
      if (steps[route.cell] >= 0 && steps[route.cell] <= route.plain[route.cell] + ROUND) {
        route.steps = steps;
        route.to = null;
        return false;
      }
    }
    if (inTheWay.villager && route.held > GIVE) route.past = true;
    return false;
  }

  // The next point to walk to, or null at the end of the way.
  next(route, now, footing) {
    const {steps, cell} = route;
    if (cell < 0 || steps[cell] < 0) return null;
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    if (steps[cell] === 0) {
      if (!near(now.x, this.x)) return {x: now.x, y: this.y};
      if (!near(now.y, this.y)) return {x: this.x, y: now.y};
      return null;
    }
    const [cx, cy] = footing.middle(cell);
    if (!near(cx, this.x)) return {x: cx, y: this.y, cell};
    if (!near(cy, this.y)) return {x: this.x, y: cy, cell};
    // Downhill on the numbers; straight on rather than turning, when both do.
    for (let k = 0; k < 4; k++) {
      const n = (this.way + [0, 1, 3, 2][k]) % 4;
      if (!(footing.ways[cell] & (1 << n))) continue;
      const beyond = cell + WAYS[n].dx + WAYS[n].dy * footing.across;
      if (steps[beyond] === steps[cell] - 1) {
        const [x, y] = footing.middle(beyond);
        return {x, y, cell: beyond};
      }
    }
    return null;
  }

  // Ground covered: the walk advances with it, so that feet do not slide.
  stepped(go) {
    this.walking = true;
    this.cycle = (this.cycle + go / this.stride) % 1;
  }

  mouth(open) {
    if (open && !this.speaking) this.spoken = 0;
    this.speaking = open;
  }

  // ---- How they are drawn ----

  // Which drawing to show now. At work, one of the four of the job; lighting
  // a lantern, one of those four. Otherwise walking, standing, blinking or
  // speaking, the way they face: with the tool in hand when they have
  // stopped at the job, with the pole in both paws on the lamplighter's
  // round, between two lanterns; and the shift that puts each drawing on
  // its feet.
  pose() {
    const {look} = this, now = this.todo[0];
    const turned = this.heed || this.company;
    if (!turned && now) {
      if (now.kind === 'job' && now.on) {
        const job = look.work;
        const frame = Math.floor(this.shift / job.pace) % job.frames;
        return {image: job.image, cell: frame, columns: job.frames, mirrored: this.flipped, alpha: this.alpha, job: true};
      }
      if (now.kind === 'strip' && now.t !== undefined) {
        const lights = look.lights;
        const cell = now.cells[Math.min(now.cells.length - 1, Math.floor(now.t / now.pace))];
        return {image: lights.image, cell, columns: lights.frames, mirrored: now.mirrored, alpha: this.alpha};
      }
    }
    const pose = super.pose();
    const talking = (this.speaking || this.murmur) && !this.walking;
    const mouth = cells => cells[(Math.floor(this.spoken / MOUTH) + 1) % cells.length];
    if (this.working && look.tool) {
      // Stopped at the job: the tool stays in hand.
      const tool = look.tool;
      pose.image = tool.sheets.replace('{facing}', sheetOf(look, COMPASS[this.facing])[0]);
      pose.cell = talking ? mouth(tool.talk) : pose.cell === look.blink ? tool.blink : tool.idle;
      pose.columns = tool.frames;
    } else {
      if (talking) pose.cell = mouth(look.talk);
      const carry = this.carrying && look.lights?.carry;
      if (carry) {
        // The same ten drawings, as the art lead drew them with the pole;
        // and the ends of the pole alone, which the night keeps its dots
        // off: a shaft that thin would be lost under them.
        const side = sheetOf(look, COMPASS[this.facing])[0];
        pose.image = carry.sheets.replace('{facing}', side);
        if (carry.kept) pose.kept = carry.kept.replace('{facing}', side);
      }
    }
    pose.nudge = this.nudges.get(pose.image)?.[pose.cell] || null;
    if (this.bump > 0) {
      // A push at the bell: forward and back, the way they face.
      const reach = 26 * Math.sin(Math.PI * (1 - this.bump / LUNGE));
      const [bx, by] = project(Math.cos(this.facing * Math.PI / 4), Math.sin(this.facing * Math.PI / 4));
      const [nx, ny] = pose.nudge || [0, 0];
      pose.nudge = [nx + (pose.mirrored ? -1 : 1) * bx / 143 * reach, ny + by / 143 * reach];
    }
    pose.alpha = this.alpha;
    return pose;
  }

  // Which side they look to, on the picture: 1 to the right, -1 to the left.
  get leans() {
    return !this.inside && this.pose().mirrored ? -1 : 1;
  }

  // Where their head is on the picture, in source pixels: [left, top, right,
  // bottom]. A bubble points there. At home it is their door that speaks.
  head() {
    if (this.inside) {
      const [px, py] = this.doorway();
      return [px - 44, py - 236, px + 44, py - 128];
    }
    const {look} = this;
    const [x0, y0, x1, y1] = look.head;
    const [ax, ay] = look.anchor;
    const [px, py] = project(this.x, this.y, this.z);
    return this.pose().mirrored ? [px + ax - x1, py + y0 - ay, px + ax - x0, py + y1 - ay] : [px + x0 - ax, py + y0 - ay, px + x1 - ax, py + y1 - ay];
  }

  // And their whole figure, roughly: where a click or a finger is on them.
  figure() {
    if (this.inside) {
      const [px, py] = this.doorway();
      return [px - 64, py - 236, px + 64, py + 10];
    }
    const [left, top, right] = this.head();
    const [, py] = project(this.x, this.y, this.z);
    const grow = (right - left) * 0.12;
    return [left - grow, top, right + grow, py + 10];
  }

  // The foot of their door, on the picture.
  doorway() {
    const home = this.home;
    return project(home.x + home.dx * DOOR, home.y + home.dy * DOOR, this.town.place.groundAt(home.x, home.y) ?? this.z);
  }

  // The strips that stand with the tool of the job in hand.
  static toolsOf(look) {
    return look.tool ? [...new Set(COMPASS.map(facing => look.tool.sheets.replace('{facing}', sheetOf(look, facing)[0])))] : [];
  }

  // The sheets that walk and stand with the lamplighter's pole in hand; and
  // with "kept", the ends of the pole alone, cell for cell.
  static carriedOf(look, kept = false) {
    const sheets = look.lights?.carry?.[kept ? 'kept' : 'sheets'];
    return sheets ? [...new Set(COMPASS.map(facing => sheets.replace('{facing}', sheetOf(look, facing)[0])))] : [];
  }

  // The sheets a place needs for its people.
  static sheetsFor(place) {
    return place.people.flatMap(({look}) => [
      ...Actor.sheetsOf(look), look.work.image, ...Villager.toolsOf(look),
      ...(look.lights ? [look.lights.image, ...Villager.carriedOf(look), ...Villager.carriedOf(look, true)] : [])
    ]);
  }
}

export class People {
  // "script" is data/lines.json. "sound" makes their voices heard, "life"
  // rings the bell with them, and "hours" is the clock they live by: without
  // it they stay at work, as on the editor's desk.
  constructor(place, art, script, {sound = null, life = null, hours = null} = {}) {
    this.place = place;
    this.art = art;
    this.script = script;
    this.sound = sound;
    this.life = life;
    this.hours = hours;
    this.hour = hours ? hours.hour : 9;
    this.when = hours ? hours.now : 9; // the hour, counted from the first midnight: a lamp remembers which evening it was lit
    this.rang = -Infinity; // when the sound of a job was last made, on the clock of the page
    this.quiet = false;  // true while the day is being caught up with: nothing is heard, nobody is in the way
    this.visitor = null;
    this.near = null;    // the one a key speaks to: the nearest who could answer
    this.talk = null;    // what is being said: {villager, name, text, shown, said, wait, rest, over}
    this.receiver = null; // whoever is being handed something that has not reached them yet
    this.lost = new Set();
    this.round = [];     // the lanterns the lamplighter lights, in the order of the round
    this.footings = new Map();
    // What never moves: the things, and what a job stands at. The bodies of
    // the people, and a cat asleep, are where they are only for now.
    this.fixed = new Set(place.solids.filter(solid => {
      const owner = place.owner.get(solid);
      return owner && owner.body !== solid;
    }));
    this.all = place.people.map(person => new Villager(person, art, this));
    this.named = Object.fromEntries(this.all.map(villager => [villager.who, villager]));
    // What a job leaves standing where it is done, for the view to draw when
    // the worker is not at it.
    this.left = this.all.filter(villager => villager.stays).map(villager => {
      const {look, person, stays} = villager;
      const at = person.solids[1] || person;
      return {
        villager, image: stays, sx: 0, sy: 0, w: stays.width, h: stays.height, ax: look.anchor[0], ay: look.anchor[1],
        x: person.x, y: person.y, z: person.z, mirrored: person.flipped, alpha: 1,
        box: {x0: at.x, y0: at.y, x1: at.x, y1: at.y, z0: person.z, z1: person.z + 2}
      };
    });
    if (!hours) return;

    for (const villager of this.all) this.house(villager);
    const lighter = this.all.find(villager => villager.look.lights && villager.plan.some(entry => entry.do === 'light'));
    if (lighter) this.round = this.roundOf(lighter);
    this.rehearse();
  }

  // ---- Their houses, and what they light ----

  // Someone's house: the building their doorstep is at, and which way is in.
  // From now on its lamp says whether they are in, its curtain hangs when
  // they have hung it, and its fire burns when they work at it.
  house(villager) {
    const at = villager.person.home;
    if (!at) return;
    let thing = null, least = 1.5;
    for (const other of this.place.things) {
      if (!other.traits.footprint || other.gone) continue;
      const far = gapTo(other.box, at.x, at.y);
      if (far < least) {
        least = far;
        thing = other;
      }
    }
    if (!thing) {
      console.warn(`${villager.who} has a doorstep and no house at it`);
      return;
    }
    const {x0, y0, x1, y1} = thing.box;
    const dx = Math.max(x0, Math.min(x1, at.x)) - at.x, dy = Math.max(y0, Math.min(y1, at.y)) - at.y;
    const facing = at.facing ? compass(at.facing) : facingOf(dx, dy);
    villager.home = {
      x: at.x, y: at.y, facing, thing,
      dx: Math.round(Math.cos(facing * Math.PI / 4)), dy: Math.round(Math.sin(facing * Math.PI / 4)),
      roofed: gapTo(thing.box, villager.station.x, villager.station.y) < ROOFED
    };
    thing.occupied = false;
    if (villager.plan.some(entry => entry.do === 'hang' || entry.do === 'fold')) thing.hung = 0;
    if (thing.traits.fire && villager.home.roofed) {
      villager.hearth = thing;
      thing.burning = false;
    }
  }

  // Say, of each house, whether its owner is in, or about it: at the
  // counter under its roof, at its door with the curtain, on the doorstep
  // coming or going. Not when they only walk past on their way elsewhere.
  // And of each fire whether someone is working at it.
  tell() {
    for (const villager of this.all) {
      const home = villager.home;
      if (!home) continue;
      const about = !villager.entry || ABOUT.has(villager.entry.do);
      // In, or about the house: come up to it, and not yet gone further than
      // round its corner, so that the windows do not blink as the cook walks
      // from the door to the counter.
      const near = home.thing.occupied ? ROUND_THE_CORNER : ROOFED;
      home.thing.occupied = villager.inside || (about && gapTo(home.thing.box, villager.x, villager.y) < near);
      if (villager.hearth) villager.hearth.burning = villager.working;
    }
  }

  // The lanterns the lamplighter can reach, each with the spot to light it
  // from, in the order of a round that starts and ends at the lamplighter's
  // door. The pole is as the art lead drew it: held out low, half raised,
  // or raised high (the "ways" of the catalog, each with the point of its
  // drawing where the tip of the pole is). So the spot is where the feet
  // must be for the tip to touch the wick, on the picture, with the pole to
  // the right or to the left: on the lantern's own ground or on a terrace
  // above or below it. Where the ground does not allow that to the pixel, a
  // spot from which the tip comes within "miss" pixels of the wick will do.
  // A lantern no such spot can be found for is never lit: nobody can get to
  // it, and a lantern does not light itself.
  roundOf(villager) {
    const {place, art} = this, look = villager.look, lights = look.lights;
    const footing = this.footingOf(villager);
    const start = villager.home || villager.station;
    const reach = footing.toward(footing.nearest(start.x, start.y));
    const round = [];
    for (const thing of place.things) {
      const traits = thing.traits;
      const light = traits.light && art.get(traits.light);
      // A house lights its own windows.
      if (!light || thing.gone || (traits.footprint && !traits.floats)) continue;
      const [wx, wy] = traits.wick || wickOf(light);
      const [fx, fy] = project(thing.x, thing.y, thing.z);
      const sx = fx + (thing.flipped ? thing.anchor[0] - wx : wx - thing.anchor[0]), sy = fy + wy - thing.anchor[1];
      let best = null;
      // Somewhere to stand, and what it costs: a climb, a turn to the left,
      // standing behind the lantern where the tip of the pole is hidden,
      // a way of holding the pole that is not the first, a miss.
      const stand = (how, order, mirrored, x, y, miss) => {
        const tile = place.tile(Math.floor(x), Math.floor(y));
        if (!tile || !tile.walk || tile.stairs || !footing.free(x, y)) return;
        const cell = footing.nearest(x, y);
        if (cell < 0 || reach[cell] < 0) return;
        const cost = Math.abs(tile.level - thing.z) + (mirrored ? 0.2 : 0) + (x + y < thing.x + thing.y ? 4 : 0) + 0.6 * order + miss / 6;
        if (!best || cost < best.cost) best = {thing, x, y, mirrored, how, cell, cost, miss};
      };
      lights.ways.forEach((how, order) => {
        const tx = how.tip[0] - look.anchor[0], ty = how.tip[1] - look.anchor[1];
        for (const mirrored of [false, true]) {
          for (let z = thing.z - 6; z <= thing.z + 6; z++) {
            const [x, y] = unproject(sx - (mirrored ? -tx : tx), sy - ty, z);
            if (place.tile(Math.floor(x), Math.floor(y))?.level === z) stand(how, order, mirrored, x, y, 0);
          }
        }
      });
      if (!best && lights.miss) {
        lights.ways.forEach((how, order) => {
          const tx = how.tip[0] - look.anchor[0], ty = how.tip[1] - look.anchor[1];
          for (const mirrored of [false, true]) {
            // About where the feet would be on the lantern's own ground.
            const [cx, cy] = unproject(sx - (mirrored ? -tx : tx), sy - ty, thing.z);
            for (let y = cy - 2; y <= cy + 2; y += 0.05) {
              for (let x = cx - 2; x <= cx + 2; x += 0.05) {
                const level = place.tile(Math.floor(x), Math.floor(y))?.level;
                if (level === undefined) continue;
                const [px, py] = project(x, y, level);
                const miss = Math.hypot(px + (mirrored ? -tx : tx) - sx, py + ty - sy);
                if (miss <= lights.miss) stand(how, order, mirrored, x, y, miss);
              }
            }
          }
        });
      }
      if (!best) {
        console.info(`The pole does not reach the ${thing.kind} at ${thing.x}, ${thing.y}: it stays dark`);
        thing.kindled = null;
        continue;
      }
      thing.kindled = null; // until rehearse() says which evening it was last lit
      round.push(best);
    }
    if (round.length < 2) return round;
    // The shortest round that can be found: always on to the nearest lantern
    // not lit, then set right wherever turning a stretch of it round makes
    // it shorter.
    const home = footing.nearest(start.x, start.y);
    const fields = round.map(lamp => footing.toward(lamp.cell));
    const far = (a, b) => a < 0 ? (b < 0 ? 0 : fields[b][home]) : b < 0 ? fields[a][home] : fields[a][round[b].cell];
    let order = [];
    const left = new Set(round.keys());
    for (let at = -1; left.size;) {
      let next = -1;
      for (const n of left) if (next < 0 || far(at, n) < far(at, next)) next = n;
      left.delete(next);
      order.push(next);
      at = next;
    }
    const long = list => list.reduce((sum, n, i) => sum + far(i ? list[i - 1] : -1, n), far(list[list.length - 1], -1));
    for (let better = true; better;) {
      better = false;
      for (let i = 0; i < order.length - 1; i++) {
        for (let j = i + 1; j < order.length; j++) {
          const tried = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
          if (long(tried) < long(order) - 1e-9) {
            order = tried;
            better = true;
          }
        }
      }
    }
    return order.map(n => round[n]);
  }

  // The evening begins: no lantern is lit.
  unlit() {
    for (const lamp of this.round) lamp.thing.kindled = null;
  }

  // The pole has touched a wick.
  kindle(thing) {
    thing.kindled = this.when;
  }

  // The bell nearest to a spot.
  bellBy(spot) {
    let bell = null, least = Infinity;
    for (const thing of this.place.things) {
      if (!thing.traits.bell) continue;
      const far = Math.hypot(thing.x - spot.x, thing.y - spot.y);
      if (far < least) {
        least = far;
        bell = thing;
      }
    }
    return bell;
  }

  toll(bell) {
    if (bell && this.life && !this.quiet) this.life.toll(bell);
  }

  // The sound of someone's job, heard from where they work: the smith's
  // hammer coming down. The hours may be hurried; the ear is not.
  heard(villager, {name, loud = 1}) {
    if (!this.life || this.quiet) return;
    const now = performance.now() / 1000;
    if (now - this.rang < APACE) return;
    this.rang = now;
    this.life.hear(name, villager.x, villager.y, loud);
  }

  // ---- Getting about ----

  // The ground as someone of their girth can walk it.
  footingOf(villager) {
    const radius = villager.look.radius;
    let footing = this.footings.get(radius);
    if (!footing) this.footings.set(radius, footing = new Footing(this.place, radius, [...this.fixed]));
    return footing;
  }

  // One of the places to stand of a spot, when it has several: the first
  // that nobody else stands at or is walking to.
  spotFor(villager, spots) {
    const list = [].concat(spots || []);
    const close = (at, spot) => Math.hypot(at.x - spot.x, at.y - spot.y) < 0.5;
    const taken = spot => this.all.some(other => other !== villager && !other.inside &&
      (close(other, spot) || other.todo.some(step => step.kind === 'walk' && close(step, spot))));
    return list.find(spot => !taken(spot)) || list[0] || null;
  }

  // Whoever stands in the way of a villager about to be at (x, y): the
  // visitor, another villager, a cat asleep. Only someone they are getting
  // nearer to counts, so that two who touch can part. "past" when they have
  // waited long enough to slip past another villager.
  inTheWay(villager, x, y, past) {
    if (this.quiet) return null;
    const closer = (other, reach) => {
      const far = Math.hypot(other.x - x, other.y - y);
      return far < reach && far < Math.hypot(other.x - villager.x, other.y - villager.y);
    };
    const radius = villager.look.radius;
    const visitor = this.visitor;
    if (visitor && closer(visitor, radius + visitor.look.radius + CLEAR)) return {visitor};
    for (const solid of this.place.solids) {
      if (solid.r === undefined || solid === villager.body || this.fixed.has(solid)) continue;
      const other = this.place.owner.get(solid);
      if (other && past) continue;
      if (closer(solid, radius + solid.r + CLEAR)) return other ? {villager: other} : {solid};
    }
    return null;
  }

  // Whether someone stands at a point: a doorstep, before coming out on it.
  taken(villager, x, y) {
    if (this.quiet) return false;
    const radius = villager.look.radius;
    const visitor = this.visitor;
    if (visitor && Math.hypot(visitor.x - x, visitor.y - y) < radius + visitor.look.radius + CLEAR) return true;
    return this.place.solids.some(solid => solid.r !== undefined && solid !== villager.body && !this.fixed.has(solid) &&
      Math.hypot(solid.x - x, solid.y - y) < radius + solid.r + CLEAR);
  }

  // The half tiles a villager cannot be on just now, for whoever stands there.
  shutFor(villager, footing) {
    const shut = new Uint8Array(footing.across * footing.down);
    const radius = villager.look.radius;
    const close = (x, y, reach) => {
      for (let j = Math.floor((y - reach) * 2); j <= Math.floor((y + reach) * 2); j++) {
        for (let i = Math.floor((x - reach) * 2); i <= Math.floor((x + reach) * 2); i++) {
          if (i < 0 || j < 0 || i >= footing.across || j >= footing.down) continue;
          if (Math.hypot(i / 2 + 0.25 - x, j / 2 + 0.25 - y) < reach) shut[j * footing.across + i] = 1;
        }
      }
    };
    const visitor = this.visitor;
    if (visitor) close(visitor.x, visitor.y, radius + visitor.look.radius + 0.12);
    for (const solid of this.place.solids) {
      if (solid.r !== undefined && solid !== villager.body && !this.fixed.has(solid)) close(solid.x, solid.y, radius + solid.r + 0.12);
    }
    return shut;
  }

  // Someone goes indoors: nobody bumps into them any more. And comes out.
  release(villager) {
    this.place.solids = this.place.solids.filter(solid => solid !== villager.body);
  }

  restore(villager) {
    if (!this.place.solids.includes(villager.body)) this.place.solids.push(villager.body);
  }

  // ---- Every frame ----

  // Those who are out of doors, for the view to draw; and what their jobs
  // have left standing where nobody is working.
  get shown() {
    return this.all.filter(villager => !villager.inside);
  }

  get props() {
    return this.left.filter(prop => !(prop.villager.working && !prop.villager.heed && !prop.villager.company));
  }

  // Open the game at the hour it is: live the day through from the small
  // hours, when everyone was in bed, to now, with nobody watching.
  rehearse() {
    const span = ((this.hours.hour - BASE) % 24 + 24) % 24 * HOUR;
    const from = this.hours.now - span / HOUR;
    this.quiet = true;
    // The lanterns were lit the evening before, and burn until their morning.
    for (const lamp of this.round) lamp.thing.kindled = from - ((BASE - LIT) % 24 + 24) % 24;
    for (const villager of this.all) villager.wake(BASE);
    for (let t = 0; t < span; t += STEP) this.step(Math.min(STEP, span - t), null, from + t / HOUR);
    this.tell();
    this.quiet = false;
  }

  // "dt" seconds of the village, for all of them. "when" is the hour,
  // counted from the first midnight: 27 is three in the morning of the
  // second day.
  step(dt, visitor, when) {
    const hour = (when % 24 + 24) % 24;
    this.when = when;
    this.hour = hour;
    if (!this.quiet) this.pair();
    for (const villager of this.all) villager.live(dt, visitor, hour);
    this.tell();
  }

  // Two of them have a word when one has come to see the other, or to the
  // spot where the other stands: they turn to each other, and whatever the
  // one who was there was doing waits. They speak in turn. One of them
  // turning to the visitor does not end it: it is what they then speak of.
  pair() {
    for (const villager of this.all) villager.partner = null;
    for (const caller of this.all) {
      if (!caller.calling || caller.partner) continue;
      let found = null, least = WORD;
      for (const other of this.all) {
        if (other === caller || other.inside || other.partner || !other.settled || other.alpha < 1) continue;
        if (Math.abs(other.z - caller.z) >= APART) continue;
        const far = Math.hypot(other.x - caller.x, other.y - caller.y);
        if (far < least) {
          least = far;
          found = other;
        }
      }
      if (!found) continue;
      caller.partner = found;
      found.partner = caller;
      found.leads = false;
      caller.leads = true;
    }
    for (const villager of this.all) {
      if (villager.partner !== villager.company) {
        if (!villager.partner && villager.working) villager.shift = 0;
        villager.company = villager.partner;
        villager.chat = 0;
        villager.clock = 0;
        if (villager.company) villager.face(villager.company.x - villager.x, villager.company.y - villager.y, true);
      }
      villager.murmur = false;
    }
  }

  update(dt, visitor) {
    this.visitor = visitor;
    const when = this.hours ? this.hours.now : 9, rate = this.hours ? this.hours.rate : 1;
    for (let left = dt * rate; left > 1e-9; left -= STEP) this.step(Math.min(STEP, left), visitor, when);

    // Those who are having a word: one speaks, then the other.
    for (const villager of this.all) {
      const other = villager.company;
      if (!other || !villager.leads || villager.heed || other.heed) continue;
      const before = villager.chat;
      villager.chat += dt;
      const beat = villager.chat % SAY[4];
      villager.murmur = beat >= SAY[0] && beat < SAY[1];
      other.murmur = beat >= SAY[2] && beat < SAY[3];
      const speaker = villager.murmur ? villager : other.murmur ? other : null;
      if (speaker && Math.floor(before / 0.11) !== Math.floor(villager.chat / 0.11)) this.voice(speaker, visitor, HUM);
    }

    // Whoever is next to the visitor: the one a key speaks to. Not quite
    // the nearest, when two are as near: the one it was a moment ago.
    let near = null, least = Infinity;
    for (const villager of this.all) {
      if (!villager.attending && !villager.hails) continue;
      const far = Math.hypot(visitor.x - villager.x, visitor.y - villager.y) + (villager.attending ? 0 : 0.6) - (villager === this.near ? NEARER : 0);
      if (far < least) {
        least = far;
        near = villager;
      }
    }
    this.near = near;
    const talk = this.talk;
    if (!talk) return;
    // Whoever walks away is not called back.
    if (!talk.villager.attending) return this.hush();
    // The line is lettered a letter at a time, with a breath at each mark;
    // the mouth moves for as long as it takes. It is said in the time of
    // the village: with the clock hurried, so is the line.
    if (talk.shown < talk.text.length) {
      talk.wait -= dt * rate;
      while (talk.wait <= 0 && talk.shown < talk.text.length) {
        const letter = talk.text[talk.shown++];
        const more = talk.shown < talk.text.length;
        talk.wait += 1 / PEN + (more && talk.text[talk.shown] === ' ' ? BREATH[letter] || 0 : 0);
        if (/\S/.test(letter) && talk.voiced++ % SYLLABLE === 0) this.voice(talk.villager, visitor);
      }
    }
    talk.villager.mouth(talk.shown < talk.text.length);
    // Said, and left up long enough to be read: their day may call them
    // away now (mind()), and someone who was stopped on their way, or in
    // the middle of something, goes on with it without being told to.
    if (talk.shown >= talk.text.length) {
      talk.rest += dt * rate;
      talk.over = talk.rest >= READ[0] + READ[1] * talk.text.length;
      if (talk.over && talk.villager.asked) this.hush();
    }
  }

  // ---- What they say ----

  // The part of the day an hour belongs to: "morning", "night"...
  partOf(hour) {
    for (const [name, [from, to]] of Object.entries(this.script.hours)) {
      if (from <= to ? hour >= from && hour < to : hour >= from || hour < to) return name;
    }
    return Object.keys(this.script.hours)[0];
  }

  // What someone has to say now: the lines kept under the first of their
  // topics that has any, by the part of the day when they are kept so.
  // "about" names those lines, to count how many of them were said.
  linesOf(villager, hour) {
    const part = this.partOf(hour);
    const theirs = this.script.people[villager.who] || {};
    for (const topic of villager.topics) {
      const kept = theirs[topic];
      const lines = Array.isArray(kept) ? kept : kept?.[part];
      if (lines?.length) return {about: Array.isArray(kept) ? topic : topic + ' ' + part, lines};
    }
    return {about: '', lines: []};
  }

  // The visitor asks: a click or a tap on someone, or a key, which is for
  // whoever is next to them now, not for whoever spoke last. Someone who was
  // silent says their next line, stopping for it if they were on their way;
  // a line still being lettered is finished at once; and when they have said
  // all they have to say of what they are doing, the bubble closes. Returns
  // true when there was someone to speak to.
  speak(villager, hour) {
    const who = villager || this.near;
    if (!who) return false;
    if (!who.attending) {
      if (!who.hails || !this.visitor) return false;
      who.attend(this.visitor, true);
    }
    let talk = this.talk;
    if (talk && talk.villager !== who) {
      this.hush();
      talk = null;
    }
    if (talk && talk.shown < talk.text.length) {
      talk.shown = talk.text.length;
      who.mouth(false);
      return true;
    }
    const {about, lines} = this.linesOf(who, hour);
    if (!lines.length || (talk && (talk.said >= lines.length || talk.about !== about))) {
      this.hush();
      return true;
    }
    this.say(who, about, lines, talk ? talk.said + 1 : 1);
    return true;
  }

  // What someone is called: "The cook".
  nameOf(villager) {
    return this.script.people[villager.who]?.name || villager.who;
  }

  // Someone begins a line: the next of "lines", which are kept under
  // "about". "said" is how many they have said of those since they were
  // first asked; "told" is what happened to bring it on, in words, for those
  // who do not see the picture.
  say(who, about, lines, said = 1, told = '') {
    const turn = who.turns[about] || 0;
    who.turns[about] = turn + 1;
    this.talk = {
      villager: who, about, said, told,
      name: this.nameOf(who),
      text: lines[turn % lines.length],
      shown: 0, wait: 0.12, voiced: 0, rest: 0, over: false
    };
  }

  hush() {
    if (!this.talk) return;
    this.talk.villager.mouth(false);
    this.talk.villager.released = true; // someone stopped on their way goes on
    this.talk = null;
  }

  // ---- What they are handed ----

  // Whoever could be handed something now: the one a key speaks to, when
  // data/lines.json has them say anything of it.
  get taker() {
    const who = this.near, theirs = who && this.script.people[who.who];
    return theirs && this.visitor && (theirs.given || theirs.refused) ? who : null;
  }

  // What someone makes of a fish of some kind held out to them, as
  // data/lines.json has it. Under "refused" are their lines for keeping their
  // paws to themselves: because of what they are doing, by the name their
  // lines for it are kept under ("home", behind the door; "light", on the
  // round with the pole), or because of what it is, by its kind, or any
  // "fish". Under "given", by its kind or for any "fish", are those for
  // taking it. What they are doing counts before what it is, and its kind
  // before any fish. Each is a list of lines, or four lists by part of the
  // day. Returns {taken, about, lines}, or null for someone with nothing to
  // say of it: nothing is held out to them.
  answerTo(villager, kind, hour) {
    const part = this.partOf(hour);
    const theirs = this.script.people[villager.who] || {};
    const under = (name, key) => {
      const kept = theirs[name]?.[key];
      const lines = Array.isArray(kept) ? kept : kept?.[part];
      return lines?.length ? {taken: name === 'given', about: `${name} ${key}`, lines} : null;
    };
    // The last of their topics is only what they fall back on for a line.
    for (const doing of villager.topics.slice(0, -1)) {
      const answer = under('refused', doing);
      if (answer) return answer;
    }
    return under('refused', kind) || under('given', kind) || under('refused', 'fish') || under('given', 'fish');
  }

  // The visitor holds something out to whoever is next to them, who stops
  // for it as for a word; a bubble that was open closes. Returns null when
  // nobody is there to hold it out to, and otherwise who it is, whether they
  // take it, and "answer", to be called for what they say of it: at once for
  // someone who will not have it, and for someone who takes it, when it is
  // in their paws. Until then nothing calls them away.
  offer(kind, hour) {
    const who = this.taker;
    const made = who && this.answerTo(who, kind, hour);
    if (!made) return null;
    // Someone stopped on their way goes on by themselves once they have answered.
    const asked = who.attending ? who.asked : true;
    this.hush();
    who.attend(this.visitor, asked);
    if (made.taken) this.receiver = who;
    return {
      villager: who, taken: made.taken,
      answer: (told = '') => {
        if (this.receiver === who) this.receiver = null;
        // Whoever walked away meanwhile is not called back.
        if (who.attending) this.say(who, made.about, made.lines, 1, told);
      }
    };
  }

  // A syllable of their voice, heard from where they stand.
  voice(villager, visitor, loud = 1) {
    if (!this.sound || this.quiet || !visitor) return;
    const far = Math.hypot(visitor.x - villager.x, visitor.y - villager.y);
    const pan = (project(villager.x, villager.y)[0] - project(visitor.x, visitor.y)[0]) / 1100;
    this.sound.play('voice', {gain: loud * 0.8 / (1 + (far / 6) ** 2), pan: Math.max(-0.8, Math.min(0.8, pan)), pitch: villager.look.voice || 1});
  }
}

// How far a point is from the ground a thing stands on, in tiles.
function gapTo({x0, y0, x1, y1}, x, y) {
  return Math.hypot(x - Math.max(x0, Math.min(x1, x)), y - Math.max(y0, Math.min(y1, y)));
}

// What the day asks for at an hour: the last thing whose hour has come, and
// before the first of the day, the last of the day before.
function dueAt(plan, hour) {
  let due = plan[plan.length - 1];
  for (const entry of plan) if (entry.from <= hour) due = entry;
  return due;
}

// Where the light of a lamp is, on its -light.png: the middle of what is lit.
function wickOf(image) {
  const w = Math.ceil(image.naturalWidth / 2), h = Math.ceil(image.naturalHeight / 2);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext('2d', {willReadFrequently: true});
  pen.drawImage(image, 0, 0, w, h);
  const data = pen.getImageData(0, 0, w, h).data;
  let weight = 0, sx = 0, sy = 0;
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3];
    if (a < 128) continue;
    weight += a;
    sx += a * (i % w);
    sy += a * Math.floor(i / w);
  }
  canvas.width = 0;
  return weight ? [2 * sx / weight + 1, 2 * sy / weight + 1] : [image.naturalWidth / 2, image.naturalHeight / 2];
}

// A part of one drawing of a strip, alone on a cell of its own: "shape" is
// its outline, in pixels of the cell.
function cutOut(sheet, look, {cell, shape}) {
  const [w, h] = cellOf(look);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext('2d');
  pen.beginPath();
  shape.forEach(([x, y], n) => n ? pen.lineTo(x, y) : pen.moveTo(x, y));
  pen.closePath();
  pen.clip();
  pen.drawImage(sheet, cell * w, 0, w, h, 0, 0, w, h);
  return canvas;
}

// How far some drawings of a sheet must be moved to stand where the
// standing one does: {cell: [dx, dy]}, in source pixels. "still" is the cell
// of the standing drawing and "others" those that follow it: the blink, the
// two of the mouth. The feet tell: the lower part of each figure is laid
// over that of the standing one, and the shift that fits best is kept.
// ART.md gives every drawing of a sheet the same ground point; this only
// holds them to it.
function registered(image, look, columns, still, others) {
  const [w, h] = cellOf(look);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext('2d', {willReadFrequently: true});
  const inkOf = cell => {
    pen.clearRect(0, 0, w, h);
    pen.drawImage(image, w * (cell % columns), h * Math.floor(cell / columns), w, h, 0, 0, w, h);
    const data = pen.getImageData(0, 0, w, h).data;
    const ink = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      ink[i] = data[i * 4 + 3] * (255 - (0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2])) / 255;
    }
    return ink;
  };
  const top = Math.floor(h * 0.55);
  const apart = (a, b, dx, dy, step) => {
    let sum = 0;
    for (let y = top; y < h - SEARCH; y += step) {
      for (let x = SEARCH; x < w - SEARCH; x += step) sum += Math.abs(a[y * w + x] - b[(y - dy) * w + x - dx]);
    }
    return sum;
  };
  const standing = inkOf(still);
  const nudges = {};
  for (const cell of new Set(others)) {
    if (cell === still) continue;
    const ink = inkOf(cell);
    let best = [0, 0], least = apart(standing, ink, 0, 0, 3);
    for (let dx = -SEARCH; dx <= SEARCH; dx++) {
      const error = apart(standing, ink, dx, 0, 3);
      if (error < least) {
        least = error;
        best = [dx, 0];
      }
    }
    const [about] = best;
    least = Infinity;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = Math.max(-SEARCH, about - 2); dx <= Math.min(SEARCH, about + 2); dx++) {
        // Without a clear gain, a drawing is left where it is.
        const error = apart(standing, ink, dx, dy, 2) * (dx || dy ? 1.04 : 1);
        if (error < least) {
          least = error;
          best = [dx, dy];
        }
      }
    }
    if (best[0] || best[1]) nudges[cell] = best;
  }
  canvas.width = 0;
  return nudges;
}
