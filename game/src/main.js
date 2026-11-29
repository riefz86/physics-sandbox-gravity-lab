// Gravity Lab — physics sandbox game logic + rendering.
// Canvas 2D, mouse + keyboard, toolbar tools, presets, demo scenes.
// No network: everything runs from local files.

import { World, makeBody, makeSpring, makeRope, makePin, makeAttractor, makeTarget, WORLD_W, WORLD_H } from './physics.js';
import { buildChallenge, checkTargetHits, challengeBannerText, saveScene, loadScene, TrailTracker } from './challenges.js';
import { soundEngine } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const DPR = Math.min(2, window.devicePixelRatio || 1);
canvas.width = WORLD_W * DPR;
canvas.height = WORLD_H * DPR;
ctx.scale(DPR, DPR);

const world = new World();

const PALETTE = ['#f87171', '#fb923c', '#facc15', '#4ade80', '#22d3ee', '#818cf8', '#e879f9', '#fda4af'];
const BOX_COLORS = ['#f59e0b', '#84cc16', '#06b6d4', '#a78bfa', '#f472b6', '#f97316'];
let colorIdx = 0;
function nextColor() { return PALETTE[(colorIdx++) % PALETTE.length]; }
function nextBoxColor() { return BOX_COLORS[(colorIdx++) % BOX_COLORS.length]; }

// ---- static arena: floor + side walls ---------------------------------
function buildArena() {
  world.addBody(makeBody({ kind: 'box', x: WORLD_W / 2, y: WORLD_H + 30, w: WORLD_W + 200, h: 60, static: true, color: '#334155' }));
  world.addBody(makeBody({ kind: 'box', x: -30, y: WORLD_H / 2, w: 60, h: WORLD_H * 2, static: true, color: '#334155' }));
  world.addBody(makeBody({ kind: 'box', x: WORLD_W + 30, y: WORLD_H / 2, w: 60, h: WORLD_H * 2, static: true, color: '#334155' }));
}
buildArena();

// ---- state -------------------------------------------------------------
const state = {
  tool: 'ball',
  paused: false,
  slowmo: false,
  sound: false,
  gravity: 1400,
  gravityName: 'Earth',
  spawnSize: 1, // size multiplier
  dragging: null, // {body, pin}
  dragStart: null,
  throwLine: null,
  mouse: { x: 0, y: 0, down: false },
  selected: null, // first endpoint for spring/rope tools
  explosions: 0,
  spawned: 0,
  windName: 'Calm', // 'Calm' | 'Breeze ←' | 'Gale →'
  challengeStars: [], // gold target stars of the active challenge
  challengeHits: 0,
  swallowed: 0, // bodies eaten by black holes
};

const trails = new TrailTracker();

// ---- audio (WebAudio synth in audio.js, no sound files) ---------------
// Impact blips come from the sound engine now: pitch falls as hits
// get harder, so a gentle tap and a tower collapse sound different.
// The old inline oscillator is gone; audio.js owns every effect.
function blip(speed) {
  if (!state.sound) return;
  soundEngine.setEnabled(true);
  soundEngine.playImpact(speed);
}

// ---- spawning ----------------------------------------------------------
function spawnBall(x, y, r) {
  const b = makeBody({ kind: 'circle', x, y, r: r || 18 * state.spawnSize, color: nextColor(), restitution: 0.55 });
  world.addBody(b);
  state.spawned++;
  return b;
}
function spawnBox(x, y, w, h) {
  const b = makeBody({ kind: 'box', x, y, w: w || 56 * state.spawnSize, h: h || 56 * state.spawnSize, color: nextBoxColor(), restitution: 0.15 });
  world.addBody(b);
  state.spawned++;
  return b;
}
function spawnPlank(x, y) {
  const b = makeBody({ kind: 'box', x, y, w: 150, h: 18, color: '#d97706', restitution: 0.1, friction: 0.6 });
  world.addBody(b);
  state.spawned++;
  return b;
}
function spawnPendulum(x, y) {
  const bob = makeBody({ kind: 'circle', x, y: y + 150, r: 26, color: '#f472b6', restitution: 0.4 });
  world.addBody(bob);
  world.addConstraint(makePin(bob, x, y, { stiffness: 0.09 }));
  const anchor = makeBody({ kind: 'circle', x, y, r: 6, static: true, color: '#f472b6', collide: false });
  world.addBody(anchor);
  state.spawned++;
  return bob;
}
function spawnSpringPair(x, y) {
  const a = spawnBall(x - 60, y, 20);
  const b = spawnBall(x + 60, y, 20);
  world.addConstraint(makeSpring(a, b, { rest: 120, stiffness: 0.03 }));
  return [a, b];
}
function spawnRopePair(x, y) {
  const a = spawnBall(x - 70, y, 18);
  const b = spawnBall(x + 70, y, 18);
  world.addConstraint(makeRope(a, b, { rest: 140 }));
  return [a, b];
}

