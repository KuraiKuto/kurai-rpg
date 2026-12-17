// What Kurai keeps from one day to the next. For now that is the bag: how
// many of each fish are in it.
//
// It is kept in the browser, under one name, as a small piece of JSON with a
// version number: {"version": 1, "bag": {"sardine": 3, "bream": 1}}. It is
// written the moment something changes, a fish caught or a fish handed to
// someone, so closing the page loses nothing.
// A browser that keeps nothing for a page (some private windows) still plays:
// "kept" is then false, and the bag lasts as long as the page.
//
// The same game open in two windows shares the bag: what one writes, the
// other reads before it writes in its turn.

const STORE = 'kurai.save';
const VERSION = 1;
const MOST = 9999; // of one kind: nothing in the bag counts higher

export class Save {
  constructor() {
    this.kept = true;        // whether the browser keeps it
    this.bag = {};           // kind → how many
    this.heard = new Set();  // those to tell when the bag changes
    this.read();
    // Another window caught something.
    addEventListener('storage', event => {
      if (event.key !== STORE && event.key !== null) return;
      this.read();
      this.tell();
    });
  }

  // Take what the browser has kept. Anything that is not a count of
  // something is left out; a save from a later version of the game is read
  // for what it has in common with this one.
  read() {
    let stored = null;
    try {
      stored = JSON.parse(localStorage.getItem(STORE) || 'null');
    } catch (error) {
      // Closed to the page, or not JSON: an empty bag.
      if (error.name !== 'SyntaxError') this.kept = false;
    }
    const bag = {};
    if (stored && typeof stored === 'object' && stored.bag && typeof stored.bag === 'object') {
      for (const [kind, count] of Object.entries(stored.bag)) {
        if (Number.isFinite(count) && count >= 1) bag[kind] = Math.min(MOST, Math.floor(count));
      }
    }
    this.bag = bag;
  }

  write() {
    try {
      localStorage.setItem(STORE, JSON.stringify({version: VERSION, bag: this.bag}));
      this.kept = true;
    } catch {
      // Full, or closed to the page: the bag lasts as long as the page does.
      this.kept = false;
    }
  }

  // One more of a kind in the bag.
  add(kind) {
    this.bag[kind] = Math.min(MOST, (this.bag[kind] || 0) + 1);
    this.write();
    this.tell();
  }

  // One fewer: it was handed to someone. False when there was none to take.
  take(kind) {
    if (!(this.bag[kind] >= 1)) return false;
    this.bag[kind]--;
    if (this.bag[kind] < 1) delete this.bag[kind];
    this.write();
    this.tell();
    return true;
  }

  // How many there are in the bag, of every kind.
  get count() {
    return Object.values(this.bag).reduce((sum, count) => sum + count, 0);
  }

  listen(heard) {
    this.heard.add(heard);
  }

  tell() {
    for (const heard of this.heard) heard(this);
  }
}
