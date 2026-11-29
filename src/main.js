import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import './style.css';
import { createOcean } from './ocean.js';
import { createHud, createPreloader } from './hud.js';
import { createSoundscape } from './audio.js';

gsap.registerPlugin(ScrollTrigger);

const canvas = document.querySelector('#ocean');
const descent = document.querySelector('#descent');
const experience = document.querySelector('#experience');
const morphLinks = [...document.querySelectorAll('.morph-nav a')];
const hud = createHud(descent);
const preloader = createPreloader();
const audio = createSoundscape(document.querySelector('#sound'));

const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
const lenis = new Lenis({ lerp: .11, smoothWheel: !motionPreference.matches, anchors: true });
lenis.on('scroll', ScrollTrigger.update);
lenis.stop();
gsap.ticker.lagSmoothing(0);

const trigger = ScrollTrigger.create({ trigger: descent, start: 'top top', end: 'bottom bottom' });
let ocean;
let running = false;

try {
  ocean = createOcean(canvas, preloader.report);
  if (ocean) {
    ocean.ready.catch((error) => {
      preloader.fail('The ocean could not load. Refresh the page to try again.');
      console.error(error);
    });
    window.addEventListener('resize', ocean.resize);
  } else {
    preloader.fail('This 3D experience requires WebGL 2. Try a browser with WebGL 2 enabled.');
  }
} catch (error) {
  preloader.fail('The 3D ocean could not start. Try a browser with WebGL 2 enabled.');
  console.error(error);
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
  if (!running) return;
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
    audio.ping(index);
  });
  link.addEventListener('pointerleave', () => {
    hoveredFormation = -1;
    showFormation();
  });
  link.addEventListener('focus', () => {
    showFormation();
    audio.ping(index);
  });
  link.addEventListener('blur', () => queueMicrotask(showFormation));
  link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    history.replaceState(history.state, '', link.hash);
    selectFormation(index);
    audio.ping(index);
  });
});
window.addEventListener('hashchange', readFormationLink);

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

const view = {
  progress: trigger.progress, elapsed: 0, seconds: 0, velocity: 0, pointerX: 0, pointerY: 0,
  cursorX: 0, cursorY: 0, cursorActive: false,
};
let previousScroll = window.scrollY;

gsap.ticker.add((time, deltaMs) => {
  lenis.raf(time * 1000);
  const reduced = motionPreference.matches;
  const frameMs = Math.min(deltaMs, 80);
  if (!running) {
    if (!preloader.tick(frameMs / 1000, reduced)) return;
    running = true;
    experience.inert = false;
    lenis.start();
    ScrollTrigger.refresh();
    readFormationLink();
    previousScroll = window.scrollY;
    view.progress = trigger.progress;
    hud.reveal(time);
    canvas.dataset.ready = 'true';
  }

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

  hud.update(view.progress, time, reduced);
  audio.setDepth(view.progress);
  ocean.render(view);
});