// Black hole: a fixed point that bends every trajectory toward it.
// Anything that spirals within 26 px is swallowed in a purple pop.
function spawnBlackHole(x, y, opts) {
  const h = makeAttractor(x, y, opts || { strength: 260000, radius: 420 });
  world.addAttractor(h);
  world.spawnSparks(x, y, 14, '#c084fc');
  return h;
}

// Wind: a sideways push on every body. Breeze is gentle, Gale shoves
// light balls across the whole arena; Calm turns it off again.
const WINDS = {
  calm: { x: 0, name: 'Calm' },
  breeze: { x: -260, name: 'Breeze ←' },
  gale: { x: 620, name: 'Gale →' },
};
function setWind(key) {
  const w = WINDS[key];
  if (!w) return;
  world.wind.x = w.x;
  state.windName = w.name;
  // Gale gets a continuous whoosh while it blows; Calm silences it.
  if (state.sound) {
    if (w.x !== 0) soundEngine.startWind(Math.abs(w.x));
    else soundEngine.stopWind();
  }
  document.getElementById('wind-label').textContent = `Wind: ${w.name}`;
  document.querySelectorAll('[data-wind]').forEach((el) => el.classList.toggle('active', el.dataset.wind === key));
}

function pickBody(x, y) {
  let best = null, bestD = 1e9;
  for (const b of world.bodies) {
    if (b.static && b.collide === false) continue;
    if (b.static) continue;
    const d = Math.hypot(b.x - x, b.y - y) + (b.kind === 'circle' ? 0 : 0);
    const reach = (b.kind === 'circle' ? b.r : Math.max(b.w, b.h) / 2) + 12;
    if (d < reach && d < bestD) { best = b; bestD = d; }
  }
  return best;
}

function eraseAt(x, y) {
  const b = pickBody(x, y);
  if (b) world.removeBody(b);
}

