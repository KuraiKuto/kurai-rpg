// Every sound of the village. There are no audio files: each sound is made
// here when it is needed, from a few oscillators and a little filtered noise.
//
// Two of them never stop, the sea and the wind; the game says how near the
// water is and how hard it blows. The others are played once, where something
// happens: a step, a wave, a gull, the bell. All of it goes through one soft
// filter and one limiter, so that the whole stays warm and quiet.
//
// A browser lets a page make sound only once the player has touched it: wake()
// is called on the first key or finger, and does nothing before that.

const STORE = 'kurai.muted';
const LEVEL = 0.9;   // of the whole
const VOICE = 0.5;   // of each sound played once: a step is a small thing
const WARMTH = 5200; // Hz: nothing sharper than this gets out
const FADE = 0.08;   // seconds, to mute and to come back

export class Sound {
  // "context" is only given to make the sounds somewhere else than in the
  // loudspeaker: tools/sounds.html draws them and weighs them.
  constructor(context = null) {
    this.muted = false;
    this.given = Boolean(context);
    try {
      this.muted = !context && localStorage.getItem(STORE) === '1';
    } catch {
      // Storage can be closed to the page; the game then starts with sound.
    }
    this.ctx = null;
    this.played = {}; // how many times each sound was asked for, heard or not
    if (context) this.build(context);
  }

  // From a key or a finger: start, or start again.
  wake() {
    if (this.muted) return;
    try {
      if (!this.ctx) {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        this.build(new Context({latencyHint: 'interactive'}));
      }
      if (this.ctx.state !== 'running') this.ctx.resume();
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(LEVEL, now, FADE);
    } catch (error) {
      console.warn('No sound:', error.message);
    }
  }

  mute(muted = !this.muted) {
    this.muted = muted;
    try {
      localStorage.setItem(STORE, muted ? '1' : '0');
    } catch {
      // Not remembered, then.
    }
    if (!muted) return this.wake();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(0, now, FADE / 3);
    // Once silent, stop working altogether.
    setTimeout(() => { if (this.muted && ctx.state === 'running') ctx.suspend(); }, 400);
  }

  // The page went to the background, or came back.
  pause(hidden) {
    if (!this.ctx || this.muted) return;
    if (hidden) this.ctx.suspend();
    else this.ctx.resume();
  }

  get awake() {
    return Boolean(this.ctx) && !this.muted && (this.given || this.ctx.state === 'running');
  }

