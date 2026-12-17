// Start the game: read the catalog and the place, load the art they need,
// then run the loop that listens, moves and draws.

import {Place} from './place.js';
import {Actor} from './actor.js';
import {Input} from './input.js';
import {View} from './render.js';
import {Life} from './life.js';
import {Sound} from './sound.js';
import {Hours} from './hours.js';
import {People, Villager} from './people.js';
import {Bubbles} from './bubble.js';
import {Fishing} from './fishing.js';
import {Save} from './save.js';
import {Bag} from './bag.js';
import {Giving} from './giving.js';
import {project, screenToWorldDirection} from './iso.js';

const ARRIVE = 0.08; // tiles: close enough to the finger to stop
const DEPART = 0.25; // tiles: far enough from it to set off again
const STROLL = 0.45; // of full speed: with Shift held, or with the finger close by
const SOFTEST = 1.5; // device pixels per CSS pixel: never less sharp than this, to keep up
const CLOSE = 230;   // source pixels from the feet to the finger: nearer than this is a stroll
const FAR = 430;     // and further than this, full speed
const SPEAK = ['Space', 'Enter', 'KeyE']; // the keys that speak to someone, and fish where nobody is there to speak to
const ROD = 'KeyF';  // the key that is only for the rod: it casts beside someone who would answer the others
const BAG = 'KeyB';  // the key that opens the bag, and closes it
const GIVE = 'KeyG'; // the key that hands a fish from the bag to whoever has turned to Kurai

