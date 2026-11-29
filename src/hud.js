const GLYPHS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function createHud(descent) {
  const depthReadout = document.querySelector('#depth');
  const pressure = document.querySelector('#pressure');
  const temperature = document.querySelector('#temperature');
  const progressBar = document.querySelector('#station-progress');
  const zone = document.querySelector('#zone');
  const announcement = document.querySelector('#zone-announcement');
  const title = document.querySelector('.title');
  const hint = document.querySelector('#scroll-hint');
  const footer = document.querySelector('.morph-nav');
  const stations = [...descent.querySelectorAll('section')].map((section) => ({
    depth: Number(section.dataset.depth), label: section.dataset.label,
    description: section.querySelector('h2').textContent,
    link: document.querySelector(`.stations a[href="#${section.id}"]`),
  }));
  const first = stations[0].depth;
  const range = stations.at(-1).depth - first;
  let lastDepth;
  let active = 0;
  let revealStart = 0;
  let lastStep = -1;

  function reveal(time) {
    revealStart = time;
    lastStep = -1;
  }

  function update(progress, time, reduced) {
    const rawDepth = first + progress * range;
    const station = stations.find((stop) => Math.abs(stop.depth - rawDepth) < .95);
    const depth = station?.depth ?? Math.round(rawDepth);
    if (depth !== lastDepth) {
      lastDepth = depth;
      depthReadout.textContent = String(depth).padStart(4, '0');
      const nextPressure = (1 + 39.3 * progress).toFixed(1);
      const cooling = Math.expm1(-progress * 3.1) / Math.expm1(-3.1);
      const nextTemperature = (14.2 - 12.4 * cooling).toFixed(1);
      if (pressure.textContent !== nextPressure) pressure.textContent = nextPressure;
      if (temperature.textContent !== nextTemperature) temperature.textContent = nextTemperature;
      progressBar.style.transform = `scaleY(${progress})`;
      title.style.opacity = 1 - Math.min(1, progress * 5);
      hint.hidden = progress >= .065;
      const hideFooter = depth < 3880;
      if (footer.hidden !== hideFooter) footer.hidden = hideFooter;

      const next = stations.findLastIndex((stop) => depth >= stop.depth);
      if (next !== active) {
        stations[active].link.removeAttribute('aria-current');
        active = next;
        stations[active].link.setAttribute('aria-current', 'location');
        announcement.textContent = stations[active].description;
        reveal(time);
      }
    }

    const step = reduced ? 18 : Math.min(18, Math.floor((time - revealStart) * 32));
    if (step === lastStep) return;
    lastStep = step;
    const label = stations[active].label;
    if (step === 18) {
      zone.textContent = label;
      return;
    }
    let text = '';
    const fixed = Math.floor(label.length * (step / 18) ** .8);
    for (let i = 0; i < label.length; i++) {
      const char = label[i];
      text += i < fixed || !GLYPHS.includes(char) ? char : GLYPHS[(i * 23 + step * 13 + char.charCodeAt(0)) % GLYPHS.length];
    }
    zone.textContent = text;
  }

  return { update, reveal };
}

export function createPreloader() {
  const overlay = document.querySelector('#loader');
  const message = document.querySelector('#loading-message');
  const meter = document.querySelector('#loading-meter');
  const percent = document.querySelector('#loading-percent');
  const fill = meter.querySelector('i');
  let target = 0;
  let shown = 0;
  let previous = 0;
  let finished = false;

  function report(progress, stage) {
    target = Math.max(target, progress);
    if (stage) message.textContent = stage;
  }

  function tick(seconds, reduced) {
    if (finished) return false;
    shown += (target - shown) * (reduced ? 1 : 1 - Math.exp(-seconds * 12));
    if (target === 1 && shown > .986) shown = 1;
    const value = Math.floor(shown * 100);
    if (value !== previous) {
      previous = value;
      percent.textContent = `${value}%`;
      meter.setAttribute('aria-valuenow', value);
      fill.style.transform = `scaleX(${value / 100})`;
    }
    if (shown < 1) return false;

    finished = true;
    overlay.setAttribute('aria-hidden', 'true');
    overlay.classList.add('is-ready');
    if (reduced) overlay.hidden = true;
    else setTimeout(() => { overlay.hidden = true; }, 740);
    return true;
  }

  function fail(text) {
    finished = true;
    meter.hidden = true;
    message.textContent = text;
    overlay.classList.add('is-failed');
  }

  return { report, tick, fail };
}