  build(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = LEVEL;
    this.master.connect(ctx.destination);
    const limiter = ctx.createDynamicsCompressor();
    // Only the bell reaches it: everything else goes through as it was made.
    limiter.threshold.value = -6;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.3;
    limiter.connect(this.master);
    const warm = ctx.createBiquadFilter();
    warm.type = 'lowpass';
    warm.frequency.value = WARMTH;
    warm.Q.value = 0.4;
    warm.connect(limiter);
    this.bus = warm;

    // Two seconds of hiss, and four of a deep rumble: every noise is cut
    // from one of these.
    const rate = ctx.sampleRate;
    this.hiss = ctx.createBuffer(1, 2 * rate, rate);
    const white = this.hiss.getChannelData(0);
    for (let i = 0; i < white.length; i++) white[i] = Math.random() * 2 - 1;
    this.rumble = ctx.createBuffer(1, 4 * rate, rate);
    const brown = this.rumble.getChannelData(0);
    let last = 0;
    for (let i = 0; i < brown.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      brown[i] = last * 3.5;
    }
    // The end of the rumble is bent to meet its beginning, so the loop does not click.
    const blend = Math.floor(rate / 4);
    for (let i = 0; i < blend; i++) {
      const k = i / blend;
      brown[brown.length - blend + i] = brown[brown.length - blend + i] * (1 - k) + brown[i] * k;
    }

    // The sea: a rumble that is always there, and the hiss of the wash over it.
    const loop = (buffer, rateOf = 1) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = rateOf;
      source.start(0, Math.random() * buffer.duration);
      return source;
    };
    const through = (source, type, frequency, q) => {
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.bus);
      return {filter, gain};
    };
    this.sea = through(loop(this.rumble), 'lowpass', 460, 0.5);
    this.wash = through(loop(this.hiss, 0.9), 'bandpass', 1300, 0.5);
    // The wind: a band of hiss that opens in the gusts, and, high on the
    // hill, a thin whistle over it.
    this.wind = through(loop(this.hiss, 0.8), 'bandpass', 420, 1.1);
    this.whistle = through(loop(this.hiss, 1.1), 'bandpass', 1000, 5);
  }

  // What never stops. Each number is from 0 to 1.
  //   sea    how near the water is
  //   swell  where the wave on the shore is: 1 as it breaks
  //   air    how open to the wind the place is: 1 at the top of the hill
  //   gust   how hard it blows there, now
  ambience({sea, swell, air, gust}) {
    if (!this.awake) return;
    const now = this.ctx.currentTime;
    const set = (param, value, time = 0.25) => param.setTargetAtTime(value, now, time);
    set(this.sea.gain.gain, sea * (0.115 + 0.045 * swell));
    set(this.wash.gain.gain, sea * sea * (0.015 + 0.063 * swell), 0.15);
    set(this.wash.filter.frequency, 900 + 900 * swell);
    const blow = air * (0.25 + 0.75 * gust);
    set(this.wind.gain.gain, 0.2 * blow);
    set(this.wind.filter.frequency, 340 + 380 * gust);
    set(this.whistle.gain.gain, 0.04 * air * air * gust * gust);
    set(this.whistle.filter.frequency, 900 + 450 * gust);
  }

  // Play a sound once. "gain" is how near it is (1: here), "pan" where it is
  // from left (-1) to right (1).
  play(name, {gain = 1, pan = 0, ...how} = {}) {
    this.played[name] = (this.played[name] || 0) + 1;
    const voice = VOICES[name];
    if (!voice || !this.awake || gain < 0.02) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = VOICE * Math.min(1, gain);
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(panner).connect(this.bus);
    } else {
      out.connect(this.bus);
    }
    voice(new Kit(ctx, out, this.hiss), ctx.currentTime + 0.005, how);
  }
}

// What a sound is made with.
class Kit {
  constructor(ctx, out, hiss) {
    this.ctx = ctx;
    this.out = out;
    this.hiss = hiss;
  }

  // A gain that rises to "peak" in "attack" seconds and dies away in "decay".
  swell(at, peak, attack, decay, into = this.out) {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    gain.connect(into);
    return gain;
  }

  // A note. "glide" is a list of [seconds after the start, Hz] it slides through.
  tone(at, {type = 'sine', from, glide = [], peak, attack = 0.004, decay, into}) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    for (const [after, hz] of glide) osc.frequency.exponentialRampToValueAtTime(hz, at + after);
    osc.connect(this.swell(at, peak, attack, decay, into));
    osc.start(at);
    osc.stop(at + attack + decay + 0.05);
    return osc;
  }

  // A breath of noise through a filter, which can slide too.
  breath(at, {type = 'bandpass', from, glide = [], q = 1, peak, attack = 0.003, decay, into}) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.hiss;
    source.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, at);
    for (const [after, hz] of glide) filter.frequency.exponentialRampToValueAtTime(hz, at + after);
    source.connect(filter).connect(this.swell(at, peak, attack, decay, into));
    source.start(at, Math.random() * 1.5);
    source.stop(at + attack + decay + 0.05);
    return filter;
  }

  // A filter everything sent to it goes through.
  filter(type, frequency, q = 1, into = this.out) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    filter.connect(into);
    return filter;
  }

  // A slow wobble added to a parameter: the purr of a cat, the cry of a gull.
  wobble(at, param, hz, depth, seconds) {
    const osc = this.ctx.createOscillator();
    osc.frequency.value = hz;
    const amount = this.ctx.createGain();
    amount.gain.value = depth;
    osc.connect(amount).connect(param);
    osc.start(at);
    osc.stop(at + seconds);
  }
}