// ---- preset builds (fixed layouts, so screenshots are reproducible) -----
function buildTower() {
  const cx = 640;
  for (let row = 0; row < 7; row++) {
    const y = 690 - 28 - row * 56;
    const n = 5 - Math.min(2, Math.floor(row / 3));
    for (let i = 0; i < n; i++) {
      spawnBox(cx + (i - (n - 1) / 2) * 58, y, 54, 54);
    }
  }
  spawnBall(cx, 690 - 28 - 7 * 56 - 40, 24);
}
function buildDomino() {
  for (let i = 0; i < 14; i++) {
    const x = 120 + i * 52;
    const b = makeBody({ kind: 'box', x, y: 690 - 45, w: 16, h: 90, color: i % 2 ? '#f97316' : '#22d3ee', restitution: 0.05, friction: 0.4 });
    world.addBody(b);
  }
  const pusher = spawnBall(60, 620, 26);
  world.applyImpulse(pusher, 420, -60);
}
function buildBridge() {
  const y = 420;
  const planks = [];
  for (let i = 0; i < 8; i++) {
    const p = makeBody({ kind: 'box', x: 380 + i * 62, y, w: 66, h: 14, color: '#d97706', restitution: 0.05 });
    world.addBody(p);
    planks.push(p);
  }
  // supports
  world.addBody(makeBody({ kind: 'box', x: 350, y: 560, w: 40, h: 300, static: true, color: '#475569' }));
  world.addBody(makeBody({ kind: 'box', x: 930, y: 560, w: 40, h: 300, static: true, color: '#475569' }));
  // ropes between planks + anchors, plus springs so the bridge holds shape
  let prev = null;
  for (const p of planks) {
    if (prev) {
      world.addConstraint(makeRope(prev, p, { rest: 62 }));
      world.addConstraint(makeSpring(prev, p, { rest: 62, stiffness: 0.12 }));
    }
    prev = p;
  }
  world.addConstraint(makeRope(planks[0], { x: 350, y: 400, invMass: 0, static: true }, { rest: 40 }));
  world.addConstraint(makeRope(planks[planks.length - 1], { x: 930, y: 400, invMass: 0, static: true }, { rest: 40 }));
  // heavy ball rolls onto the bridge
  const ball = spawnBall(300, 300, 30);
  world.applyImpulse(ball, 500, 0);
}
function buildCar() {
  const x = 220, y = 560;
  const body = makeBody({ kind: 'box', x, y: y - 40, w: 170, h: 44, color: '#ef4444', restitution: 0.1 });
  world.addBody(body);
  const w1 = makeBody({ kind: 'circle', x: x - 55, y, r: 30, color: '#1f2937', restitution: 0.3 });
  const w2 = makeBody({ kind: 'circle', x: x + 55, y, r: 30, color: '#1f2937', restitution: 0.3 });
  world.addBody(w1); world.addBody(w2);
  world.addConstraint(makeSpring(body, w1, { rest: 62, stiffness: 0.08 }));
  world.addConstraint(makeSpring(body, w2, { rest: 62, stiffness: 0.08 }));
  // ramp
  const ramp = makeBody({ kind: 'box', x: 900, y: 640, w: 420, h: 24, static: true, color: '#475569' });
  world.addBody(ramp);
  world.applyImpulse(body, 900, -260);
  world.applyImpulse(w1, 700, -200);
  world.applyImpulse(w2, 700, -200);
}
function buildPit() {
  for (let i = 0; i < 42; i++) {
    const x = 420 + (i % 7) * 62;
    const y = 120 + Math.floor(i / 7) * 62;
    if (i % 3 === 0) spawnBox(x, y, 44, 44);
    else spawnBall(x, y, 16 + (i % 3) * 5);
  }
}
function buildPendulums() {
  for (let i = 0; i < 5; i++) spawnPendulum(280 + i * 180, 120);
  const ball = spawnBall(120, 300, 24);
  world.applyImpulse(ball, 700, 0);
}
function buildSeesaw() {
  const pivot = makeBody({ kind: 'circle', x: 640, y: 640, r: 22, static: true, color: '#475569' });
  world.addBody(pivot);
  const plank = makeBody({ kind: 'box', x: 640, y: 606, w: 380, h: 18, color: '#d97706', restitution: 0.1 });
  world.addBody(plank);
  world.addConstraint(makePin(plank, 640, 640, { stiffness: 0.02 }));
  spawnBox(480, 520, 60, 60);
  spawnBall(820, 420, 30);
}

// v2 presets: each one shows off a new system at a glance.
// Wrecking ball: a heavy ball on a rope swings into a brick tower.
function buildWreck() {
  buildTower();
  const bob = spawnBall(180, 300, 40);
  bob.color = '#1f2937';
  bob.mass = 6;
  world.addConstraint(makeRope(bob, { x: 180, y: 90, invMass: 0, static: true }, { rest: 210 }));
  world.applyImpulse(bob, 900, 0);
}
// Orbit: a black hole in the middle, balls flung around it — some
// settle into orbit, some spiral in and get swallowed.
// Zero-G here, so the hole is the only gravity: each ball gets the
// tangential kick of a circular orbit (v = sqrt(strength / r)).
// The hole is far stronger than a placed one, so orbits are quick
// enough to see: about one quarter-turn in three seconds.
function buildOrbit() {
  setGravity('zero');
  spawnBlackHole(640, 360, { strength: 3000000, radius: 520 });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 170 + (i % 3) * 55;
    const b = spawnBall(640 + Math.cos(a) * r, 360 + Math.sin(a) * r, 15 + (i % 3) * 4);
    const v = Math.sqrt(3000000 / r) * 0.9;
    world.applyImpulse(b, -Math.sin(a) * v, Math.cos(a) * v);
  }
}
// Catapult: a slingshot launcher. A ball is stretched far from its
// anchor by a spring; the spring snaps it up and over the wall of
// boxes on the far side. A second ball shows the arc it follows.
function buildCatapult() {
  const anchor = makeBody({ kind: 'circle', x: 250, y: 120, r: 8, static: true, color: '#f472b6', collide: false });
  world.addBody(anchor);
  const ammo = spawnBall(650, 620, 26);
  world.addConstraint(makeSpring(ammo, anchor, { rest: 150, stiffness: 0.06 }));
  const scout = spawnBall(560, 560, 20);
  world.applyImpulse(scout, 500, -500);
  // target wall on the far side
  for (let row = 0; row < 3; row++) {
    spawnBox(1050, 690 - 28 - row * 56, 54, 54);
  }
  return ammo;
}

