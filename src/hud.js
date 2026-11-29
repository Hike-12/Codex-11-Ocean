export function createTitles(descent) {
  const labels = [...descent.querySelectorAll('h2')].map((heading) => heading.textContent);
  const title = document.querySelector('#zone');
  const footer = document.querySelector('.morph-nav');
  let current = 0;

  function update(progress) {
    const next = progress < .15 ? 0 : progress < .51 ? 1 : progress < .92 ? 2 : 3;
    if (current !== next) {
      current = next;
      title.textContent = labels[next];
    }
    const hideFooter = progress < .974;
    if (footer.hidden !== hideFooter) footer.hidden = hideFooter;
    return next;
  }

  return { update };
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