// A number near x: no two steps sound quite the same.
const near = (x, by = 0.08) => x * (1 + (Math.random() * 2 - 1) * by);

const VOICES = {
  // A foot on planks: the knock of hollow wood.
  tok(kit, at) {
    const f = near(172, 0.1);
    kit.tone(at, {from: f * 1.25, glide: [[0.05, f]], peak: 0.5, decay: 0.13});
    kit.tone(at, {from: near(430, 0.1), peak: 0.14, decay: 0.05});
    kit.breath(at, {from: near(1000), q: 2.5, peak: 0.22, decay: 0.03});
  },

  // A foot on stone: light and dry.
  tap(kit, at) {
    kit.breath(at, {from: near(2100, 0.12), q: 3, peak: 1, decay: 0.035});
    kit.tone(at, {from: near(640, 0.1), peak: 0.24, decay: 0.04});
    kit.tone(at, {from: 150, glide: [[0.04, 110]], peak: 0.28, decay: 0.05});
  },

  // A foot on packed earth: the same step, duller.
  earth(kit, at) {
    kit.tone(at, {from: near(120), glide: [[0.06, 82]], peak: 0.44, decay: 0.09});
    kit.breath(at, {type: 'lowpass', from: near(700, 0.15), q: 0.7, peak: 0.24, decay: 0.05});
  },

  // A foot on sand: a few grains giving way.
  crunch(kit, at) {
    const grit = kit.filter('highpass', 1300, 0.7);
    for (const [after, peak] of [[0, 0.58], [near(0.03, 0.3), 0.75], [near(0.066, 0.3), 0.46]]) {
      kit.breath(at + after, {from: near(2900, 0.2), q: 1.4, peak, attack: 0.004, decay: near(0.035, 0.3), into: grit});
    }
    kit.tone(at, {from: 105, glide: [[0.05, 78]], peak: 0.2, decay: 0.07});
  },

  // A foot in the grass: blades brushed aside.
  fshh(kit, at) {
    kit.breath(at, {from: near(2400, 0.15), glide: [[0.12, 4200]], q: 0.8, peak: 0.58, attack: 0.045, decay: 0.17});
    kit.breath(at, {type: 'lowpass', from: 500, q: 0.6, peak: 0.17, attack: 0.02, decay: 0.08});
  },

  // A wave running up the sand, and drawing back.
  shhh(kit, at) {
    kit.breath(at, {from: 700, glide: [[0.6, 2100], [1.9, 1000]], q: 0.6, peak: 0.4, attack: 0.55, decay: 1.5});
    kit.breath(at, {type: 'lowpass', from: 380, q: 0.6, peak: 0.32, attack: 0.4, decay: 1.2});
  },

  // Something small breaking the water.
  splash(kit, at) {
    kit.tone(at, {from: near(520), glide: [[0.09, 150]], peak: 0.3, decay: 0.12});
    kit.tone(at + 0.075, {from: near(700), glide: [[0.06, 260]], peak: 0.13, decay: 0.08});
    kit.breath(at + 0.01, {from: 2300, glide: [[0.2, 1200]], q: 0.8, peak: 0.13, attack: 0.01, decay: 0.24});
  },

  // The rod through the air, as the line is thrown.
  swish(kit, at) {
    kit.breath(at, {from: 900, glide: [[0.16, 3400], [0.3, 1500]], q: 2.2, peak: 0.8, attack: 0.1, decay: 0.2});
  },

  // The float coming down on the water, or let go by a fish: one small drop.
  plop(kit, at) {
    kit.tone(at, {from: near(430), glide: [[0.07, 190]], peak: 0.26, decay: 0.09});
    kit.breath(at + 0.01, {from: 1900, glide: [[0.12, 1100]], q: 1, peak: 0.07, attack: 0.008, decay: 0.13});
  },

  // A fish trying the bait: the cork touched, hardly more than a tick.
  nibble(kit, at) {
    kit.tone(at, {from: near(980, 0.05), glide: [[0.03, 700]], peak: 0.2, attack: 0.002, decay: 0.045});
  },

  // The bite: the float pulled under, a deep gulp with air closing over it.
  // It is the one sound to pull on, and it is told from every other by ear.
  bite(kit, at) {
    kit.tone(at, {from: near(310, 0.04), glide: [[0.11, 92]], peak: 0.5, attack: 0.004, decay: 0.2});
    kit.tone(at + 0.09, {from: near(560, 0.05), glide: [[0.07, 210]], peak: 0.2, attack: 0.004, decay: 0.09});
    kit.breath(at + 0.02, {from: 1500, glide: [[0.2, 700]], q: 0.9, peak: 0.15, attack: 0.01, decay: 0.2});
  },

  // Something coming up under the float, in the quiet of the night: two
  // small bubbles, the second higher.
  bubble(kit, at) {
    for (const [after, f] of [[0, near(240, 0.06)], [0.17, near(330, 0.06)]]) {
      kit.tone(at + after, {from: f, glide: [[0.06, f * 1.7]], peak: 0.32, attack: 0.012, decay: 0.07});
    }
  },

  // The catch dropping into the bag: cloth, and something limp and wet in it.
  drop(kit, at) {
    kit.tone(at, {from: near(150), glide: [[0.08, 74]], peak: 0.5, attack: 0.004, decay: 0.12});
    kit.breath(at, {type: 'lowpass', from: near(900, 0.15), glide: [[0.12, 300]], q: 0.7, peak: 0.26, attack: 0.006, decay: 0.12});
  },

  // A fish put in someone's paws: soft and wet, and gone at once.
  pat(kit, at) {
    kit.breath(at, {type: 'lowpass', from: near(1500, 0.12), glide: [[0.07, 520]], q: 0.8, peak: 0.3, attack: 0.004, decay: 0.07});
    kit.tone(at, {from: near(220), glide: [[0.05, 140]], peak: 0.3, attack: 0.003, decay: 0.07});
  },

  // The cat, asking.
  meow(kit, at) {
    const f = near(560, 0.07);
    const mouth = kit.filter('bandpass', 1050, 1.6);
    mouth.frequency.setValueAtTime(820, at);
    mouth.frequency.linearRampToValueAtTime(1500, at + 0.16);
    mouth.frequency.linearRampToValueAtTime(900, at + 0.55);
    const glide = [[0.13, f * 1.32], [0.33, f * 1.2], [0.6, f * 0.82]];
    const voice = kit.tone(at, {type: 'sawtooth', from: f, glide, peak: 0.4, attack: 0.07, decay: 0.5, into: mouth});
    kit.tone(at, {type: 'triangle', from: f, glide, peak: 0.17, attack: 0.07, decay: 0.5});
    kit.wobble(at + 0.2, voice.frequency, 6.5, 9, 0.5);
  },

  // The cat, content: a slow rattle, in and out.
  purr(kit, at) {
    const chest = kit.filter('lowpass', 520, 0.8);
    for (const [after, seconds] of [[0, 0.8], [0.95, 0.9]]) {
      const breathing = kit.swell(at + after, 0.2, 0.25, seconds - 0.25, chest);
      // Twenty-five little pushes a second.
      const rattle = kit.ctx.createGain();
      rattle.gain.value = 0.5;
      rattle.connect(breathing);
      kit.wobble(at + after, rattle.gain, near(25, 0.04), 0.5, seconds + 0.1);
      const tone = kit.ctx.createOscillator();
      tone.type = 'sawtooth';
      tone.frequency.value = near(after ? 104 : 116, 0.03);
      tone.connect(rattle);
      tone.start(at + after);
      tone.stop(at + after + seconds + 0.1);
      const air = kit.ctx.createBufferSource();
      air.buffer = kit.hiss;
      air.loop = true;
      const soft = kit.ctx.createGain();
      soft.gain.value = 0.5;
      air.connect(soft).connect(rattle);
      air.start(at + after, Math.random());
      air.stop(at + after + seconds + 0.1);
    }
  },

  // A gull: two or three falling cries, far more gentle than the real thing.
  skree(kit, at) {
    const beak = kit.filter('bandpass', 2300, 2.2);
    const cries = Math.random() < 0.5 ? 2 : 3;
    for (let n = 0; n < cries; n++) {
      const start = at + n * near(0.3, 0.1);
      const f = near(1750 - n * 90, 0.05);
      const cry = kit.tone(start, {
        type: 'sawtooth', from: f, glide: [[0.045, f * 1.36], [0.24, f * 0.93]],
        peak: 0.42 - n * 0.07, attack: 0.02, decay: 0.24, into: beak
      });
      kit.wobble(start, cry.frequency, 31, 45, 0.3);
    }
  },

  // The wind chime: one small glass note.
  ting(kit, at) {
    const f = near(2050, 0.07);
    kit.tone(at, {from: f, peak: 0.13, attack: 0.002, decay: 1.2});
    kit.tone(at, {from: f * 2.74, peak: 0.05, attack: 0.002, decay: 0.55});
    kit.tone(at, {from: f * 1.003, peak: 0.05, attack: 0.002, decay: 0.9});
  },

  // The smith's hammer on the anvil: good iron rings. A bright note that
  // is gone in half a second, two thinner ones above it that leave sooner,
  // and under them the knock of the blow.
  clang(kit, at) {
    const f = near(1240, 0.025);
    kit.tone(at, {from: f, peak: 0.3, attack: 0.002, decay: 0.48});
    kit.tone(at, {from: f * 1.506, peak: 0.15, attack: 0.002, decay: 0.3});
    kit.tone(at, {from: f * 2.34, peak: 0.08, attack: 0.002, decay: 0.15});
    kit.breath(at, {from: near(2500, 0.1), q: 1.6, peak: 0.34, attack: 0.002, decay: 0.022});
    kit.tone(at, {from: 230, glide: [[0.05, 130]], peak: 0.32, attack: 0.002, decay: 0.07});
  },

  // A syllable of someone speaking: not a word, only the sound of one, as
  // a bubble is read. "pitch" tells the voices apart: under 1 for the smith,
  // over 1 for the cook.
  voice(kit, at, {pitch = 1} = {}) {
    const f = near(205 * pitch, 0.1);
    const mouth = kit.filter('bandpass', near(720 * Math.sqrt(pitch), 0.22), 1.4);
    kit.tone(at, {type: 'triangle', from: f, glide: [[0.07, f * near(1, 0.09)]], peak: 1.1, attack: 0.014, decay: 0.085, into: mouth});
    kit.tone(at, {type: 'sawtooth', from: f, glide: [[0.07, f * near(0.97, 0.07)]], peak: 0.26, attack: 0.014, decay: 0.065, into: mouth});
  },

  // The bell of the shrine: bronze, struck with a log. A low hum that lasts,
  // partials that leave one after the other, and two that beat together.
  dong(kit, at) {
    const bronze = kit.filter('lowpass', 2400, 0.5);
    const strike = 131;
    for (const [ratio, peak, decay] of [
      [0.5, 0.5, 7.5], [1, 0.48, 6.5], [1.006, 0.3, 6.5], [1.19, 0.22, 4.2], [1.5, 0.16, 3.4],
      [2, 0.26, 3.2], [2.008, 0.12, 3], [2.64, 0.09, 2.1], [3.3, 0.06, 1.5], [4.2, 0.035, 0.9]
    ]) {
      kit.tone(at, {from: strike * ratio, peak, attack: 0.006, decay, into: bronze});
    }
    // The log meeting the bronze.
    kit.breath(at, {type: 'lowpass', from: 900, glide: [[0.12, 200]], q: 0.7, peak: 0.5, attack: 0.002, decay: 0.14});
    kit.tone(at, {from: 96, glide: [[0.1, 52]], peak: 0.5, attack: 0.002, decay: 0.2});
  }
};

export const SOUNDS = Object.keys(VOICES);
