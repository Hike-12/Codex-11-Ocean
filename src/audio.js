const chords = [
  [146.83, 220, 349.23, 523.25],
  [130.81, 196, 311.13, 466.16],
  [110, 164.81, 261.63, 392],
  [98, 146.83, 233.08, 349.23],
];

function makeCurrent(context) {
  const period = 7.5;
  const buffer = context.createBuffer(2, Math.round(context.sampleRate * period), context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const samples = buffer.getChannelData(channel);
    let seed = 9872 + channel * 3657;
    let slow = 0;
    let fast = 0;
    for (let i = 0; i < samples.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const white = seed / 0x80000000 - 1;
      slow += .021 * (white - slow);
      fast += .095 * (white - fast);
      const t = i / samples.length;
      const swell = .54 + .31 * Math.cos(t * 2 * Math.PI + channel * 1.1) + .15 * Math.sin(t * 4 * Math.PI);
      samples[i] = (.79 * slow + .45 * fast) * swell * Math.min(1, t * 60, (1 - t) * 60);
    }
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  return source;
}

export function createSoundscape(button) {
  const label = button.querySelector('span');
  let context;
  let master;
  let bed;
  let sends;
  let current;
  let voices;
  let requested = false;
  let enabled = false;
  let change = 0;
  let suspendTimer;
  let depth = 0;
  let scheduledDepth = 0;
  let station = 0;
  let lastPing = -Infinity;

  function showState(on) {
    enabled = on;
    button.setAttribute('aria-pressed', String(on));
    label.textContent = on ? 'On' : 'Off';
  }

  function makeScore() {
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 14;
    limiter.ratio.value = 5;
    master.connect(limiter).connect(context.destination);

    sends = context.createGain();
    sends.connect(master);
    for (const [delay, pan] of [[.29, -.57], [.48, .57]]) {
      const echo = context.createDelay(.6);
      const damp = context.createBiquadFilter();
      const spread = context.createStereoPanner();
      const returnLevel = context.createGain();
      echo.delayTime.value = delay;
      damp.type = 'lowpass';
      damp.frequency.value = 1350;
      spread.pan.value = pan;
      returnLevel.gain.value = .23;
      sends.connect(echo).connect(damp).connect(spread).connect(returnLevel).connect(master);
    }

    bed = context.createBiquadFilter();
    bed.type = 'lowpass';
    bed.Q.value = .46;
    bed.connect(master);
    const flow = makeCurrent(context);
    current = context.createGain();
    flow.connect(current).connect(bed);
    flow.start();
    const harmonics = context.createPeriodicWave(new Float32Array(5), Float32Array.of(0, 1, .32, .13, .062));
    voices = chords[station].map((note, index) => {
      const tone = context.createOscillator();
      const wander = context.createOscillator();
      const motion = context.createGain();
      const level = context.createGain();
      const stereo = context.createStereoPanner();
      tone.setPeriodicWave(harmonics);
      tone.frequency.value = note;
      wander.frequency.value = .105 + index * .029;
      motion.gain.value = .011 + (3 - index) * .001;
      level.gain.value = [.086, .066, .042, .028][index];
      stereo.pan.value = [0, -.58, .53, .23][index];
      wander.connect(motion).connect(level.gain);
      tone.connect(level).connect(stereo).connect(bed);
      tone.start();
      wander.start();
      return tone;
    });
    tune(true);
  }

  function tone(note, { volume, duration, attack, glide = 1, pan = 0 }) {
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    const stereo = context.createStereoPanner();
    oscillator.frequency.setValueAtTime(note, now);
    oscillator.frequency.exponentialRampToValueAtTime(note * glide, now + duration * .68);
    envelope.gain.setValueAtTime(.0001, now);
    envelope.gain.exponentialRampToValueAtTime(volume, now + attack);
    envelope.gain.exponentialRampToValueAtTime(.0001, now + duration);
    stereo.pan.value = pan;
    oscillator.connect(envelope).connect(stereo).connect(sends);
    oscillator.start(now);
    oscillator.stop(now + duration);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
      stereo.disconnect();
    };
  }

  function tune(immediate = false) {
    scheduledDepth = depth;
    if (immediate) {
      bed.frequency.value = 1480 - depth * 820;
      current.gain.value = .96 - depth * .27;
      return;
    }
    const now = context.currentTime;
    bed.frequency.setTargetAtTime(1480 - depth * 820, now, .46);
    current.gain.setTargetAtTime(.96 - depth * .27, now, .62);
  }

  function setDepth(progress, next) {
    depth = progress;
    if (next !== station) {
      station = next;
      if (enabled) {
        for (const [index, voice] of voices.entries()) {
          voice.frequency.setTargetAtTime(chords[station][index], context.currentTime, .75 + .19 * index);
        }
        if (context.currentTime - lastPing > .75) ping(station);
      }
    }
    if (enabled && Math.abs(depth - scheduledDepth) >= .01) tune();
  }

  async function toggle() {
    const ticket = ++change;
    requested = !requested;
    clearTimeout(suspendTimer);
    if (!requested) {
      showState(false);
      if (context) {
        master.gain.setTargetAtTime(0, context.currentTime, .07);
        suspendTimer = setTimeout(() => {
          if (ticket === change && context.state === 'running') context.suspend().catch(() => {});
        }, 400);
      }
      return;
    }
    try {
      if (!context) makeScore();
      await context.resume();
      if (ticket !== change) return;
      tune();
      for (const [index, voice] of voices.entries()) {
        voice.frequency.setTargetAtTime(chords[station][index], context.currentTime, .37);
      }
      master.gain.setTargetAtTime(.83, context.currentTime, .19);
      showState(true);
      lastPing = context.currentTime;
      tone(440, { volume: .075, duration: 1.4, attack: .08, glide: .82, pan: -.19 });
      tone(663, { volume: .019, duration: .94, attack: .12, glide: .87, pan: .24 });
    } catch {
      if (ticket !== change) return;
      requested = false;
      showState(false);
      button.title = 'Audio is unavailable in this browser.';
    }
  }

  function ping(index) {
    if (!enabled || context.state !== 'running' || context.currentTime - lastPing < .18) return;
    lastPing = context.currentTime;
    const note = [392, 440, 523.25, 587.33][index];
    tone(note, { volume: .095, duration: 1.05, attack: .039, glide: .76, pan: -.26 + index * .16 });
    tone(note * 1.51, { volume: .025, duration: .69, attack: .044, glide: .93, pan: .32 - index * .14 });
  }

  if (typeof AudioContext === 'function') button.addEventListener('click', toggle);
  else button.disabled = true;

  return { setDepth, ping };
}
