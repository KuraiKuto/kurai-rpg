// What the player is asking for, whatever they ask it with.
//
// Keys give a direction on screen, and Shift asks for a stroll. A mouse
// button or a finger held down gives a point on screen to walk toward,
// unless the game claims it for something else: a press on someone to speak
// to. Nothing here knows about the world.

const KEYS = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0]
};
// The same four letters by what is printed on the key, so that W, A, S and D
// also work on keyboards where they are not in the usual place (AZERTY).
const LETTERS = {w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD'};

export class Input {
  constructor(surface) {
    this.held = new Map(); // physical key → the direction it stands for
    this.pointer = null;   // {id, x, y} in CSS pixels, while held
    this.slow = false;     // Shift is held: walk slowly
    this.claim = null;     // (x, y) => true when a press there is not for walking

    addEventListener('keydown', event => {
      this.slow = event.shiftKey;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const name = KEYS[event.code] ? event.code : LETTERS[event.key.toLowerCase()];
      if (!name) return;
      event.preventDefault();
      this.held.set(event.code, KEYS[name]);
    });
    addEventListener('keyup', event => {
      this.slow = event.shiftKey;
      this.held.delete(event.code);
    });
    const release = () => {
      this.held.clear();
      this.pointer = null;
      this.slow = false;
    };
    addEventListener('blur', release);
    document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

    surface.addEventListener('pointerdown', event => {
      if (this.pointer || (event.pointerType === 'mouse' && event.button !== 0)) return;
      event.preventDefault();
      if (this.claim && this.claim(event.clientX, event.clientY)) return;
      surface.setPointerCapture?.(event.pointerId);
      this.pointer = {id: event.pointerId, x: event.clientX, y: event.clientY};
    });
    surface.addEventListener('pointermove', event => {
      if (this.pointer?.id !== event.pointerId) return;
      this.pointer.x = event.clientX;
      this.pointer.y = event.clientY;
    });
    const lift = event => {
      if (this.pointer?.id === event.pointerId) this.pointer = null;
    };
    surface.addEventListener('pointerup', lift);
    surface.addEventListener('pointercancel', lift);
    surface.addEventListener('contextmenu', event => event.preventDefault());
  }

  // The direction held on the keys, on screen: x and y are -1, 0 or 1.
  get keys() {
    let x = 0;
    let y = 0;
    for (const [dx, dy] of this.held.values()) {
      x += dx;
      y += dy;
    }
    return {x: Math.sign(x), y: Math.sign(y)};
  }
}