const PRESETS = { tower: buildTower, domino: buildDomino, bridge: buildBridge, car: buildCar, pit: buildPit, pendulums: buildPendulums, seesaw: buildSeesaw, wreck: buildWreck, orbit: buildOrbit, catapult: buildCatapult };

const GRAVITIES = {
  moon: { y: 230, name: 'Moon' },
  earth: { y: 1400, name: 'Earth' },
  jupiter: { y: 3500, name: 'Jupiter' },
  zero: { y: 0, name: 'Zero-G' },
  anti: { y: -600, name: 'Anti-G' },
};
function setGravity(key) {
  const g = GRAVITIES[key];
  if (!g) return;
  world.gravity.y = g.y;
  state.gravity = g.y;
  state.gravityName = g.name;
  document.getElementById('grav-label').textContent = `Gravity: ${g.name} (${g.y} px/s²)`;
  document.querySelectorAll('[data-grav]').forEach((el) => el.classList.toggle('active', el.dataset.grav === key));
}

// ---- input ---------------------------------------------------------------
function canvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * WORLD_W,
    y: ((e.clientY - rect.top) / rect.height) * WORLD_H,
  };
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const p = canvasPos(e);
  state.mouse.down = true;
  state.mouse.x = p.x; state.mouse.y = p.y;
  if (state.sound) soundEngine.setEnabled(true);
  if (state.tool === 'grab') {
    const b = pickBody(p.x, p.y);
    if (b) {
      const pin = makePin(b, p.x, p.y, { stiffness: 0.25 });
      world.addConstraint(pin);
      state.dragging = { body: b, pin };
    }
  } else if (state.tool === 'erase') {
    eraseAt(p.x, p.y);
  } else if (state.tool === 'bomb') {
    world.explode(p.x, p.y, 2600, 260);
    state.explosions++;
    if (state.sound) soundEngine.playExplosion();
  } else if (state.tool === 'hole') {
    spawnBlackHole(p.x, p.y);
  } else if (state.tool === 'spring' || state.tool === 'rope') {
    const b = pickBody(p.x, p.y);
    if (b) {
      if (!state.selected) { state.selected = b; }
      else if (state.selected !== b) {
        if (state.tool === 'spring') world.addConstraint(makeSpring(state.selected, b, {}));
        else world.addConstraint(makeRope(state.selected, b, {}));
        state.selected = null;
      }
    }
  } else {
    state.dragStart = p; // spawn tools: drag to throw
  }
});

canvas.addEventListener('pointermove', (e) => {
  const p = canvasPos(e);
  state.mouse.x = p.x; state.mouse.y = p.y;
  if (state.dragging) {
    state.dragging.pin.px = p.x;
    state.dragging.pin.py = p.y;
  }
  if (state.dragStart) state.throwLine = { x0: state.dragStart.x, y0: state.dragStart.y, x1: p.x, y1: p.y };
  if (state.tool === 'erase' && state.mouse.down) eraseAt(p.x, p.y);
});

canvas.addEventListener('pointerup', (e) => {
  const p = canvasPos(e);
  state.mouse.down = false;
  if (state.dragging) {
    world.constraints = world.constraints.filter((c) => c !== state.dragging.pin);
    // fling: velocity from last movement
    state.dragging = null;
  }
  if (state.dragStart) {
    const dx = p.x - state.dragStart.x, dy = p.y - state.dragStart.y;
    const dist = Math.hypot(dx, dy);
    let b = null;
    if (state.tool === 'ball') b = spawnBall(state.dragStart.x, state.dragStart.y);
    else if (state.tool === 'box') b = spawnBox(state.dragStart.x, state.dragStart.y);
    else if (state.tool === 'plank') b = spawnPlank(state.dragStart.x, state.dragStart.y);
    else if (state.tool === 'pendulum') b = spawnPendulum(state.dragStart.x, state.dragStart.y);
    else if (state.tool === 'springpair') spawnSpringPair(state.dragStart.x, state.dragStart.y);
    else if (state.tool === 'ropepair') spawnRopePair(state.dragStart.x, state.dragStart.y);
    if (b && dist > 12) world.applyImpulse(b, dx * 14, dy * 14);
    state.dragStart = null;
    state.throwLine = null;
  }
});

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  const map = { '1': 'ball', '2': 'box', '3': 'plank', '4': 'grab', '5': 'spring', '6': 'rope', '7': 'pendulum', '8': 'bomb', '9': 'hole', '0': 'erase' };
  if (map[k]) setTool(map[k]);
  if (k === ' ') { e.preventDefault(); togglePause(); }
  if (k === 'c') clearDynamic();
  if (k === 'g') cycleGravity();
  if (k === 'w') cycleWind();
});

