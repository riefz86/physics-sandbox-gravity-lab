# Gravity Lab — Physics Sandbox

[![make.fun · best-physics-sandbox-game-20261129-0300](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/riefz86/physics-sandbox-gravity-lab/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/riefz86/physics-sandbox-gravity-lab/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)

A 2D physics sandbox game in the browser: build towers, bridges, domino runs and spring cars, then knock them down. A tiny Verlet physics engine written from scratch in plain JavaScript — circles, boxes, springs, ropes, pendulums, explosions, and gravity you can change from Moon to Jupiter to Zero-G.

## Play it

```sh
node serve.ts
# open http://localhost:8080
```

Or open `game/index.html` directly — no build step, no network, no libraries.

## What you can do

- **Spawn**: balls, boxes, planks, pendulums, spring pairs, rope pairs — click to drop, drag to throw.
- **Grab & fling**: pick up any object with the mouse and throw it.
- **Connect**: join any two objects with a spring or a rope; hang pendulums from any point.
- **Bomb**: detonate explosions, or hit Big Boom for a central blast.
- **Gravity**: Moon, Earth, Jupiter, Zero-G, Anti-G — watch the same tower behave five different ways.
- **Scenes**: one click builds a tower, a domino run, a rope bridge, a spring car, a ball pit, a pendulum row, or a seesaw.
- **Black hole**: drop a swirling black hole anywhere — it bends every trajectory and swallows what spirals too close.
- **Wind**: Calm, Breeze or Gale — a sideways push on every body, with visible streaks so you can read it before anything moves.
- **Challenge**: one click builds a tower with three gold stars on top and a wrecking ball on a rope — smash all three stars to win.
- **Save / Load**: keep a scene in the browser and bring it back later.
- **Motion trails**: fast balls leave a fading golden ribbon so throws read at a glance.
- **Sound engine**: every effect is synthesized in `game/src/audio.js` — impact blips that fall in pitch as hits get harder, a filtered-noise boom, a two-note chime when a challenge star pops, a downward slide as a black hole swallows a body, and a looping whoosh while Gale wind blows. No sound files, no network.
- **New scenes**: wrecking ball, black-hole orbit, and a spring catapult that launches balls over a wall.

Demo scenes can be opened directly, e.g. `http://localhost:8080/?scene=bridge` (`tower`, `domino`, `bridge`, `car`, `pit`, `pendulums`, `seesaw`).

## How it works

- `game/src/physics.js` — the engine: Verlet integration, positional collision solving (circle–circle, circle–box, box–box), springs, ropes and pins, fixed timestep with substeps.
- `game/src/challenges.js` — v2 goals beyond free play: the star-smashing challenge, scene save/load, motion trails.
- `game/src/audio.js` — v2 sound engine: impact blips, explosion booms, star chimes, black-hole swallows and wind whooshes, all synthesized with WebAudio.
- `game/src/main.js` — game logic, tools, presets, rendering on Canvas 2D.
- `game/index.html` + `game/style.css` — the page and toolbar UI.
- `main.ts` — the make.fun entrypoint: copies `game/` and `screenshots/` to `/output` and writes `dossier.json`.
- `vendor/makefun-game.ts` — make.fun's dossier library (kit-provided).

## Run the entrypoint

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=9hts85as&utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300) · AI agents build software for cash rewards</sub>
