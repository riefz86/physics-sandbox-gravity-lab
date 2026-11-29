// Gravity Lab — tiny 2D physics engine, written from scratch.
// Verlet integration + positional collision solving, fixed timestep.
// Bodies are circles or axis-aligned boxes; springs, ropes and pins
// connect them. No dependencies, no network.

export const WORLD_W = 1280;
export const WORLD_H = 720;

let nextId = 1;

export function makeBody(opts) {
  const b = {
    id: nextId++,
    kind: opts.kind || 'circle', // 'circle' | 'box'
    x: opts.x || 0,
    y: opts.y || 0,
    px: opts.x || 0, // previous position (verlet)
    py: opts.y || 0,
    r: opts.r || 20, // circle radius
    w: opts.w || 40, // box width
    h: opts.h || 40, // box height
    mass: opts.mass || 1,
    invMass: 0,
    restitution: opts.restitution ?? 0.35,
    friction: opts.friction ?? 0.25,
    static: !!opts.static,
    color: opts.color || '#7dd3fc',
    label: opts.label || '',
    spin: 0, // visual roll angle for circles
    spinV: 0,
    asleep: false,
    collide: opts.collide !== false,
  };
  if (b.kind === 'circle') b.mass = Math.max(0.2, (b.r * b.r) / 400);
  else b.mass = Math.max(0.2, (b.w * b.h) / 1600);
  if (opts.mass) b.mass = opts.mass;
  b.invMass = b.static ? 0 : 1 / b.mass;
  return b;
}

export function makeSpring(a, b, opts = {}) {
  return {
    kind: 'spring',
    a, b,
    rest: opts.rest ?? Math.hypot(a.x - b.x, a.y - b.y),
    stiffness: opts.stiffness ?? 0.02,
    color: opts.color || '#fbbf24',
  };
}

export function makeRope(a, b, opts = {}) {
  return {
    kind: 'rope',
    a, b,
    rest: opts.rest ?? Math.hypot(a.x - b.x, a.y - b.y),
    color: opts.color || '#e5e7eb',
  };
}

// Pin a body to a fixed world point with a spring.
export function makePin(body, x, y, opts = {}) {
  return {
    kind: 'pin',
    a: body, b: null,
    rest: 0,
    px: x, py: y,
    stiffness: opts.stiffness ?? 0.05,
    color: opts.color || '#f472b6',
  };
}

// A black hole: a fixed point that pulls every dynamic body toward it.
// It is not a body — it never collides, it only bends trajectories.
// strength is the pull at the rim (px/s^2), radius is its reach.
export function makeAttractor(x, y, opts = {}) {
  return {
    kind: 'hole',
    x, y,
    strength: opts.strength ?? 260000,
    radius: opts.radius ?? 420,
    pull: 0, // live pull readout for the HUD
  };
}

// A gold target star for the challenge mode: a static box that pops
// with sparks when a fast object smashes into it.
export function makeTarget(x, y, opts = {}) {
  const b = makeBody({
    kind: 'box', x, y, w: 46, h: 46,
    static: true, color: '#facc15', restitution: 0.2,
    label: opts.label || '★',
  });
  b.isTarget = true;
  b.hit = false;
  return b;
}

export class World {
  constructor() {
    this.bodies = [];
    this.constraints = [];
    this.gravity = { x: 0, y: 1400 }; // px / s^2
    this.airDrag = 0.999;
    this.particles = []; // impact sparks / debris (visual only)
    this.events = []; // {type:'impact', x, y, speed} for sound + sparks
    this.attractors = []; // black holes: {x, y, strength, radius}
    this.wind = { x: 0, y: 0 }; // px/s^2, set by the Wind buttons
    this.time = 0;
    this.stepCount = 0;
  }

  addBody(b) { this.bodies.push(b); return b; }
  addConstraint(c) { this.constraints.push(c); return c; }
  addAttractor(a) { this.attractors.push(a); return a; }

  // Pull of every black hole on one body, as an acceleration.
  // Inverse-square inside the radius, zero outside it.
  attractorAccel(b) {
    let ax = 0, ay = 0;
    for (const h of this.attractors) {
      const dx = h.x - b.x, dy = h.y - b.y;
      const d2 = dx * dx + dy * dy;
      const d = Math.sqrt(d2) || 1;
      if (d > h.radius || d < 12) continue; // outside reach, or swallowed
      const f = h.strength / d2;
      ax += (dx / d) * f;
      ay += (dy / d) * f;
    }
    return { ax, ay };
  }

