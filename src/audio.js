export function createSoundscape(button) {
  const stateLabel = button.querySelector('span');
  let context;
  let master;
  let filter;
  let requested = false;
  let enabled = false;
  let change = 0;
  let suspendTimer;
  let cutoff = 184;
  let scheduledCutoff = cutoff;
  let lastPing = -Infinity;

  function showState(on) {
    enabled = on;
    button.setAttribute('aria-pressed', String(on));
    stateLabel.textContent = on ? 'On' : 'Off';
  }

  function createDrone() {
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);
    filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = scheduledCutoff = cutoff;
    filter.Q.value = .58;

    const pulse = context.createGain();
    pulse.gain.value = .34;
    filter.connect(pulse).connect(master);
    for (const [type, frequency, level] of [['sine', 37.6, .27], ['triangle', 54.4, .14], ['sine', 72.7, .07]]) {
      const oscillator = context.createOscillator();
      const mix = context.createGain();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      mix.gain.value = level;
      oscillator.connect(mix).connect(filter);
      oscillator.start();
    }

    const lfo = context.createOscillator();
    const modulation = context.createGain();
    const breath = context.createGain();
    lfo.frequency.value = .085;
    modulation.gain.value = 10;
    breath.gain.value = .045;
    lfo.connect(modulation).connect(filter.frequency);
    lfo.connect(breath).connect(pulse.gain);
    lfo.start();
  }

  async function toggle() {
    const ticket = ++change;
    requested = !requested;
    clearTimeout(suspendTimer);
    if (!requested) {
      showState(false);
      if (context) {
        master.gain.setTargetAtTime(0, context.currentTime, .075);
        suspendTimer = setTimeout(() => {
          if (ticket === change && context.state === 'running') context.suspend().catch(() => {});
        }, 390);
      }
      return;
    }

    try {
      if (!context) createDrone();
      await context.resume();
      if (ticket !== change) return;
      filter.frequency.setTargetAtTime(cutoff, context.currentTime, .22);
      scheduledCutoff = cutoff;
      master.gain.setTargetAtTime(.41, context.currentTime, .13);
      showState(true);
    } catch {
      if (ticket !== change) return;
      requested = false;
      showState(false);
      button.title = 'Audio is unavailable in this browser.';
    }
  }

  if (typeof AudioContext === 'function') button.addEventListener('click', toggle);
  else button.disabled = true;

  function setDepth(progress) {
    cutoff = 184 - 122 * progress;
    if (!enabled || Math.abs(cutoff - scheduledCutoff) < .7) return;
    scheduledCutoff = cutoff;
    filter.frequency.setTargetAtTime(cutoff, context.currentTime, .22);
  }

  function ping(index) {
    if (!enabled || context.state !== 'running') return;
    const now = context.currentTime;
    if (now - lastPing < .105) return;
    lastPing = now;
    const note = [330, 392, 440, 494][index];
    for (const [harmonic, level, duration] of [[1, .15, .69], [1.67, .035, .35]]) {
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.frequency.setValueAtTime(note * harmonic * 1.16, now);
      oscillator.frequency.exponentialRampToValueAtTime(note * harmonic * .73, now + duration * .55);
      envelope.gain.setValueAtTime(.0001, now);
      envelope.gain.exponentialRampToValueAtTime(level, now + .036);
      envelope.gain.exponentialRampToValueAtTime(.0001, now + duration);
      oscillator.connect(envelope).connect(master);
      oscillator.start(now);
      oscillator.stop(now + duration);
      oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
    }
  }

  return { setDepth, ping };
}
