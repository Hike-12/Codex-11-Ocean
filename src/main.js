import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import './style.css';
import { createOcean } from './ocean.js';

gsap.registerPlugin(ScrollTrigger);

const canvas = document.querySelector('#ocean');
const descent = document.querySelector('#descent');
const readout = document.querySelector('#depth');
const zoneLabel = document.querySelector('#zone');
const title = document.querySelector('.title');
const scrollHint = document.querySelector('#scroll-hint');
const status = document.querySelector('#scene-status');
const morphNav = document.querySelector('.morph-nav');
const morphLinks = [...morphNav.querySelectorAll('a')];
const stops = [...descent.querySelectorAll('section')].map((section) => ({
  depth: Number(section.dataset.depth),
  name: section.querySelector('h2').textContent.split(' at ')[0],
  link: document.querySelector(`a[href="#${section.id}"]`),
}));

const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
const lenis = new Lenis({ lerp: .11, smoothWheel: !motionPreference.matches, anchors: true });
lenis.on('scroll', ScrollTrigger.update);
gsap.ticker.lagSmoothing(0);

const trigger = ScrollTrigger.create({ trigger: descent, start: 'top top', end: 'bottom bottom' });
let ocean;

function showError(message, error) {
  status.textContent = message;
  status.hidden = false;
  console.error(error);
}

try {
  ocean = createOcean(canvas);
  ocean.ready.then(() => {
    canvas.dataset.ready = 'true';
  }).catch((error) => showError('Some ocean assets could not be loaded.', error));
  window.addEventListener('resize', ocean.resize);
} catch (error) {
  showError('The 3D ocean requires WebGL 2.', error);
}

let selectedFormation = 0;
let hoveredFormation = -1;

function showFormation() {
  const focused = morphLinks.indexOf(document.activeElement);
  const preview = hoveredFormation >= 0 ? hoveredFormation : focused;
  ocean?.setFormation(preview >= 0 ? preview : selectedFormation, motionPreference.matches);
}

function selectFormation(index) {
  morphLinks[selectedFormation].removeAttribute('aria-current');
  selectedFormation = index;
  morphLinks[index].setAttribute('aria-current', 'true');
  showFormation();
}

function readFormationLink() {
  const index = morphLinks.findIndex((link) => link.hash === window.location.hash);
  if (index < 0) return;
  selectFormation(index);
  lenis.scrollTo('#hadal', { immediate: true });
  ScrollTrigger.update();
}

morphLinks.forEach((link, index) => {
  link.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return;
    hoveredFormation = index;
    showFormation();
  });
  link.addEventListener('pointerleave', () => {
    hoveredFormation = -1;
    showFormation();
  });
  link.addEventListener('focus', showFormation);
  link.addEventListener('blur', () => queueMicrotask(showFormation));
  link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    history.replaceState(history.state, '', link.hash);
    selectFormation(index);
  });
});
window.addEventListener('hashchange', readFormationLink);
requestAnimationFrame(readFormationLink);

let mouseX = 0;
let mouseY = 0;
let cursorActive = false;
window.addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'mouse') return;
  mouseX = event.clientX / window.innerWidth * 2 - 1;
  mouseY = 1 - event.clientY / window.innerHeight * 2;
  cursorActive = true;
}, { passive: true });
document.documentElement.addEventListener('pointerleave', () => {
  mouseX = mouseY = 0;
  cursorActive = false;
});

const formatDepth = new Intl.NumberFormat('en');
const firstDepth = stops[0].depth;
const depthRange = stops.at(-1).depth - firstDepth;
let lastDepth = firstDepth;
let activeZone = 0;

function updateHud(progress) {
  const rawDepth = firstDepth + progress * depthRange;
  const station = stops.find((stop) => Math.abs(stop.depth - rawDepth) < .95);
  const depth = station?.depth ?? Math.round(rawDepth);
  if (depth === lastDepth) return;
  lastDepth = depth;
  readout.textContent = formatDepth.format(depth);
  morphNav.hidden = depth < 3880;
  const nextZone = stops.findLastIndex((stop) => depth >= stop.depth);
  if (nextZone !== activeZone) {
    stops[activeZone].link.removeAttribute('aria-current');
    stops[nextZone].link.setAttribute('aria-current', 'location');
    zoneLabel.textContent = stops[nextZone].name;
    activeZone = nextZone;
  }
  title.style.opacity = 1 - Math.min(1, progress * 5);
  scrollHint.style.opacity = 1 - Math.min(1, progress * 16);
}

const view = {
  progress: trigger.progress, elapsed: 0, seconds: 0, velocity: 0, pointerX: 0, pointerY: 0,
  cursorX: 0, cursorY: 0, cursorActive: false,
};
let previousScroll = window.scrollY;

gsap.ticker.add((time, deltaMs) => {
  lenis.raf(time * 1000);
  const reduced = motionPreference.matches;
  const frameMs = Math.min(deltaMs, 80);
  const cameraEase = reduced ? 1 : 1 - .93 ** (frameMs / (1000 / 60));
  view.progress += (trigger.progress - view.progress) * cameraEase;
  if (Math.abs(trigger.progress - view.progress) < .0001) view.progress = trigger.progress;

  const scrollY = window.scrollY;
  const speed = Math.abs(scrollY - previousScroll) / Math.max(deltaMs, 1);
  previousScroll = scrollY;
  const targetVelocity = reduced ? 0 : Math.min(1, speed / 3.2);
  const response = targetVelocity > view.velocity ? 65 : 230;
  view.velocity += (targetVelocity - view.velocity) * (1 - Math.exp(-frameMs / response));
  view.pointerX += ((reduced ? 0 : mouseX) - view.pointerX) * cameraEase;
  view.pointerY += ((reduced ? 0 : mouseY) - view.pointerY) * cameraEase;
  view.cursorX = mouseX;
  view.cursorY = mouseY;
  view.cursorActive = cursorActive && !reduced;
  view.seconds = frameMs / 1000;
  if (!reduced) view.elapsed += view.seconds;

  updateHud(view.progress);
  ocean?.render(view);
});