// ---- toolbar wiring ------------------------------------------------------
function setTool(t) {
  state.tool = t;
  state.selected = null;
  soundEngine.playClick();
  document.querySelectorAll('[data-tool]').forEach((el) => el.classList.toggle('active', el.dataset.tool === t));
  document.getElementById('hint').textContent = HINTS[t] || '';
}
const HINTS = {
  ball: 'Click to drop a ball — drag to throw it.',
  box: 'Click to drop a box — drag to throw it.',
  plank: 'Click to drop a wooden plank.',
  grab: 'Drag any object to pick it up and fling it.',
  spring: 'Click two objects to connect them with a spring.',
  rope: 'Click two objects to tie them with a rope.',
  pendulum: 'Click to hang a pendulum from that point.',
  springpair: 'Click to spawn two balls joined by a spring.',
  ropepair: 'Click to spawn two balls tied by a rope.',
  bomb: 'Click anywhere to detonate an explosion.',
  hole: 'Click anywhere to open a black hole — it pulls everything in.',
  erase: 'Click an object to delete it.',
};

function cycleWind() {
  const keys = Object.keys(WINDS);
  const i = keys.findIndex((k) => WINDS[k].name === state.windName);
  setWind(keys[(i + 1) % keys.length]);
}

// Challenge: clear the arena, build the tower + stars, and let the
// player smash them with the wrecking ball (or anything fast).
function startChallenge() {
  clearDynamic();
  state.challengeStars = buildChallenge(world, spawnBox, spawnBall);
  state.challengeHits = 0;
  document.getElementById('scene-note').textContent = challengeBannerText(0, state.challengeStars.length);
}

function togglePause() {
  state.paused = !state.paused;
  document.getElementById('btn-pause').textContent = state.paused ? '▶ Resume' : '⏸ Pause';
}
function clearDynamic() {
  world.clearDynamic();
  state.selected = null;
  state.challengeStars = [];
  state.challengeHits = 0;
  document.getElementById('scene-note').textContent = '';
}
function cycleGravity() {
  const keys = Object.keys(GRAVITIES);
  const i = keys.findIndex((k) => GRAVITIES[k].name === state.gravityName);
  setGravity(keys[(i + 1) % keys.length]);
}

document.querySelectorAll('[data-tool]').forEach((el) => el.addEventListener('click', () => setTool(el.dataset.tool)));
document.querySelectorAll('[data-grav]').forEach((el) => el.addEventListener('click', () => setGravity(el.dataset.grav)));
document.querySelectorAll('[data-preset]').forEach((el) => el.addEventListener('click', () => {
  const fn = PRESETS[el.dataset.preset];
  if (fn) fn();
}));
document.getElementById('btn-pause').addEventListener('click', togglePause);
document.getElementById('btn-clear').addEventListener('click', clearDynamic);
document.querySelectorAll('[data-wind]').forEach((el) => el.addEventListener('click', () => setWind(el.dataset.wind)));
document.getElementById('btn-challenge').addEventListener('click', startChallenge);
document.getElementById('btn-save').addEventListener('click', () => {
  const n = saveScene(world);
  document.getElementById('scene-note').textContent = n >= 0 ? `💾 Scene saved — ${n} objects. Load brings it back.` : '💾 Save failed: browser storage is unavailable.';
});
document.getElementById('btn-load').addEventListener('click', () => {
  const n = loadScene(world);
  if (n > 0) {
    state.challengeStars = [];
    document.getElementById('scene-note').textContent = `📂 Scene loaded — ${n} objects restored.`;
  } else if (n === 0) {
    document.getElementById('scene-note').textContent = '📂 No saved scene yet — press Save first.';
  } else {
    document.getElementById('scene-note').textContent = '📂 Load failed: browser storage is unavailable.';
  }
});
document.getElementById('btn-slow').addEventListener('click', (e) => {
  state.slowmo = !state.slowmo;
  e.currentTarget.classList.toggle('active', state.slowmo);
});
document.getElementById('btn-sound').addEventListener('click', (e) => {
  state.sound = !state.sound;
  soundEngine.setEnabled(state.sound);
  if (state.sound && world.wind.x !== 0) soundEngine.startWind(Math.abs(world.wind.x));
  e.currentTarget.classList.toggle('active', state.sound);
});
document.getElementById('btn-bomb').addEventListener('click', () => {
  world.explode(WORLD_W / 2, WORLD_H / 2, 3200, 420);
  state.explosions++;
  if (state.sound) soundEngine.playExplosion();
});
document.getElementById('size').addEventListener('input', (e) => {
  state.spawnSize = parseFloat(e.target.value);
  document.getElementById('size-label').textContent = `Size ×${state.spawnSize.toFixed(1)}`;
});
setTool('ball');
setGravity('earth');
setWind('calm');