async function readJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not read ${path}`);
  return response.json();
}

// A drawing not inked yet is still a pencil sketch: where art/sprites has no
// PNG of that name, the one in art/sketches is shown instead. Nothing else
// changes, so inking a drawing is only a matter of saving it in art/sprites.
const INKED = 'art/sprites/';
const SKETCHED = 'art/sketches/';

async function loadArt(paths) {
  const art = new Map();
  const sketched = [];
  const load = async path => {
    const image = new Image();
    image.src = path;
    try {
      await image.decode();
      return image;
    } catch {
      return null;
    }
  };
  await Promise.all([...new Set(paths)].map(async path => {
    let image = await load(path);
    if (!image && path.startsWith(INKED)) {
      image = await load(SKETCHED + path.slice(INKED.length));
      if (image) sketched.push(path.slice(INKED.length, -4));
    }
    if (!image) throw new Error(`Could not load ${path}`);
    art.set(path, image);
  }));
  if (sketched.length) console.info(`Still in pencil (art/sketches): ${sketched.sort().join(', ')}`);
  return art;
}

async function start() {
  // The game opens on the village. index.html?place=name opens
  // data/places/name.json instead. Adding &guides outlines the tiles, &debug
  // shows what is solid and what moves, and &still leaves out the life of
  // the place: no wind, no animals, no sound, no evening. &hour=20 opens it
  // at eight in the evening instead of nine in the morning.
  const query = new URLSearchParams(location.search);
  const wanted = query.get('place') || 'village';
  if (!/^[\w-]+$/.test(wanted)) throw new Error('That is not the name of a place');
  const [catalog, data, script] = await Promise.all([
    readJson('data/catalog.json'), readJson(`data/places/${wanted}.json`), readJson('data/lines.json')
  ]);

  const preview = query.has('desk') && window.frameElement?.villageDraft;
  const place = new Place(preview?.file === wanted ? preview.data : data, catalog);
  const look = catalog.actors.kurai;
  const alive = !query.has('still') && Boolean(catalog.life);
  // The rod, the float, the fish and the bag (fishing.js), where the place is alive.
  const tackle = alive && catalog.fishing ? catalog.fishing : null;
  const art = await loadArt([
    ...Actor.sheetsOf(look),
    ...place.things.map(thing => thing.image),
    // Those who live in the place: standing two ways, and at their job.
    ...Villager.sheetsFor(place),
    // What lights up in the evening: the -light.png of a house or a lantern.
    ...(alive ? place.things.map(thing => thing.traits.light).filter(Boolean) : []),
    ...place.slabs.flatMap(slab => {
      const ground = catalog.grounds[slab.tile.ground] || {};
      return [ground.image, ground.face, ground.step];
    }).filter(Boolean),
    // The animals, the smoke and the leaves, and the lettering of the sounds.
    ...(alive ? Object.values(catalog.life).flatMap(group => Object.values(group)).map(sheet => sheet?.image).filter(Boolean) : []),
    ...(tackle ? Fishing.sheetsOf(tackle) : [])
  ]);

  const canvas = document.querySelector('#view');
  const sound = new Sound();
  const life = alive ? new Life(place, catalog, art, sound) : null;
  const asked = Number(query.get('hour'));
  const hours = alive ? new Hours(query.has('hour') && Number.isFinite(asked) ? asked : 9) : null;
  // Those of the place, and what they say (data/lines.json). Their day is
  // caught up with here, before the view asks which lamps they have lit.
  const people = place.people.length ? new People(place, art, script, {sound, life, hours}) : null;
  const view = new View(canvas, place, art, catalog, {
    guides: query.has('guides'), debug: query.has('debug'), life, hours, tone: document.querySelector('#tone')
  });
  const input = new Input(canvas);
  const player = new Actor(look, preview?.file === wanted ? preview.at : place.start);
  player.z = player.ground = place.groundAt(player.x, player.y) ?? 0;

  // What Kurai keeps from one day to the next (save.js): the bag. Where the
  // place has water to fish in, the rod; and the bag wherever Kurai goes.
  const said = document.querySelector('#said');
  const save = new Save();
  const fishing = tackle && view.sea && place.fishing.length ? new Fishing(place, view, life, art, tackle, save, said) : null;
  if (fishing) fishing.people = people;
  const bag = tackle ? new Bag(document.querySelector('#bag'), document.querySelector('#catch'), art, tackle, save, () => fishing && fishing.pending) : null;
  // And what is in the bag can be given to those of the place (giving.js).
  const giving = bag && people ? new Giving(people, life, art, tackle, save, said) : null;

  // A key, or a click or a finger on someone who could answer, on the three
  // dots over their head or on their bubble, makes them speak. Where one can
  // fish, the same keys cast the line when nobody is there to answer them,
  // and F casts it whoever is there; a click or a finger on the water casts
  // it that way. With the line out, any of them pulls: there is no time to
  // choose. B opens the bag, and so does a press on it where it stands. G
  // hands whoever would answer a fish from the bag: the only kind there is
  // in it, or the one that is pressed in the bag, which G opens to choose.
  const bubbles = new Bubbles(document.querySelector('#talk'), view, said);
  const hourNow = () => hours ? hours.hour : 9;
  if (giving) {
    // Whoever a fish could be handed to: "the cook".
    bag.taker = () => {
      const who = giving.taker;
      return who ? people.nameOf(who).toLowerCase() : null;
    };
    bag.onGive = kind => {
      bag.hide();
      giving.give(kind, player, hourNow());
    };
  }
  input.claim = (x, y) => {
    if (people) {
      const villager = bubbles.press(x, y);
      if (villager && people.speak(villager, hourNow())) return true;
    }
    if (!fishing) return false;
    if (!fishing.locked && fishing.onBag(x, y)) {
      bag.show();
      return true;
    }
    return fishing.press(x, y, player, hourNow());
  };
  addEventListener('keydown', event => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (bag && bag.open) {
      if (event.code === 'Escape' || event.code === BAG) {
        bag.hide();
        event.preventDefault();
      }
      return; // the other keys are for the open bag: the one on its cross closes it
    }
    if (event.target instanceof HTMLButtonElement) return; // the key is for the button it is on
    if (event.code === BAG && bag) {
      bag.show();
    } else if (event.code === GIVE && giving) {
      const kinds = giving.kinds;
      if (!giving.taker) return;
      if (kinds.length > 1) bag.show();
      else giving.give(kinds[0], player, hourNow());
      event.preventDefault();
    } else if (event.code === ROD || SPEAK.includes(event.code)) {
      const rod = event.code === ROD;
      // The line is out: pull. Otherwise speak, or cast.
      if (fishing && (rod || fishing.locked) && fishing.act(player, hourNow())) event.preventDefault();
      else if (!rod && people && people.speak(null, hourNow())) event.preventDefault();
      else if (!rod && fishing && fishing.act(player, hourNow())) event.preventDefault();
    }
  });

  // Where the player wants to go: a direction in the world, as long as the
  // pace they want, from a stroll to full speed.
  let arrived = false;
  function intent() {
    const keys = input.keys;
    // Nobody walks with the bag open, or with a line in the water: a key to
    // walk brings the line in first, and whatever was at it is left.
    if (bag && bag.open) return {x: 0, y: 0};
    if (fishing && fishing.locked) {
      if (keys.x || keys.y) fishing.leave();
      if (fishing.locked) return {x: 0, y: 0};
    }
    if (keys.x || keys.y) {
      const pace = input.slow ? STROLL : 1;
      const [x, y] = screenToWorldDirection(keys.x, keys.y);
      return {x: x * pace, y: y * pace};
    }
    if (input.pointer) {
      const [x, y] = view.worldAt(input.pointer.x, input.pointer.y, player.z);
      const dx = x - player.x;
      const dy = y - player.y;
      const distance = Math.hypot(dx, dy);
      arrived = distance < (arrived ? DEPART : ARRIVE);
      if (!arrived) {
        // A finger held close to Kurai is followed at a stroll; further off, faster.
        const [sx, sy] = project(dx, dy);
        const reach = (Math.hypot(sx, sy) - CLOSE) / (FAR - CLOSE);
        const pace = STROLL + (1 - STROLL) * Math.max(0, Math.min(1, reach));
        return {x: dx / distance * pace, y: dy / distance * pace};
      }
    } else {
      arrived = false;
    }
    return {x: 0, y: 0};
  }

  // Sound: it starts with the first key or finger, as browsers require, and
  // M or the button in the corner silences it.
  const button = document.querySelector('#mute');
  const showMuted = () => {
    button.setAttribute('aria-pressed', String(sound.muted));
    button.setAttribute('aria-label', sound.muted ? 'Sound is off. Turn it on' : 'Sound is on. Turn it off');
    button.title = sound.muted ? 'Sound on (M)' : 'Sound off (M)';
  };
  if (life) {
    button.hidden = false;
    showMuted();
    button.addEventListener('click', () => {
      sound.mute();
      showMuted();
      button.blur();
    });
    addEventListener('keydown', event => {
      if (event.code !== 'KeyM' || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      sound.mute();
      showMuted();
    });
    for (const gesture of ['pointerdown', 'pointerup', 'touchend', 'keydown']) {
      addEventListener(gesture, () => sound.wake(), {capture: true, passive: true});
    }
    document.addEventListener('visibilitychange', () => sound.pause(document.hidden));
  }

  // The hour: a small sun, or the moon, crossing a corner of the page. T
  // moves the clock forward for as long as it is held, and so does a finger
  // kept on the sun.
  const dial = document.querySelector('#hour');
  const shown = {text: '', x: NaN, sun: null};
  function showHour() {
    const {sun, along} = hours.sky;
    // From one end of the horizon to the other, over the top.
    const x = Math.round((30 - 21 * Math.cos(Math.PI * along)) * 10) / 10;
    const y = Math.round((31 - 22 * Math.sin(Math.PI * along)) * 10) / 10;
    if (x !== shown.x || sun !== shown.sun) {
      shown.x = x;
      shown.sun = sun;
      dial.classList.toggle('night', !sun);
      dial.querySelector('.body').setAttribute('transform', `translate(${x} ${y})`);
    }
    if (hours.text !== shown.text) {
      shown.text = hours.text;
      dial.setAttribute('aria-label', `It is ${shown.text}. Hold to move the clock forward`);
      dial.title = `${shown.text} · hold to move the clock forward (T)`;
    }
  }
  if (hours) {
    dial.hidden = false;
    showHour();
    const held = new Set(); // what is holding the clock: the key, a finger, the button's own key
    const hold = (by, down) => {
      if (down) held.add(by);
      else held.delete(by);
      hours.hurried = held.size > 0;
    };
    addEventListener('keydown', event => {
      if (event.code === 'KeyT' && !event.metaKey && !event.ctrlKey && !event.altKey) hold('key', true);
    });
    addEventListener('keyup', event => { if (event.code === 'KeyT') hold('key', false); });
    dial.addEventListener('pointerdown', event => {
      dial.setPointerCapture?.(event.pointerId);
      hold('finger', true);
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) dial.addEventListener(end, () => hold('finger', false));
    // A finger leaves the sun as it found it: the keys go on speaking to the village, not to the button.
    dial.addEventListener('pointerup', () => dial.blur());
    dial.addEventListener('keydown', event => { if (event.code === 'Space' || event.code === 'Enter') hold('button', true); });
    dial.addEventListener('keyup', () => hold('button', false));
    dial.addEventListener('contextmenu', event => event.preventDefault());
    const letGo = () => {
      held.clear();
      hours.hurried = false;
    };
    addEventListener('blur', letGo);
    dial.addEventListener('blur', () => hold('button', false));
    document.addEventListener('visibilitychange', () => { if (document.hidden) letGo(); });
  }

  document.querySelector('#notice').hidden = true;

  // If the screen cannot be drawn in time at its full sharpness, draw it a
  // little less sharp: a smooth picture matters more than a crisp one. A
  // phone saving its battery shows thirty frames a second however little
  // there is to draw, so only a pace well under that counts as not keeping
  // up, and a step down that does not bring the frames sooner is taken
  // back. &sharp in the address leaves the sharpness alone.
  // "pace" keeps count: over the last two seconds or so, the milliseconds a
  // frame took to work out (life) and to draw, and from one frame to the next.
  const pace = {slow: 0, counted: 0, since: performance.now(), life: 0, draw: 0, frame: 0, worst: 0, sums: [0, 0, 0, 0]};
  function keepUp(elapsed, now, lifeTime, drawTime) {
    if (now - pace.since < 3000 || elapsed > 250) return; // not while loading, nor after a pause
    pace.counted++;
    if (elapsed > 38) pace.slow++;
    pace.sums[0] += lifeTime;
    pace.sums[1] += drawTime;
    pace.sums[2] += elapsed;
    pace.sums[3] = Math.max(pace.sums[3], lifeTime + drawTime);
    if (pace.counted < 120) return;
    [pace.life, pace.draw, pace.frame] = pace.sums.map(sum => sum / pace.counted);
    pace.worst = pace.sums[3];
    const sharpness = Math.min(view.cap, window.devicePixelRatio || 1);
    if (pace.trial) {
      // The picture was made less sharp two seconds ago. If the frames do
      // not come sooner for it, drawing was never what held them back (a
      // browser can pace a page for reasons of its own): give the sharpness
      // back and leave it alone from now on.
      if (pace.frame > pace.trial.frame * 0.88) {
        view.cap = pace.trial.cap;
        pace.settled = true;
        console.info(`Drawing at ${Math.min(view.cap, window.devicePixelRatio || 1)} pixels per point again: it was not the drawing`);
      }
      pace.trial = null;
    } else if (pace.slow > 40 && !pace.settled && !query.has('sharp') && sharpness > SOFTEST) {
      pace.trial = {cap: view.cap, frame: pace.frame};
      view.cap = Math.max(SOFTEST, sharpness - 0.5);
      console.info(`Drawing at ${view.cap} pixels per point, to keep up`);
    }
    pace.slow = pace.counted = 0;
    pace.sums.fill(0);
  }

  let before = performance.now();
  function frame(now) {
    const elapsed = now - before;
    const dt = Math.min(elapsed / 1000, 0.05);
    before = now;
    view.fit();
    if (!view.scale) view.look(player, 0);
    const t0 = performance.now();
    player.update(dt, intent(), place);
    if (people) {
      people.update(dt, player);
      // The camera stays on whoever is speaking, or about to be handed something.
      view.company = people.talk ? people.talk.villager : giving ? giving.receiver : null;
    }
    if (hours) {
      hours.update(dt);
      showHour();
    }
    if (life) life.update(dt, player);
    // The line, in seconds of ours however fast the clock is moved.
    if (fishing) fishing.update(dt, player, hourNow(), people);
    if (giving) giving.update(dt);
    if (bag) bag.refresh();
    view.look(player, dt);
    const t1 = performance.now();
    // What a job has left standing, and what is Kurai's: the line, the catch, a fish on its way to someone.
    const props = [people && people.props, fishing && fishing.sprites, giving && giving.sprites].flatMap(list => list || []);
    view.draw([player], people ? people.shown : [], props);
    bubbles.draw(people, player, dt);
    keepUp(elapsed, now, t1 - t0, performance.now() - t1);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // For the console, and for checking the game from outside.
  window.kurai = {place, player, view, input, life, sound, pace, hours, people, bubbles, fishing, save, bag, giving};
}

start().catch(error => {
  console.error(error);
  const notice = document.querySelector('#notice');
  notice.textContent = error.message;
  notice.hidden = false;
});