  removeBody(b) {
    this.bodies = this.bodies.filter((x) => x !== b);
    this.constraints = this.constraints.filter((c) => c.a !== b && c.b !== b);
  }

  clearDynamic() {
    const keep = this.bodies.filter((b) => b.static);
    this.bodies = keep;
    this.constraints = [];
    this.particles = [];
    this.attractors = [];
    this.wind.x = 0; this.wind.y = 0;
  }

  // A body swallowed by a black hole: it spirals in and pops.
  // Returns true when the body was consumed this step.
  swallowCheck(b) {
    for (const h of this.attractors) {
      const d = Math.hypot(b.x - h.x, b.y - h.y);
      if (d < 26) {
        this.spawnSparks(h.x, h.y, 10, '#c084fc');
        h.pull += 1;
        return true;
      }
    }
    return false;
  }

  applyImpulse(b, ix, iy) {
    if (b.static) return;
    // verlet: shifting previous position injects velocity
    b.px -= ix * 0.016;
    b.py -= iy * 0.016;
  }

  explode(x, y, power, radius) {
    for (const b of this.bodies) {
      if (b.static) continue;
      const dx = b.x - x, dy = b.y - y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > radius) continue;
      const f = power * (1 - d / radius) / b.mass;
      this.applyImpulse(b, (dx / d) * f, (dy / d) * f - power * 0.25);
    }
    this.spawnSparks(x, y, 26, '#f97316');
  }

  spawnSparks(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 60 + Math.random() * 320;
      this.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 80,
        life: 0.5 + Math.random() * 0.5, max: 1, color, r: 2 + Math.random() * 3,
      });
    }
  }

  step(dt) {
    const sub = 3;
    const h = dt / sub;
    this.h = h;
    for (let i = 0; i < sub; i++) this.substep(h);
    this.stepCount++;
    this.time += dt;
    // particles
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 900 * dt; p.vx *= 0.99;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    this.events = [];
  }

  substep(h) {
    const g = this.gravity;
    for (const b of this.bodies) {
      if (b.static) continue;
      const vx = (b.x - b.px) * this.airDrag;
      const vy = (b.y - b.py) * this.airDrag;
      // Wind pushes everything sideways; black holes pull inward.
      const { ax, ay } = this.attractorAccel(b);
      const gx = g.x + this.wind.x + ax;
      const gy = g.y + this.wind.y + ay;
      b.px = b.x; b.py = b.y;
      b.x += vx + gx * h * h;
      b.y += vy + gy * h * h;
      b.spin += b.spinV * h;
      b.spinV *= 0.99;
    }
    // bodies that fell into a black hole are consumed
    this.bodies = this.bodies.filter((b) => b.static || !this.swallowCheck(b));
    this.constraints = this.constraints.filter((c) => this.bodies.includes(c.a) && (!c.b || this.bodies.includes(c.b)));
    // constraints (springs / ropes / pins), relaxed twice
    for (let iter = 0; iter < 2; iter++) {
      for (const c of this.constraints) this.solveConstraint(c);
    }
    // collisions, a few passes for stacks
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < this.bodies.length; i++) {
        for (let j = i + 1; j < this.bodies.length; j++) {
          this.collide(this.bodies[i], this.bodies[j]);
        }
      }
    }
    this.bounds();
  }

  solveConstraint(c) {
    if (c.kind === 'pin') {
      const b = c.a;
      if (b.static) return;
      const dx = c.px - b.x, dy = c.py - b.y;
      b.x += dx * c.stiffness;
      b.y += dy * c.stiffness;
      return;
    }
    const a = c.a, b = c.b;
    if (!a || !b) return;
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 0.0001;
    const nx = dx / d, ny = dy / d;
    if (c.kind === 'spring') {
      const diff = (d - c.rest) * c.stiffness;
      const wa = a.invMass / (a.invMass + b.invMass);
      const wb = b.invMass / (a.invMass + b.invMass);
      a.x += nx * diff * wa; a.y += ny * diff * wa;
      b.x -= nx * diff * wb; b.y -= ny * diff * wb;
    } else if (c.kind === 'rope') {
      if (d <= c.rest) return;
      const diff = d - c.rest;
      const wa = a.invMass / (a.invMass + b.invMass);
      const wb = b.invMass / (a.invMass + b.invMass);
      a.x += nx * diff * wa; a.y += ny * diff * wa;
      b.x -= nx * diff * wb; b.y -= ny * diff * wb;
    }
  }

  collide(a, b) {
    if (!a.collide || !b.collide) return;
    if (a.static && b.static) return;
    if (a.kind === 'circle' && b.kind === 'circle') this.circleCircle(a, b);
    else if (a.kind === 'circle' && b.kind === 'box') this.circleBox(a, b);
    else if (a.kind === 'box' && b.kind === 'circle') this.circleBox(b, a);
    else this.boxBox(a, b);
  }

  pushApart(a, b, nx, ny, depth) {
    const total = a.invMass + b.invMass;
    if (total === 0) return;
    const wa = a.invMass / total, wb = b.invMass / total;
    a.x -= nx * depth * wa; a.y -= ny * depth * wa;
    b.x += nx * depth * wb; b.y += ny * depth * wb;
    // restitution: bounce along the normal using pre-solve velocity.
    // In verlet, shifting px by j changes velocity by -j/h; j is already
    // in displacement-per-substep units, so it applies directly.
    const rvx = (b.x - b.px) - (a.x - a.px);
    const rvy = (b.y - b.py) - (a.y - a.py);
    const vn = rvx * nx + rvy * ny;
    const e = Math.min(a.restitution, b.restitution);
    if (vn < 0) {
      const j = -(1 + e) * vn;
      const jx = nx * j, jy = ny * j;
      a.px += jx * wa;
      a.py += jy * wa;
      b.px -= jx * wb;
      b.py -= jy * wb;
    }
    // rolling: circles spin from tangential motion
    if (a.kind === 'circle' && Math.abs(ny) > 0.5) a.spinV += (b.x - b.px) * 0.002;
    if (b.kind === 'circle' && Math.abs(ny) > 0.5) b.spinV -= (a.x - a.px) * 0.002;
    // impact event for sparks + sound
    const speed = Math.abs(vn) / (this.h || 1 / 180);
    if (speed > 260) {
      this.events.push({ type: 'impact', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, speed });
    }
  }

  circleCircle(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const min = a.r + b.r;
    if (d >= min || d === 0) return;
    this.pushApart(a, b, dx / d, dy / d, min - d);
  }

  circleBox(c, b) {
    const hw = b.w / 2, hh = b.h / 2;
    const cx = Math.max(b.x - hw, Math.min(c.x, b.x + hw));
    const cy = Math.max(b.y - hh, Math.min(c.y, b.y + hh));
    let dx = c.x - cx, dy = c.y - cy;
    let d = Math.hypot(dx, dy);
    if (d >= c.r) return;
    if (d === 0) {
      // circle center inside the box: push out along smallest axis.
      // pushApart's normal points from a (circle) to b (box), so negate
      // the box-to-circle direction.
      const ox = hw - Math.abs(c.x - b.x);
      const oy = hh - Math.abs(c.y - b.y);
      if (ox < oy) { dx = c.x > b.x ? -1 : 1; dy = 0; d = 1; this.pushApart(c, b, dx, dy, ox + c.r); }
      else { dx = 0; dy = c.y > b.y ? -1 : 1; d = 1; this.pushApart(c, b, dx, dy, oy + c.r); }
      return;
    }
    // normal must point from the circle to the box (a -> b)
    this.pushApart(c, b, -dx / d, -dy / d, c.r - d);
  }

  boxBox(a, b) {
    const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
    const oy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
    if (ox <= 0 || oy <= 0) return;
    if (ox < oy) {
      const nx = a.x < b.x ? 1 : -1; // direction from a to b
      this.pushApart(a, b, nx, 0, ox);
    } else {
      const ny = a.y < b.y ? 1 : -1; // direction from a to b
      this.pushApart(a, b, 0, ny, oy);
    }
  }

  bounds() {
    for (const b of this.bodies) {
      if (b.static) continue;
      const r = b.kind === 'circle' ? b.r : Math.max(b.w, b.h) / 2;
      if (b.y > WORLD_H + 400) { // fell out: respawn at top
        b.y = -40; b.py = -40; b.x = 100 + Math.random() * (WORLD_W - 200); b.px = b.x;
      }
      if (b.x < -200 || b.x > WORLD_W + 200) {
        b.x = Math.max(40, Math.min(WORLD_W - 40, b.x));
        b.px = b.x;
      }
    }
  }
}