// ---- rendering -----------------------------------------------------------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBackground() {
  const grad = ctx.createLinearGradient(0, 0, 0, WORLD_H);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  ctx.strokeStyle = 'rgba(148,163,184,0.07)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= WORLD_W; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WORLD_H); ctx.stroke();
  }
  for (let y = 0; y <= WORLD_H; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WORLD_W, y); ctx.stroke();
  }
}

function drawBody(b) {
  ctx.save();
  if (b.kind === 'circle') {
    const g = ctx.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.1, b.x, b.y, b.r);
    g.addColorStop(0, lighten(b.color));
    g.addColorStop(1, b.color);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // roll marker so spin is visible
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x + Math.cos(b.spin) * (b.r - 3), b.y + Math.sin(b.spin) * (b.r - 3));
    ctx.stroke();
  } else {
    ctx.fillStyle = b.color;
    roundRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // bolts
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    const bx = b.w / 2 - 10, by = b.h / 2 - 10;
    for (const [sx, sy] of [[-bx, -by], [bx, -by], [-bx, by], [bx, by]]) {
      ctx.beginPath(); ctx.arc(b.x + sx, b.y + sy, 3, 0, Math.PI * 2); ctx.fill();
    }
    // challenge target star: a big gold ★ so the goal reads at a glance
    if (b.isTarget && !b.hit) {
      ctx.fillStyle = '#78350f';
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', b.x, b.y + 1);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  }
  ctx.restore();
}

// A black hole: a dark disc with a glowing purple rim and a spiral
// that spins faster the closer bodies get — the pull is visible.
function drawAttractor(h) {
  const t = world.time * 3;
  ctx.save();
  const g = ctx.createRadialGradient(h.x, h.y, 4, h.x, h.y, 34);
  g.addColorStop(0, '#000000');
  g.addColorStop(0.7, '#3b0764');
  g.addColorStop(1, 'rgba(168,85,247,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(h.x, h.y, 34, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#c084fc';
  ctx.lineWidth = 2.5;
  for (let arm = 0; arm < 3; arm++) {
    ctx.beginPath();
    for (let i = 0; i <= 12; i++) {
      const a = t + arm * (Math.PI * 2 / 3) + i * 0.35;
      const r = 14 + i * 2.2;
      const x = h.x + Math.cos(a) * r, y = h.y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// Wind streaks: faint chevrons drifting across the sky so the player
// can see which way the wind blows even before anything moves.
function drawWindStreaks() {
  if (world.wind.x === 0) return;
  const dir = Math.sign(world.wind.x);
  const speed = Math.abs(world.wind.x);
  ctx.save();
  ctx.strokeStyle = 'rgba(125,211,252,0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const y = 60 + i * 82;
    const off = ((world.time * speed * 0.25 + i * 173) % 1400) - 60;
    const x = dir > 0 ? off : 1340 - off;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dir * 34, y);
    ctx.moveTo(x + dir * 24, y - 7);
    ctx.lineTo(x + dir * 34, y);
    ctx.lineTo(x + dir * 24, y + 7);
    ctx.stroke();
  }
  ctx.restore();
}

function lighten(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 255) + 70);
  const g = Math.min(255, ((n >> 8) & 255) + 70);
  const b = Math.min(255, (n & 255) + 70);
  return `rgb(${r},${g},${b})`;
}

function draw() {
  drawBackground();
  drawWindStreaks();
  trails.update(world.bodies);
  trails.draw(ctx);
  for (const h of world.attractors) drawAttractor(h);
  // constraints
  for (const c of world.constraints) {
    if (c.kind === 'pin') {
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(c.px, c.py); ctx.lineTo(c.a.x, c.a.y); ctx.stroke();
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(c.px, c.py, 5, 0, Math.PI * 2); ctx.fill();
    } else if (c.a && c.b) {
      if (c.kind === 'spring') {
        ctx.strokeStyle = c.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        const segs = 10;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const x = c.a.x + (c.b.x - c.a.x) * t;
          const y = c.a.y + (c.b.y - c.a.y) * t + (i % 2 === 0 ? 0 : 8) * Math.sin(t * Math.PI);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else {
        ctx.strokeStyle = c.color;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(c.a.x, c.a.y); ctx.lineTo(c.b.x, c.b.y); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }
  for (const b of world.bodies) drawBody(b);
  // particles
  for (const p of world.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // drag line / throw preview
  if (state.throwLine) {
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(state.throwLine.x0, state.throwLine.y0);
    ctx.lineTo(state.throwLine.x1, state.throwLine.y1);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (state.selected) {
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(state.selected.x, state.selected.y, (state.selected.r || 30) + 8, 0, Math.PI * 2); ctx.stroke();
  }
  if (state.dragging) {
    ctx.strokeStyle = 'rgba(251,191,36,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(state.dragging.body.x, state.dragging.body.y);
    ctx.lineTo(state.mouse.x, state.mouse.y);
    ctx.stroke();
  }
  if (state.paused) {
    ctx.fillStyle = 'rgba(15,23,42,0.55)';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⏸ PAUSED — press Space to resume', WORLD_W / 2, WORLD_H / 2);
    ctx.textAlign = 'left';
  }
}

// ---- main loop -----------------------------------------------------------
let last = performance.now();
let fps = 60;
let acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  fps = fps * 0.95 + (1 / Math.max(dt, 1e-4)) * 0.05;
  if (!state.paused) {
    acc += dt * (state.slowmo ? 0.35 : 1);
    const h = 1 / 60;
    let n = 0;
    while (acc >= h && n < 5) { world.step(h); acc -= h; n++; }
    for (const ev of world.events) {
      blip(ev.speed);
      if (ev.speed > 500) world.spawnSparks(ev.x, ev.y, 4, '#fde68a');
    }
    // challenge: did anything smash a gold star this frame?
    if (state.challengeStars.length > 0) {
      const hits = checkTargetHits(world, state.challengeStars);
      for (const s of hits) {
        state.challengeHits++;
        world.spawnSparks(s.x, s.y, 30, '#facc15');
        world.removeBody(s);
        if (state.sound) soundEngine.playStar();
        document.getElementById('scene-note').textContent =
          challengeBannerText(state.challengeHits, 3);
      }
    }
    // black holes ate some bodies: count them from the pull readout
    let eaten = 0;
    for (const h of world.attractors) eaten += h.pull;
    if (eaten > state.swallowed && state.sound) soundEngine.playSwallow();
    state.swallowed = eaten;
  }
  draw();
  updateStats();
}

let statTick = 0;
function updateStats() {
  if (++statTick % 15 !== 0) return;
  const dyn = world.bodies.filter((b) => !b.static).length;
  const target = state.challengeStars.length > 0 ? `  •  🎯 Stars: ${state.challengeHits}/3` : '';
  const holes = world.attractors.length > 0 ? `  •  🕳 Holes: ${world.attractors.length} (ate ${state.swallowed})` : '';
  document.getElementById('stats').textContent =
    `Objects: ${dyn}  •  Springs/ropes: ${world.constraints.length}  •  FPS: ${Math.round(fps)}  •  Spawned: ${state.spawned}  •  Booms: ${state.explosions}  •  Wind: ${state.windName}${target}${holes}`;
}

// ---- demo scenes from URL (?scene=tower&run=1) --------------------------
const params = new URLSearchParams(location.search);
if (params.get('debug') === '1') window.__world = world;
const scene = params.get('scene');
if (scene && PRESETS[scene]) {
  PRESETS[scene]();
  document.getElementById('scene-note').textContent = `Demo scene: ${scene} — press Clear to start from scratch.`;
} else {
  // gentle welcome scene so the sandbox never opens empty
  buildTower();
  spawnBall(200, 200, 22);
  spawnBall(1080, 160, 26);
}

requestAnimationFrame(frame);
