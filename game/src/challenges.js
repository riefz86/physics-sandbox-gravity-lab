// Gravity Lab v2 — challenge mode, scene save/load, motion trails.
// Split out of main.js so each file has one clear job:
//   physics.js  -> the engine
//   challenges.js -> goals beyond free play (targets, saving, trails)
//   main.js     -> tools, presets, rendering, input

import { makeBody, makeTarget, makeAttractor, makeSpring, makeRope, makePin } from './physics.js';

const SAVE_KEY = 'gravity-lab-scene-v2';

// ---- challenge: knock the gold stars off their perches -----------------
// A challenge build is a tower with three gold target stars on top.
// A star is "hit" when a fast object comes within 55 px of it; the
// star pops in sparks, the score goes up, and the banner celebrates.
export function buildChallenge(world, spawnBox, spawnBall) {
  const cx = 640;
  // the tower the player must knock down
  for (let row = 0; row < 5; row++) {
    const y = 690 - 28 - row * 56;
    const n = 5 - Math.min(2, Math.floor(row / 3));
    for (let i = 0; i < n; i++) {
      spawnBox(cx + (i - (n - 1) / 2) * 58, y, 54, 54);
    }
  }
  // three gold stars balanced on the tower's top
  const stars = [];
  for (let i = -1; i <= 1; i++) {
    const s = makeTarget(cx + i * 110, 690 - 28 - 5 * 56 - 30);
    world.addBody(s);
    stars.push(s);
  }
  // a wrecking ball on a rope, ready to swing
  const bob = spawnBall(240, 420, 34);
  bob.color = '#1f2937';
  world.addConstraint(makeRope(bob, { x: 240, y: 120, invMass: 0, static: true }, { rest: 300 }));
  return stars;
}

// Check every star against every moving body. Returns the stars hit
// this call so the caller can spark, score and announce them.
export function checkTargetHits(world, stars) {
  const hit = [];
  for (const s of stars) {
    if (s.hit) continue;
    for (const b of world.bodies) {
      if (b.static || b === s) continue;
      const speed = Math.hypot(b.x - b.px, b.y - b.py) / 0.016;
      if (speed < 120) continue;
      if (Math.hypot(b.x - s.x, b.y - s.y) < 62) {
        s.hit = true;
        hit.push(s);
        break;
      }
    }
  }
  return hit;
}

export function challengeBannerText(hitCount, total) {
  if (total === 0) return '';
  if (hitCount >= total) return `🏆 CHALLENGE COMPLETE — all ${total} stars smashed! Press Challenge to play again.`;
  return `🎯 CHALLENGE: smash the gold stars — ${hitCount}/${total} hit. Swing the wrecking ball!`;
}

// ---- save / load: the whole dynamic scene as plain JSON -----------------
// Only dynamic bodies, constraints and black holes are stored; the
// static arena is rebuilt by the game itself, so a save is small and
// always loads into a clean world.
export function saveScene(world) {
  const data = {
    version: 2,
    bodies: world.bodies.filter((b) => !b.static && !b.isTarget).map((b) => ({
      kind: b.kind, x: Math.round(b.x), y: Math.round(b.y),
      r: b.r, w: b.w, h: b.h, color: b.color,
      restitution: b.restitution, friction: b.friction, mass: b.mass,
    })),
    holes: world.attractors.map((h) => ({ x: Math.round(h.x), y: Math.round(h.y), strength: h.strength, radius: h.radius })),
    wind: { x: world.wind.x, y: world.wind.y },
  };
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    return data.bodies.length;
  } catch (e) {
    return -1; // storage unavailable (private mode, blocked cookies)
  }
}

export function loadScene(world) {
  let data = null;
  try {
    data = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
  } catch (e) {
    return -1;
  }
  if (!data || data.version !== 2 || !Array.isArray(data.bodies)) return 0;
  world.clearDynamic();
  for (const d of data.bodies) {
    world.addBody(makeBody({
      kind: d.kind, x: d.x, y: d.y, r: d.r, w: d.w, h: d.h,
      color: d.color, restitution: d.restitution, friction: d.friction, mass: d.mass,
    }));
  }
  for (const h of data.holes || []) world.addAttractor(makeAttractor(h.x, h.y, h));
  if (data.wind) { world.wind.x = data.wind.x; world.wind.y = data.wind.y; }
  return data.bodies.length;
}

// ---- motion trails: a fading ribbon behind fast-moving balls -----------
// Kept per body id; old points drop off so a trail never grows long.
export class TrailTracker {
  constructor() { this.trails = new Map(); }
  update(bodies) {
    const seen = new Set();
    for (const b of bodies) {
      if (b.static || b.kind !== 'circle') continue;
      seen.add(b.id);
      const speed = Math.hypot(b.x - b.px, b.y - b.py);
      if (speed < 2.5) continue; // only fast movers leave a trail
      let t = this.trails.get(b.id);
      if (!t) { t = []; this.trails.set(b.id, t); }
      t.push({ x: b.x, y: b.y });
      if (t.length > 14) t.shift();
    }
    for (const id of [...this.trails.keys()]) {
      if (!seen.has(id)) this.trails.delete(id);
    }
  }
  // Draw every trail as a fading line in the body's own colour.
  draw(ctx) {
    for (const [id, pts] of this.trails) {
      if (pts.length < 2) continue;
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 1; i < pts.length; i++) {
        ctx.globalAlpha = (i / pts.length) * 0.45;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1 + (i / pts.length) * 4;
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

// Re-exported so main.js can wire presets without importing physics twice.
export { makeSpring, makeRope, makePin };
